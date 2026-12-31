// Company mailboxes (beta, not launched): a team gives its people mailboxes on its own domain (ada@acme.com),
// which they read at mail.delivrie.io/<slug> (Delivrie Mail, staff_mail.ts) or over IMAP and SMTP.
//
// Each plan includes a number of mailboxes, separate from the plan's agent inboxes. A mailbox is an inbox underneath
// (inboxes.is_mailbox) plus a staff_mailboxes row with the person's login. People choose their own password from a
// one-time setup link; the API never takes or returns passwords.
//
// Off until launch: every route answers 404 unless the team has metadata.mailboxes_beta = true, or the function runs
// with MAILBOXES_PUBLIC=1. The MCP tools are hidden the same way (mcp.ts).
import { type Any, bad, db, forbidden, HttpError, notFound } from "./util.ts";
import { adminOut, createAccount, customOrg, listAccounts, MAIL_ORGS, sendSetupLink, updateAccount } from "./staff_mail.ts";
import { mailboxAgentTurn } from "./mailbox_agent.ts";

/** Mailboxes each plan includes (0 = no limit). Free is the first month (sandbox). */
export const MAILBOX_LIMITS: Record<string, number> = { free: 1, basic: 4, starter: 6, pro: 15, scale: 50, enterprise: 0 };
export const mailboxLimit = (plan: string | null | undefined) => MAILBOX_LIMITS[String(plan || "free")] ?? MAILBOX_LIMITS.free;
const PLAN_NAMES: Record<string, string> = { free: "free first month", basic: "Basic", starter: "Starter", pro: "Pro", scale: "Scale", enterprise: "Enterprise" };
export const planName = (plan: string | null | undefined) => PLAN_NAMES[String(plan || "free")] || String(plan || "free");
/** The next plan up and how many mailboxes it has, for "upgrade for more" messages. */
export function nextPlan(plan: string | null | undefined) {
  const order = ["free", "basic", "starter", "pro", "scale", "enterprise"];
  const i = order.indexOf(String(plan || "free"));
  const next = order[Math.min(i + 1, order.length - 1)];
  return next === plan ? null : { plan: next, name: planName(next), mailboxes: MAILBOX_LIMITS[next] };
}

/** Sign-in page slugs that can't be a company: the app's own pages and the fixed organisations. */
const RESERVED_SLUGS = new Set(["inbox", "sent", "setup", "settings", "accounts", "login", "logout", "signin", "sign-in", "compose", "search", "spam", "drafts", "archive", "assets", "api", "admin", "help", "mail", "www", "app", "delivrie", "surce", "support", "billing", "security", "abuse", "postmaster", ...MAIL_ORGS.map((o) => o.slug)]);
export function slugProblem(slug: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return "Use 3 to 40 lowercase letters, numbers or dashes for the sign-in page (like acme)";
  if (/--/.test(slug)) return "Don't use two dashes in a row";
  if (RESERVED_SLUGS.has(slug)) return `${slug} is reserved. Choose another name for the sign-in page.`;
  return null;
}
export const slugFrom = (s: string) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** The mailbox part before the @: what createAccount accepts. */
export function localProblem(local: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(local)) return `${local || "That"} can't be a mailbox address: use letters, numbers, dots, dashes or underscores before the @`;
  if (/\.\./.test(local)) return "Don't use two dots in a row in an address";
  if (["postmaster", "abuse", "mailer-daemon"].includes(local)) return `${local}@ is reserved for mail systems`;
  return null;
}

