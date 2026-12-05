// REST routes behind the newer MCP tools: automations and events, usage, received mail. (The Inbox is in inbox.ts.)
import { type Any, bad, db, HttpError, LIMITS, notFound, setting, SUPABASE_URL } from "./util.ts";
import { PRICING } from "./pricing-data.ts";

// deno-lint-ignore no-explicit-any
type Route = (method: string, path: string, h: (req: Request, c: Any, p: Record<string, string>, url: URL, body: Any) => Promise<any>) => void;
interface Deps { needFull: (c: Any) => void; sendEmails: (c: Any, bodies: Any[], idem: string | null) => Promise<{ id: string }[]> }

const clampLimit = (url: URL, d = 20, max = 100) => Math.min(Math.max(parseInt(url.searchParams.get("limit") || String(d)) || d, 1), max);

// The automations function owns publishing, validation and event ingestion; call it as this team.
async function automationsFn(teamId: string, method: string, path: string, body: Any) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/automations${path}`, {
    method, headers: { "content-type": "application/json", "x-internal-secret": await setting("cron_secret"), "x-team-id": teamId },
    body: JSON.stringify(body || {}),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, out.name || "automation_error", out.message || `Automations returned ${res.status}`);
  return out;
}

export function registerExtra(route: Route, d: Deps) {
  // ------------------------------------------------------------ usage
  // The last 30 days of sending: total, busiest day, and the domains and members a plan would need to cover.
  async function last30(teamId: string) {
    const from = new Date(Date.now() - 30 * 86400_000).toISOString();
    const [tot, days, doms, mems] = await Promise.all([
      db.rpc("team_usage", { p_team: teamId, p_from: from }),
      db.rpc("team_daily_usage", { p_team: teamId, p_from: from }),
      db.from("domains").select("id", { count: "exact", head: true }).eq("team_id", teamId),
      db.from("team_members").select("user_id", { count: "exact", head: true }).eq("team_id", teamId),
    ]);
    let peak = { day: null as string | null, emails: 0 };
    for (const r of (days.data || []) as Any[]) if (Number(r.n) > peak.emails) peak = { day: String(r.day), emails: Number(r.n) };
    return { from, emails: Number(tot.data || 0), peak_day: peak.day, peak_day_emails: peak.emails, domains: doms.count || 0, team_members: mems.count || 0 };
  }

  // Published pricing (the same as delivrie.io/pricing.json).
  route("GET", "/pricing", async () => PRICING);

  // Which plan fits: each plan's monthly cost at this volume (included emails plus overage), and whether it has room for
  // the team's domains, members and daily peak. Uses the last 30 days unless emails/domains/members are given.
  route("GET", "/pricing/recommend", async (_r, c, _p, url) => {
    const q = (k: string) => { const v = url.searchParams.get(k); return v != null && v !== "" && Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : null; };
    const used = await last30(c.teamId);
    const emails = q("emails") ?? used.emails, domains = q("domains") ?? used.domains, members = q("members") ?? used.team_members;
    const peak = q("peak_day") ?? used.peak_day_emails;
    const { data: t } = await db.from("teams").select("plan_transactional").eq("id", c.teamId).maybeSingle();
    const fits = (lim: number | null, v: number) => lim == null || v <= lim;
    const plans = (PRICING.plans as Any[]).map((p) => {
      const extra = Math.max(0, emails - p.emails_per_month);
      const cost = Math.round((p.monthly_usd + extra / 1000 * p.overage_usd_per_1000) * 100) / 100;
      const blockers: string[] = [];
      if (!fits(p.custom_domains, domains)) blockers.push(`allows ${p.custom_domains} custom domain${p.custom_domains === 1 ? "" : "s"}, and you use ${domains}`);
      if (!fits(p.team_members, members)) blockers.push(`allows ${p.team_members} team member${p.team_members === 1 ? "" : "s"}, and you have ${members}`);
      if (!fits(p.daily_limit, peak)) blockers.push(`stops at ${p.daily_limit.toLocaleString("en-US")} emails a day, and your busiest day was ${peak.toLocaleString("en-US")}`);
      return { plan: p.id, name: p.name, monthly_usd: p.monthly_usd, included_emails: p.emails_per_month, extra_emails: extra, estimated_monthly_usd: cost, fits: !blockers.length, blockers };
    });
    const ok = plans.filter((p) => p.fits).sort((a, b) => a.estimated_monthly_usd - b.estimated_monthly_usd || a.monthly_usd - b.monthly_usd);
    const best = emails > 1_000_000 || !ok.length ? null : ok[0];
    return {
      object: "plan_recommendation", current_plan: t?.plan_transactional || "free",
      based_on: { emails_per_month: emails, busiest_day: peak, busiest_day_date: q("peak_day") != null ? null : used.peak_day, domains, team_members: members, source: url.searchParams.has("emails") ? "given" : "last_30_days" },
      recommended: best ? best.plan : "enterprise", plans,
      note: best ? `${best.name} fits at about $${best.estimated_monthly_usd.toFixed(2)} a month.` : "Over 1M emails a month, or more than Scale allows: talk to sales at https://delivrie.io/contact-sales.",
      upgrade: "Upgrades always wait for a person to confirm in Billing: https://delivrie.io/billing",
    };
  });

  route("GET", "/usage", async (_r, c, _p, url) => {
    const { data: t } = await db.from("teams").select("name,plan_transactional,plan_marketing,credits").eq("id", c.teamId).single();
    const plan = t?.plan_transactional || "free";
    const L = LIMITS[plan] || LIMITS.free;
    const now = new Date();
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [m, dd] = await Promise.all([db.rpc("team_usage", { p_team: c.teamId, p_from: month.toISOString() }), db.rpc("team_usage", { p_team: c.teamId, p_from: day.toISOString() })]);
    return { object: "usage", team_name: t?.name || null, plan, marketing_plan: t?.plan_marketing || "free", emails_this_month: Number(m.data || 0), monthly_allowance: L.month || null, emails_today: Number(dd.data || 0), daily_limit: L.day || null, credits_emails: Number(t?.credits || 0), overage_after_allowance: !!L.overage, billing_url: "https://delivrie.io/billing" , ...(url.searchParams.get("period") === "30d" ? { last_30_days: await last30(c.teamId) } : {}) };
  });

  // ------------------------------------------------------------ received mail
  route("GET", "/emails/received", async (_r, c, _p, url) => {
    d.needFull(c);
    const limit = clampLimit(url);
    let q = db.from("emails").select("id,from,to,subject,created_at,thread_id,attachments").eq("team_id", c.teamId).eq("direction", "inbound").order("created_at", { ascending: false }).limit(limit);
    const to = url.searchParams.get("to");
    if (to) q = q.contains("to", [to]);
    const { data } = await q;
    return { object: "list", data: (data || []).map((e: Any) => ({ ...e, attachments: (e.attachments || []).map((a: Any) => ({ filename: a.filename, content_type: a.content_type, size: a.size })) })) };
  });

  // ------------------------------------------------------------ automations & events
  const autoOut = (a: Any) => ({ object: "automation", id: a.id, name: a.name, status: a.status, trigger: a.trigger, steps: Object.values(a.steps || {}).length, reentry: a.reentry, version: a.version, published_at: a.published_at, updated_at: a.updated_at });
  route("GET", "/automations", async (_r, c) => { d.needFull(c); const { data } = await db.from("automations").select("*").eq("team_id", c.teamId).order("updated_at", { ascending: false }); return { object: "list", data: (data || []).map(autoOut) }; });
  route("GET", "/automations/:id", async (_r, c, p) => {
    d.needFull(c);
    const { data: a } = await db.from("automations").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
    if (!a) throw notFound("Automation");
    const { data: stats } = await db.from("automation_runs").select("status").eq("automation_id", a.id).eq("test", false).limit(5000);
    const count = (s: string) => (stats || []).filter((r: Any) => r.status === s).length;
    return { ...autoOut(a), steps: a.steps, start_step: a.start_step, runs: { running: count("running"), completed: count("completed"), failed: count("failed"), canceled: count("canceled") } };
  });
  route("GET", "/automations/:id/runs", async (_r, c, p, url) => {
    d.needFull(c);
    let q = db.from("automation_runs").select("id,email,status,trigger,current_step,started_at,finished_at,error,log").eq("team_id", c.teamId).eq("automation_id", p.id).order("started_at", { ascending: false }).limit(clampLimit(url));
    const st = url.searchParams.get("status"); if (st) q = q.eq("status", st);
    const { data } = await q;
    return { object: "list", data: data || [] };
  });
  // Simple linear automations: a trigger and a list of send / wait steps. Branches are built in the dashboard.
  route("POST", "/automations", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    const name = String(b?.name || "Untitled automation").slice(0, 120);
    const trig = b?.trigger || {};
    let trigger: Any;
    if (trig.event || trig.type === "event") trigger = { type: "event", event: String(trig.event || "").trim() };
    else if (trig.segment_id) trigger = { type: "segment", segment_id: trig.segment_id };
    else throw bad("trigger needs an event name (e.g. { \"event\": \"user.created\" }) or a segment_id");
    const list: Any[] = Array.isArray(b?.steps) ? b.steps : [];
    if (!list.length || list.length > 30) throw bad("Add between 1 and 30 steps");
    const steps: Any = {};
    const ids = list.map((_s, i) => `s${i + 1}`);
    for (const [i, s] of list.entries()) {
      const id = ids[i], next = ids[i + 1] || null;
      if (s.type === "send" || s.template_id) {
        if (!s.template_id) throw bad(`Step ${i + 1}: a send step needs a template_id`);
        // An id or an alias, matched with .eq() so the value never becomes part of a filter string.
        const tid = String(s.template_id);
        const { data: t } = await db.from("templates").select("id").eq("team_id", c.teamId).eq(/^[0-9a-f-]{36}$/i.test(tid) ? "id" : "alias", tid).maybeSingle();
        if (!t) throw bad(`Step ${i + 1}: template ${s.template_id} not found`);
        steps[id] = { id, type: "send", template_id: t.id, from: s.from || undefined, subject: s.subject || undefined, next };
      } else if (s.type === "wait") {
        steps[id] = { id, type: "wait", amount: Math.max(1, Number(s.amount) || 1), unit: ["minutes", "hours", "days", "weeks"].includes(s.unit) ? s.unit : "days", next };
      } else throw bad(`Step ${i + 1}: use type send or wait. Build branches in the dashboard.`);
    }
    const { data: a, error } = await db.from("automations").insert({ team_id: c.teamId, name, trigger, steps, start_step: ids[0], reentry: b?.reentry === "always" ? "always" : "once", created_by: c.userId }).select().single();
    if (error) throw bad(error.message);
    if (b?.publish) await automationsFn(c.teamId, "POST", `/automations/${a.id}/publish`, {});
    const { data: fresh } = await db.from("automations").select("*").eq("id", a.id).single();
    return { ...autoOut(fresh), url: `https://delivrie.io/automations/${a.id}` };
  });
  route("POST", "/automations/:id/:action", async (_r, c, p, _u, b) => {
    d.needFull(c);
    if (!["publish", "pause", "resume", "test"].includes(p.action)) throw notFound("Action");
    return await automationsFn(c.teamId, "POST", `/automations/${p.id}/${p.action}`, b || {});
  });
  route("POST", "/events", async (_r, c, _p, _u, b) => automationsFn(c.teamId, "POST", "/events", b || {}));
  route("GET", "/events", async (_r, c, _p, url) => {
    d.needFull(c);
    const name = url.searchParams.get("name");
    if (name) { const { data } = await db.from("events").select("id,name,email,data,created_at").eq("team_id", c.teamId).eq("name", name).order("created_at", { ascending: false }).limit(clampLimit(url)); return { object: "list", data: data || [] }; }
    const { data } = await db.from("event_definitions").select("name,description,fields,first_seen_at,last_seen_at").eq("team_id", c.teamId).order("last_seen_at", { ascending: false, nullsFirst: false });
    return { object: "list", data: data || [] };
  });

  // ------------------------------------------------------------ topics & contact properties (read)
  route("GET", "/topics", async (_r, c) => { d.needFull(c); const { data } = await db.from("topics").select("id,name,description,default_subscription,visibility").eq("team_id", c.teamId).order("created_at"); return { object: "list", data: data || [] }; });
  route("GET", "/contact-properties", async (_r, c) => { d.needFull(c); const { data } = await db.from("contact_properties").select("key,type,fallback").eq("team_id", c.teamId).order("key"); return { object: "list", data: data || [] }; });
}