// ---------------------------------------------------------------- access
export const mailboxesPublic = () => Deno.env.get("MAILBOXES_PUBLIC") === "1";
export async function mailboxesOn(teamId: string): Promise<boolean> {
  if (mailboxesPublic()) return true;
  const { data } = await db.from("teams").select("metadata").eq("id", teamId).maybeSingle();
  return data?.metadata?.mailboxes_beta === true;
}
/** Not launched: teams outside the beta get a plain 404, as if the routes didn't exist. */
async function gate(c: Any) {
  if (!(await mailboxesOn(c.teamId))) throw notFound("Route");
}
/** Seeing mailboxes: anyone on the team in the dashboard, or a full-access key that isn't limited to one inbox. */
async function reader(c: Any) {
  await gate(c);
  if (c.permission !== "full") throw forbidden("This API key can only send emails");
  if (c.inboxScope || c.podId) throw forbidden("This API key is limited to its inbox. Use a full-access key to manage mailboxes.");
}
/** Managing mailboxes: team admins in the dashboard, or a full-access API key that isn't limited to one inbox. */
async function manager(c: Any) {
  await reader(c);
  if (c.via === "dashboard") {
    const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).maybeSingle();
    if (me?.role !== "admin" && me?.role !== "owner") throw forbidden("Only team admins can set up mailboxes");
  }
}

// ---------------------------------------------------------------- the team's setup
async function companyOf(teamId: string) {
  const { data } = await db.from("mail_orgs").select("*").eq("team_id", teamId).maybeSingle();
  return data || null;
}
/** The plan that counts: a sub-account uses its parent's, as the inbox limit does. */
async function planOf(teamId: string) {
  const { data } = await db.from("teams").select("plan_transactional,parent_team_id").eq("id", teamId).maybeSingle();
  if (data?.parent_team_id) {
    const { data: parent } = await db.from("teams").select("plan_transactional").eq("id", data.parent_team_id).maybeSingle();
    return parent?.plan_transactional || "free";
  }
  return data?.plan_transactional || "free";
}
/** Mailboxes in use: the ones not turned off. */
async function usedCount(teamId: string) {
  const { count } = await db.from("staff_mailboxes").select("id", { count: "exact", head: true }).eq("team_id", teamId).is("disabled_at", null);
  return count || 0;
}
/** Throws plan_limit_reached when the team can't have another mailbox switched on. */
export async function checkMailboxLimit(teamId: string, adding = 1) {
  const plan = await planOf(teamId), cap = mailboxLimit(plan);
  if (!cap) return;
  const used = await usedCount(teamId);
  if (used + adding > cap) {
    const up = nextPlan(plan);
    const left = Math.max(cap - used, 0);
    throw new HttpError(403, "plan_limit_reached", `The ${planName(plan)} plan includes ${cap} mailbox${cap === 1 ? "" : "es"}${left ? ` and you have ${left} left` : ", and they're all in use"}.${up ? ` ${up.name} includes ${up.mailboxes || "unlimited"}. Upgrade in Billing: https://delivrie.io/billing` : ""}`);
  }
}
/** Domains a company's mailboxes can use: verified, receiving mail at the domain itself (not only in.<domain>). */
export async function eligibleDomains(teamId: string) {
  const { data } = await db.from("domains").select("id,name,status,receiving_enabled,receiving_subdomain").eq("team_id", teamId).order("created_at");
  return (data || []).map((d: Any) => {
    const why = d.status !== "verified" ? "isn't verified yet" : !d.receiving_enabled ? "doesn't receive mail yet: turn on receiving in Domains" : d.receiving_subdomain ? `only receives at in.${d.name}: switch receiving to the domain itself so people get @${d.name} addresses` : null;
    return { id: d.id, name: d.name, ready: !why, ...(why ? { problem: `${d.name} ${why}` } : {}) };
  });
}
/** Everything the dashboard, the agent and the MCP tools need: plan, limit, company, domains and mailboxes. */
export async function mailboxSetup(teamId: string) {
  const [plan, org, domains, used] = await Promise.all([planOf(teamId), companyOf(teamId), eligibleDomains(teamId), usedCount(teamId)]);
  const limit = mailboxLimit(plan);
  const o = org ? customOrg(org) : null;
  const list = o ? await listAccounts(o).catch(() => null) : null;
  const up = nextPlan(plan);
  return {
    object: "mailbox_setup", plan, plan_name: planName(plan), limit: limit || null, used, available: limit ? Math.max(limit - used, 0) : null,
    next_plan: up && up.mailboxes !== limit ? up : null,
    company: o ? { name: org.name, slug: o.slug, domain: o.domain, sign_in: `https://mail.delivrie.io${o.path}`, imap: "imap.delivrie.io", smtp: "smtp.delivrie.io" } : null,
    domains,
    mailboxes: (list?.data || []).map((m: Any) => ({ id: m.id, address: m.address, name: m.name, is_admin: m.is_admin, status: m.disabled ? "off" : m.has_password ? "active" : "invited", forward_to: m.forward_to, last_login_at: m.last_login_at })),
  };
}

/** Sets the company's name, sign-in page and domain (creates it the first time). */
export async function saveCompany(teamId: string, userId: string | null, b: Any) {
  const cur = await companyOf(teamId);
  const name = String(b?.name ?? cur?.name ?? "").replace(/[\r\n<>"]/g, "").trim().slice(0, 60);
  if (!name) throw bad("Enter your company's name");
  const slug = String(b?.slug ?? cur?.slug ?? slugFrom(name)).toLowerCase().trim();
  const sp = slugProblem(slug);
  if (sp) throw bad(sp);
  const want = String(b?.domain ?? cur?.domain ?? "").toLowerCase().trim().replace(/^@/, "");
  const doms = await eligibleDomains(teamId);
  const dom = doms.find((d) => d.name === want) || (!want && doms.filter((d) => d.ready).length === 1 ? doms.find((d) => d.ready) : null);
  if (!dom) throw bad(want ? `${want} isn't one of your domains. Add it in Domains first.` : "Choose which of your domains the mailboxes go on");
  if (!dom.ready) throw bad(`${dom.problem}.`);
  if (cur && cur.domain !== dom.name) {
    if (await usedCount(teamId)) throw new HttpError(409, "domain_in_use", `Your mailboxes are on ${cur.domain}. Turn them off before moving to another domain.`);
  }
  const { data: slugTaken } = await db.from("mail_orgs").select("team_id").eq("slug", slug).maybeSingle();
  if (slugTaken && slugTaken.team_id !== teamId) throw new HttpError(409, "slug_taken", `mail.delivrie.io/${slug} is taken. Choose another name for the sign-in page.`);
  const { data: domTaken } = await db.from("mail_orgs").select("team_id").eq("domain", dom.name).maybeSingle();
  if (domTaken && domTaken.team_id !== teamId) throw new HttpError(409, "domain_in_use", `${dom.name} is used by another workspace`);
  const row = { team_id: teamId, name, slug, domain_id: dom.id, domain: dom.name, updated_at: new Date().toISOString(), ...(cur ? {} : { created_by: userId }) };
  const { error } = await db.from("mail_orgs").upsert(row, { onConflict: "team_id" });
  if (error) throw bad(error.message);
  return await mailboxSetup(teamId);
}

/** Creates one mailbox (and the company first, if `company` is given and there isn't one), within the plan. */
export async function addMailbox(teamId: string, userId: string | null, b: Any, inviterName: string) {
  let org = await companyOf(teamId);
  if (!org && b?.company) { await saveCompany(teamId, userId, b.company); org = await companyOf(teamId); }
  if (!org) throw new HttpError(409, "company_missing", "Set up your company first: its name, sign-in page and domain");
  const local = String(b?.local || b?.address || "").trim().toLowerCase().replace(/@.*$/, "");
  const lp = localProblem(local);
  if (lp) throw bad(lp);
  await checkMailboxLimit(teamId);
  const o = customOrg(org);
  const made = await createAccount({ local, name: b?.name, forward_to: b?.forward_to, is_admin: b?.is_admin === true }, { userId }, o);
  let setup: Any = null;
  if (b?.send_setup_to) {
    const { data: mb } = await db.from("staff_mailboxes").select("*").eq("id", made.id).single();
    setup = await sendSetupLink(mb, b.send_setup_to, inviterName).catch((e: Any) => ({ error: e?.message || "Couldn't send the setup link" }));
  }
  return { object: "mailbox", ...made, status: made.has_password ? "active" : "invited", ...(setup ? { setup_link: setup } : {}) };
}

/** Creates several mailboxes after the person confirms the agent's plan. Stops at the plan's limit. */
export async function applyPlan(teamId: string, userId: string | null, plan: Any, inviterName: string) {
  const items: Any[] = Array.isArray(plan?.mailboxes) ? plan.mailboxes.slice(0, 60) : [];
  if (!items.length && !plan?.company) throw bad("There's nothing to set up");
  if (plan?.company) await saveCompany(teamId, userId, plan.company);
  const results: Any[] = [];
  for (const m of items) {
    try { results.push({ ok: true, mailbox: await addMailbox(teamId, userId, m, inviterName) }); }
    catch (e) { results.push({ ok: false, address: m?.local, error: (e as Any)?.message || "Failed" }); }
  }
  await db.from("audit_logs").insert({ team_id: teamId, actor_type: userId ? "user" : "api", actor_id: userId, action: "mailboxes.created", target_type: "mail_org", target_label: plan?.company?.name || null, metadata: { created: results.filter((r) => r.ok).map((r) => r.mailbox.address), failed: results.filter((r) => !r.ok) } }).then(() => {}, () => {});
  return { object: "mailbox_plan_result", created: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results, setup: await mailboxSetup(teamId) };
}

async function ownMailbox(teamId: string, id: string) {
  const { data } = /^[0-9a-f-]{36}$/i.test(id) ? await db.from("staff_mailboxes").select("*").eq("id", id).eq("team_id", teamId).maybeSingle() : { data: null };
  if (!data) throw notFound("Mailbox");
  return data;
}
async function inviter(c: Any) {
  if (!c.userId) return "Your team";
  const { data } = await db.from("profiles").select("full_name,email").eq("id", c.userId).maybeSingle();
  return data?.full_name || data?.email || "Your team";
}

// ---------------------------------------------------------------- routes
// deno-lint-ignore no-explicit-any
type Route = (method: string, path: string, h: (req: Request, c: Any, p: Record<string, string>, url: URL, body: Any) => Promise<any>) => void;
export function registerMailboxes(route: Route) {
  route("GET", "/mailboxes", async (_r, c) => { await reader(c); return await mailboxSetup(c.teamId); });
  route("PUT", "/mailboxes/company", async (_r, c, _p, _u, b) => { await manager(c); return await saveCompany(c.teamId, c.userId || null, b); });
  route("POST", "/mailboxes", async (_r, c, _p, _u, b) => { await manager(c); return await addMailbox(c.teamId, c.userId || null, b, await inviter(c)); });
  route("PATCH", "/mailboxes/:id", async (_r, c, p, _u, b) => {
    await manager(c);
    const mb = await ownMailbox(c.teamId, p.id);
    if (b?.password !== undefined) throw bad("Passwords aren't set through the API. Send a setup link so the person chooses their own.");
    if (b?.disabled === false && mb.disabled_at) await checkMailboxLimit(c.teamId);
    const org = await companyOf(c.teamId);
    const out = await updateAccount(mb.id, { name: b?.name, disabled: b?.disabled, is_admin: b?.is_admin, forward_to: b?.forward_to }, { org: org ? customOrg(org) : undefined });
    return { object: "mailbox", ...out, status: out.disabled ? "off" : out.has_password ? "active" : "invited" };
  });
  route("POST", "/mailboxes/:id/setup-link", async (_r, c, p, _u, b) => {
    await manager(c);
    const mb = await ownMailbox(c.teamId, p.id);
    if (mb.disabled_at) throw bad("Turn the mailbox back on first");
    return { object: "mailbox_setup_link", ...(await sendSetupLink(mb, b?.send_to, await inviter(c))) };
  });
  // The setup agent: a chat that reads the team's setup and proposes mailboxes. It never creates anything itself;
  // the person confirms the plan, which comes back to POST /mailboxes/apply.
  route("POST", "/mailboxes/agent", async (_r, c, _p, _u, b) => { await manager(c); return await mailboxAgentTurn(c.teamId, c.userId || null, b?.messages, await mailboxSetup(c.teamId)); });
  route("POST", "/mailboxes/apply", async (_r, c, _p, _u, b) => { await manager(c); return await applyPlan(c.teamId, c.userId || null, b?.plan || b, await inviter(c)); });
}

export { adminOut };
