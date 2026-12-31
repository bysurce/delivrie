// Inboxes for people and agents (REST + the hook for new mail): named inboxes on receiving domains, Gmail-style
// search, threads with spam and trash, assignment, internal notes, shared drafts, and the inbox agent (agent.ts).
import { type Any, AGENT_DOMAIN, bad, db, HttpError, inboxLimit, notFound, RESERVED_LOCAL_PARTS, waitUntil } from "./util.ts";
import { EMAIL_RE } from "./mime.ts";
import { emit } from "./send.ts";
import { allowedBy, inboxStatus, normRules } from "./inbox-rules.ts";
import { agentConfig, AGENT_ACTIONS, AGENT_RUNS, AGENT_TONES, copilot, runAgent, textToHtml } from "./agent.ts";
import { embedEmail, extractFromEmail, matchLabelRules, normLabelRules, semanticSearch } from "./smart.ts";
import { eventOut, respondToInvite } from "./calendar.ts";
import { family } from "./subaccounts.ts";

// deno-lint-ignore no-explicit-any
type Route = (method: string, path: string, h: (req: Request, c: Any, p: Record<string, string>, url: URL, body: Any) => Promise<any>) => void;
interface Deps { needFull: (c: Any) => void; sendEmails: (c: Any, bodies: Any[], idem: string | null) => Promise<{ id: string }[]> }

const STATUSES = ["open", "archived", "spam", "trash"];
/** The inboxes an API key may use: one (an inbox key) or a pod's (a pod key). Null = every inbox in the team. */
const sc = (c: Any): string[] | null => c?.inboxScope || null;
const scopedOut = (c: Any) => { if (c?.apiKey?.inbox_id) throw new HttpError(403, "restricted_api_key", "This API key is limited to one inbox and can't create or delete inboxes"); };
const clampLimit = (url: URL, d = 20, max = 100) => Math.min(Math.max(parseInt(url.searchParams.get("limit") || String(d)) || d, 1), max);
const lower = (s: unknown) => String(s ?? "").trim().toLowerCase();
// Safe inside PostgREST or()/ilike filters: no separators, wildcards or brackets from the caller.
const term = (s: string) => s.replace(/[,%()*\\:"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const reSubject = (s: string) => /^re:/i.test(s) ? s : `Re: ${s}`;

// ------------------------------------------------------------------ search
/** Gmail-style search: words, "quoted phrases", from: to: subject: label: is: in: has: before: after:. */
export function parseQuery(q: string) {
  const out = { text: [] as string[], from: [] as string[], to: [] as string[], subject: [] as string[], label: [] as string[], is: new Set<string>(), in: null as string | null, has: new Set<string>(), before: null as string | null, after: null as string | null };
  const re = /(\w+):(?:"([^"]*)"|(\S+))|"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(q || "")))) {
    if (m[1]) {
      const k = m[1].toLowerCase(), v = (m[2] ?? m[3] ?? "").trim();
      if (!v) continue;
      if (k === "from" || k === "to" || k === "subject" || k === "label") out[k].push(v);
      else if (k === "is") out.is.add(v.toLowerCase().replace(/_/g, "-"));
      else if (k === "in") out.in = v.toLowerCase();
      else if (k === "has") out.has.add(v.toLowerCase().replace(/s$/, ""));
      else if ((k === "before" || k === "after") && !isNaN(Date.parse(v))) out[k] = new Date(v).toISOString();
      else out.text.push(`${m[1]}:${v}`);
    } else out.text.push(m[4] ?? m[5]);
  }
  return out;
}
const IN_STATUS: Record<string, string> = { inbox: "open", open: "open", archive: "archived", archived: "archived", spam: "spam", trash: "trash", anywhere: "all", all: "all" };

// ------------------------------------------------------------------ shapes
async function labelMap(teamId: string) {
  const { data } = await db.from("inbox_labels").select("id,name,color").eq("team_id", teamId).order("name");
  return { byId: new Map<string, string>((data || []).map((l: Any) => [l.id, l.name])), rows: (data || []) as Any[] };
}
async function people(ids: string[]) {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map<string, Any>();
  const { data } = await db.from("profiles").select("id,email,full_name").in("id", uniq);
  return new Map<string, Any>((data || []).map((p: Any) => [p.id, { id: p.id, email: p.email, name: p.full_name || p.email }]));
}
const needsReply = (t: Any) => t.status === "open" && !!t.last_inbound_at && (!t.last_outbound_at || t.last_inbound_at > t.last_outbound_at);
const threadOut = (t: Any, labels: Map<string, string>, who: Map<string, Any>) => ({
  object: "inbox_thread", id: t.id, inbox_id: t.inbox_id, mailbox: t.mailbox, contact: t.contact, contact_name: t.contact_name, subject: t.subject,
  snippet: t.snippet, message_count: t.message_count, unread: t.unread, status: t.status,
  labels: (t.labels || []).map((id: string) => labels.get(id)).filter(Boolean), assignee: t.assignee_id ? who.get(t.assignee_id) || { id: t.assignee_id } : null,
  last_at: t.last_at, needs_reply: needsReply(t), created_at: t.created_at,
});
const inboxOut = (i: Any, counts?: Any) => ({
  object: "inbox", id: i.id, name: i.name, address: i.address, display_name: i.display_name || null, description: i.description, domain_id: i.domain_id,
  pod_id: i.pod_id || null, client_id: i.client_id || null, status: inboxStatus(i), deactivate_at: i.deactivate_at || null,
  signature: { text: i.signature_text || null, html: i.signature_html || null }, metadata: i.metadata || {},
  send_rules: { allow: i.send_rules?.allow || [], block: i.send_rules?.block || [] }, receive_rules: { allow: i.receive_rules?.allow || [], block: i.receive_rules?.block || [] },
  label_rules: i.label_rules || [], agent: agentConfig({}, i.agent), created_at: i.created_at, updated_at: i.updated_at, ...(counts ? { counts } : {}),
});
// ------------------------------------------------------------------ settings shared by create and update
const MAX_META = 256;
/** Metadata: up to 256 keys; keys and string values up to 256 characters. On update it merges; null removes a key. */
function metaFrom(input: Any, current: Any = {}) {
  if (input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw bad("metadata must be an object of keys and values");
  const out: Any = { ...(current || {}) };
  for (const [k, v] of Object.entries(input)) {
    if (!k || k.length > 256) throw bad("metadata keys must be 1 to 256 characters");
    if (v === null) { delete out[k]; continue; }
    if (!["string", "number", "boolean"].includes(typeof v)) throw bad(`metadata.${k} must be a string, number or true/false`);
    if (typeof v === "string" && v.length > 256) throw bad(`metadata.${k} can be up to 256 characters`);
    out[k] = v;
  }
  if (Object.keys(out).length > MAX_META) throw bad(`metadata can have up to ${MAX_META} keys`);
  return out;
}
function settingsFrom(b: Any, current: Any = null) {
  const out: Any = {};
  if (b?.label_rules !== undefined) out.label_rules = normLabelRules(b.label_rules);
  if (b?.display_name !== undefined) out.display_name = b.display_name ? String(b.display_name).replace(/[\r\n<>"]/g, "").trim().slice(0, 80) || null : null;
  const sig = b?.signature;
  if (sig !== undefined) {
    if (sig === null) { out.signature_text = null; out.signature_html = null; }
    else if (typeof sig === "string") { out.signature_text = sig.slice(0, 1000) || null; out.signature_html = null; }
    else if (typeof sig === "object") {
      if (sig.text !== undefined) out.signature_text = sig.text ? String(sig.text).slice(0, 1000) : null;
      if (sig.html !== undefined) out.signature_html = sig.html ? String(sig.html).slice(0, 4000) : null;
    } else throw bad("signature must be text, or { text, html }");
  }
  if (b?.metadata !== undefined) out.metadata = metaFrom(b.metadata, current ? current.metadata : {});
  if (b?.client_id !== undefined) out.client_id = b.client_id ? String(b.client_id).trim().slice(0, 128) : null;
  if (b?.send_rules !== undefined) out.send_rules = normRules(b.send_rules, "send_rules");
  if (b?.receive_rules !== undefined) out.receive_rules = normRules(b.receive_rules, "receive_rules");
  if (b?.deactivate_at !== undefined) {
    if (b.deactivate_at === null) out.deactivate_at = null;
    else { const t = Date.parse(String(b.deactivate_at)); if (isNaN(t) || t <= Date.now()) throw bad("deactivate_at must be a future date and time (ISO 8601)"); out.deactivate_at = new Date(t).toISOString(); }
  }
  if (b?.status !== undefined) {
    if (b.status === "deactivated") out.deactivated_at = current?.deactivated_at || new Date().toISOString();
    else if (b.status === "active") { out.deactivated_at = null; if (current?.deactivate_at && new Date(current.deactivate_at).getTime() <= Date.now()) out.deactivate_at = null; }
    else throw bad("status must be active or deactivated");
  }
  return out;
}
const draftOut = (d: Any) => ({ object: "inbox_draft", id: d.id, thread_id: d.thread_id, inbox_id: d.inbox_id, from: d.from, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, text: d.text, html: d.html, source: d.source, note: d.note, status: d.status, sent_email_id: d.sent_email_id, created_at: d.created_at, updated_at: d.updated_at });

// ------------------------------------------------------------------ lookups
async function getThread(teamId: string, id: string, scope: string[] | null = null) {
  if (!isUuid(id)) throw notFound("Thread");
  const { data: t } = await db.from("inbox_threads").select("*").eq("team_id", teamId).eq("id", id).maybeSingle();
  if (!t || (scope && !scope.includes(t.inbox_id))) throw notFound("Thread");
  return t;
}
/** An inbox by id or address. */
async function getInbox(teamId: string, ref: string, scope: string[] | null = null) {
  const r = String(ref || "").trim();
  const { data } = await db.from("inboxes").select("*").eq("team_id", teamId).eq(isUuid(r) ? "id" : "address", isUuid(r) ? r : r.toLowerCase()).maybeSingle();
  if (!data || (scope && !scope.includes(data.id))) throw notFound("Inbox");
  return data;
}
/** A team member by "me", email or user id. */
async function member(c: Any, ref: unknown) {
  const r = lower(ref);
  if (r === "me") { if (!c.userId) throw bad("\"me\" needs a signed-in user. Pass a team member's email instead."); return c.userId; }
  const { data: mem } = await db.from("team_members").select("user_id").eq("team_id", c.teamId);
  const ids = (mem || []).map((m: Any) => m.user_id);
  if (isUuid(r) && ids.includes(r)) return r;
  const { data: profs } = ids.length ? await db.from("profiles").select("id,email").in("id", ids) : { data: [] };
  const hit = (profs || []).find((x: Any) => lower(x.email) === r);
  if (!hit) throw bad(`${ref} isn't on this team`);
  return hit.id;
}
/** The receiving domain an address belongs to; adds the address to an "only specific addresses" domain. */
async function receivingDomain(teamId: string, address: string) {
  const host = address.split("@")[1] || "";
  const { data: doms } = await db.from("domains").select("id,name,receiving_enabled,receiving_subdomain,receiving_mode,receiving_addresses").eq("team_id", teamId);
  const d = (doms || []).filter((x: Any) => host === x.name || host.endsWith("." + x.name)).sort((a: Any, b: Any) => b.name.length - a.name.length)[0];
  if (!d) throw bad(`Add ${host} as a domain and turn on receiving before creating an inbox on it`);
  if (!d.receiving_enabled) throw bad(`Turn on receiving for ${d.name} first (Domains → ${d.name} → Receiving)`);
  if (d.receiving_subdomain && host !== `${d.receiving_subdomain}.${d.name}`) throw bad(`Mail for ${d.name} arrives at ${d.receiving_subdomain}.${d.name}. Use an address there, like ${address.split("@")[0]}@${d.receiving_subdomain}.${d.name}`);
  if (d.receiving_mode === "specific" && !(d.receiving_addresses || []).includes(address)) {
    await db.from("domains").update({ receiving_addresses: [...(d.receiving_addresses || []), address] }).eq("id", d.id);
  }
  return d;
}

// ------------------------------------------------------------------ new mail (called from send.ts)
/** After a received email is stored: spam goes to Spam, webhooks fire, and the inbox's agent runs. */
export async function onInboundMail(e: Any, v: { spam: boolean; dmarcFail: boolean }) {
  if (!e?.thread_id) return;
  const { data: t } = await db.from("inbox_threads").select("id,team_id,inbox_id,status,message_count").eq("id", e.thread_id).maybeSingle();
  if (!t) return;
  // A new conversation that the receiving server flagged as spam, or whose sender failed DMARC (the From address is
  // forged: the domain's owner didn't send it), starts in Spam.
  if ((v.spam || v.dmarcFail) && t.message_count <= 1 && t.status !== "spam") { await db.from("inbox_threads").update({ status: "spam", unread: false }).eq("id", t.id); t.status = "spam"; }
  // A forged email inside an existing conversation: the conversation stays, but the email is marked and the agent
  // doesn't act on it.
  if (v.dmarcFail && t.status !== "spam") {
    await db.from("inbox_notes").insert({ team_id: t.team_id, thread_id: t.id, author_kind: "agent", body: `The latest email failed DMARC: ${e.from} may not really be who sent it. The inbox agent didn't act on it. Check it before replying.` }).then(() => {}, (err: Any) => console.error("dmarc note", err));
  }
  // The inbox's receive list: mail from a sender it doesn't allow goes to Spam, and the agent doesn't see it.
  let blocked = false;
  if (t.inbox_id) {
    const { data: ib } = await db.from("inboxes").select("receive_rules").eq("id", t.inbox_id).maybeSingle();
    if (ib && !allowedBy(ib.receive_rules, e.from)) { blocked = true; if (t.status !== "spam") { await db.from("inbox_threads").update({ status: "spam" }).eq("id", t.id); t.status = "spam"; } }
  }
  await emit(t.team_id, "inbox.email.received", { email_id: e.id, thread_id: t.id, inbox_id: t.inbox_id, from: e.from, to: e.to, subject: e.subject, status: t.status, ...(blocked ? { blocked: true } : {}), created_at: e.created_at });
  // Searchable by meaning from now on.
  waitUntil(embedEmail({ ...e, team_id: t.team_id }).catch((err) => console.error("embed", e.id, err)));
  if (!t.inbox_id || t.status === "spam" || t.status === "trash" || v.dmarcFail) return;
  // Mail that clearly tries to instruct AI agents isn't handed to the inbox agent or the label rules.
  const scr = e.screening;
  if (scr && scr.verdict !== "safe") await emit(t.team_id, "inbox.email.flagged", { email_id: e.id, thread_id: t.id, inbox_id: t.inbox_id, from: e.from, subject: e.subject, verdict: scr.verdict, reasons: scr.reasons });
  if (scr?.verdict === "dangerous") {
    await db.from("inbox_notes").insert({ team_id: t.team_id, thread_id: t.id, author_kind: "agent", body: `Held from the inbox agent: this email looks like it's trying to instruct AI agents (${scr.reasons.join("; ")}). Check it before acting on it.` }).then(() => {}, (err: Any) => console.error("screening note", err));
    return;
  }
  const { data: inbox } = await db.from("inboxes").select("agent,label_rules").eq("id", t.inbox_id).maybeSingle();
  if (inbox?.label_rules?.length) await applyLabelRules(t, e, inbox.label_rules).catch((err) => console.error("label rules", t.id, err));
  if (!inbox?.agent?.enabled) return;
  waitUntil(runAgent(t.team_id, t.id, { emailId: e.id }).catch((err) => console.error("inbox agent", t.id, err)));
}

/** Label rules: the inbox's plain-language rules decide which labels a new email's conversation gets. */
async function applyLabelRules(t: Any, e: Any, rules: Any[]) {
  const names = await matchLabelRules(t.team_id, e, rules);
  if (!names.length) return;
  const { rows } = await labelMap(t.team_id);
  const ids: string[] = [];
  for (const n of names) {
    let l = rows.find((x: Any) => x.name.toLowerCase() === n.toLowerCase());
    if (!l) { const { data } = await db.from("inbox_labels").insert({ team_id: t.team_id, name: n.slice(0, 40), color: "#a774f2" }).select("id,name").single(); l = data; }
    if (l) ids.push(l.id);
  }
  const { data: cur } = await db.from("inbox_threads").select("labels").eq("id", t.id).maybeSingle();
  const labels = [...new Set([...(cur?.labels || []), ...ids])];
  await db.from("inbox_threads").update({ labels }).eq("id", t.id);
  await emit(t.team_id, "inbox.thread.labeled", { thread_id: t.id, inbox_id: t.inbox_id, email_id: e.id, labels: names, by: "label_rules" });
}

// ------------------------------------------------------------------ the shared agent domain
/** The shared agent domain's row (owned by Delivrie's own team). Inboxes on it belong to whichever team made them. */
async function agentDomain() {
  const { data } = await db.from("domains").select("id,name,status,receiving_enabled,sending_enabled").eq("name", AGENT_DOMAIN).limit(1);
  const d = data?.[0];
  if (!d || !d.receiving_enabled || d.status !== "verified") throw new HttpError(503, "agent_domain_unavailable", `Instant ${AGENT_DOMAIN} addresses aren't available right now. Use an address on your own receiving domain.`);
  return d;
}
/** 3 to 40 characters: lowercase letters, numbers, dots, dashes and underscores, starting and ending with a letter or number. */
function checkUsername(u: string) {
  if (!/^[a-z0-9](?:[a-z0-9._-]{1,38})[a-z0-9]$/.test(u) || /[._-]{2}/.test(u))
    throw bad("A username is 3 to 40 characters: lowercase letters, numbers, dots, dashes and underscores, starting and ending with a letter or number");
  if (RESERVED_LOCAL_PARTS.has(u) || /^(delivrie|surce|admin|support|security|abuse|billing|postmaster|noreply|no-reply)/.test(u))
    throw new HttpError(409, "address_taken", `${u}@${AGENT_DOMAIN} is reserved. Try another username.`);
}
const WORDS = ["amber", "brisk", "cedar", "delta", "ember", "fable", "gamma", "harbor", "indigo", "juniper", "kepler", "lumen", "maple", "nova", "orbit", "pixel", "quartz", "river", "sable", "tidal", "umber", "vivid", "willow", "xenon", "yonder", "zephyr"];
function randomUsername() {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return `agent-${WORDS[r[0] % WORDS.length]}-${(r[1] % 1_000_000).toString(36).padStart(4, "0")}`;
}

// ------------------------------------------------------------------ pods
/** A pod by id or client_id. A pod key only ever sees its own pod. */
async function getPod(c: Any, ref: string) {
  const r = String(ref || "").trim();
  const { data } = await db.from("pods").select("*").eq("team_id", c.teamId).eq(isUuid(r) ? "id" : "client_id", r).maybeSingle();
  if (!data || (c.podId && data.id !== c.podId) || (c.apiKey?.inbox_id && !c.podId)) throw notFound("Pod");
  return data;
}
const podOut = (p: Any, inboxes?: number) => ({ object: "pod", id: p.id, name: p.name, client_id: p.client_id || null, metadata: p.metadata || {}, created_at: p.created_at, updated_at: p.updated_at, ...(inboxes !== undefined ? { inbox_count: inboxes } : {}) });
const POD_LIMITS: Record<string, number> = { free: 1, basic: 3, starter: 25, pro: 250, scale: 2500, enterprise: 0 };

export function registerInbox(route: Route, d: Deps) {
  // ------------------------------------------------------------ pods: groups of inboxes, e.g. one per customer
  route("GET", "/pods", async (_r, c, _p, url) => {
    d.needFull(c);
    let q = db.from("pods").select("*").eq("team_id", c.teamId).order("created_at", { ascending: false }).limit(clampLimit(url, 50, 100));
    if (c.podId) q = q.eq("id", c.podId); else if (c.apiKey?.inbox_id) return { object: "list", data: [] };
    const cid = url.searchParams.get("client_id"); if (cid) q = q.eq("client_id", cid);
    const { data } = await q;
    const ids = (data || []).map((p: Any) => p.id);
    const { data: ib } = ids.length ? await db.from("inboxes").select("pod_id").in("pod_id", ids) : { data: [] };
    const n = (id: string) => (ib || []).filter((x: Any) => x.pod_id === id).length;
    return { object: "list", data: (data || []).map((p: Any) => podOut(p, n(p.id))) };
  });
  route("POST", "/pods", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    if (c.inboxScope) throw new HttpError(403, "restricted_api_key", "This API key can't create pods");
    const name = String(b?.name || "").trim().slice(0, 80);
    if (!name) throw bad("Give the pod a name");
    const client_id = b?.client_id ? String(b.client_id).trim().slice(0, 128) : null;
    if (client_id) { const { data: had } = await db.from("pods").select("*").eq("team_id", c.teamId).eq("client_id", client_id).maybeSingle(); if (had) return podOut(had); }
    const fam = await family(c.teamId);
    const { data: t } = await db.from("teams").select("plan_transactional").eq("id", fam.root).maybeSingle();
    const cap = POD_LIMITS[t?.plan_transactional || "free"] ?? POD_LIMITS.free;
    const { count } = await db.from("pods").select("id", { count: "exact", head: true }).in("team_id", fam.ids);
    if (cap && (count || 0) >= cap) throw new HttpError(403, "plan_limit_reached", `Your plan includes ${cap.toLocaleString("en-US")} pod${cap === 1 ? "" : "s"}. Upgrade in Billing for more: https://delivrie.io/billing`);
    const { data: p, error } = await db.from("pods").insert({ team_id: c.teamId, name, client_id, metadata: b?.metadata !== undefined ? metaFrom(b.metadata) : {} }).select().single();
    if (error) throw /duplicate|unique/.test(error.message) ? new HttpError(409, "pod_exists", `A pod with client_id ${client_id} already exists`) : bad(error.message);
    await emit(c.teamId, "pod.created", { pod_id: p.id, name: p.name });
    return podOut(p, 0);
  });
  route("GET", "/pods/:id", async (_r, c, p) => {
    d.needFull(c);
    const pod = await getPod(c, decodeURIComponent(p.id));
    const { count } = await db.from("inboxes").select("id", { count: "exact", head: true }).eq("pod_id", pod.id);
    return podOut(pod, count || 0);
  });
  route("PATCH", "/pods/:id", async (_r, c, p, _u, b) => {
    d.needFull(c);
    if (c.inboxScope) throw new HttpError(403, "restricted_api_key", "This API key can't change pods");
    const pod = await getPod(c, decodeURIComponent(p.id));
    const patch: Any = { updated_at: new Date().toISOString() };
    if (b?.name !== undefined) { const n = String(b.name || "").trim().slice(0, 80); if (!n) throw bad("name can't be empty"); patch.name = n; }
    if (b?.metadata !== undefined) patch.metadata = metaFrom(b.metadata, pod.metadata);
    if (Object.keys(patch).length === 1) throw bad("Nothing to change. Pass name or metadata.");
    const { data: out } = await db.from("pods").update(patch).eq("id", pod.id).select().single();
    return podOut(out);
  });
  route("DELETE", "/pods/:id", async (_r, c, p) => {
    d.needFull(c);
    if (c.inboxScope) throw new HttpError(403, "restricted_api_key", "This API key can't delete pods");
    const pod = await getPod(c, decodeURIComponent(p.id));
    const { count } = await db.from("inboxes").select("id", { count: "exact", head: true }).eq("pod_id", pod.id);
    if (count) throw new HttpError(409, "pod_not_empty", `This pod still has ${count} inbox${count === 1 ? "" : "es"}. Delete or move them first.`);
    await db.from("pods").delete().eq("id", pod.id);
    await emit(c.teamId, "pod.deleted", { pod_id: pod.id });
    return { object: "pod", id: pod.id, deleted: true };
  });

  // ------------------------------------------------------------ inboxes
  route("GET", "/inboxes", async (_r, c, _p, url) => {
    d.needFull(c);
    let iq = db.from("inboxes").select("*").eq("team_id", c.teamId).order("name");
    if (sc(c)) iq = iq.in("id", sc(c)!);
    const podRef = url.searchParams.get("pod");
    if (podRef) iq = podRef === "none" ? iq.is("pod_id", null) : iq.eq("pod_id", (await getPod(c, podRef)).id);
    const cid = url.searchParams.get("client_id"); if (cid) iq = iq.eq("client_id", cid);
    const [{ data: rows }, { data: th }] = await Promise.all([
      iq,
      db.from("inbox_threads").select("inbox_id,status,unread,last_inbound_at,last_outbound_at").eq("team_id", c.teamId).in("status", ["open"]).limit(10000),
    ]);
    const counts = (id: string) => { const mine = (th || []).filter((t: Any) => t.inbox_id === id); return { open: mine.length, unread: mine.filter((t: Any) => t.unread).length, needs_reply: mine.filter(needsReply).length }; };
    return { object: "list", data: (rows || []).map((i: Any) => inboxOut(i, counts(i.id))) };
  });
  route("POST", "/inboxes", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    scopedOut(c);
    const settings = settingsFrom(b);
    // A pod key creates inboxes in its own pod; anyone else can pass pod (its id or client_id).
    const podId = c.podId || (b?.pod || b?.pod_id ? (await getPod(c, String(b.pod_id || b.pod))).id : null);
    // client_id makes creating idempotent: the same client_id returns the inbox already made with it.
    if (settings.client_id) {
      const { data: had } = await db.from("inboxes").select("*").eq("team_id", c.teamId).eq("client_id", settings.client_id).maybeSingle();
      if (had) return inboxOut(had);
    }
    // An address on your own receiving domain, or an instant one on the shared agent domain: pass `username`
    // (or nothing, for a generated one) to get username@agents.delivrie.io with no DNS to set up.
    let address = lower(b?.address);
    if (!address) address = `${b?.username !== undefined ? lower(b.username) : randomUsername()}@${AGENT_DOMAIN}`;
    if (!EMAIL_RE.test(address)) throw bad(`Give the inbox an address, like support@in.yourdomain.com, or a username for ${AGENT_DOMAIN}`);
    const shared = address.split("@")[1] === AGENT_DOMAIN;
    if (shared) checkUsername(address.split("@")[0]);
    const fam = await family(c.teamId); // sub-accounts share the parent's limit
    const { data: t } = await db.from("teams").select("plan_transactional").eq("id", fam.root).maybeSingle();
    const cap = inboxLimit(t?.plan_transactional || "free");
    // Company mailboxes (mailboxes.ts) have their own limit, so they don't count here.
    const { count } = await db.from("inboxes").select("id", { count: "exact", head: true }).in("team_id", fam.ids).eq("is_mailbox", false);
    if (cap && (count || 0) >= cap) throw new HttpError(403, "plan_limit_reached", `Your plan includes ${cap.toLocaleString("en-US")} inboxes. Upgrade in Billing for more: https://delivrie.io/billing`);
    const dom = shared ? await agentDomain() : await receivingDomain(c.teamId, address);
    if (shared) {
      const { data: taken } = await db.from("inboxes").select("id").eq("address", address).limit(1);
      if (taken?.length) throw new HttpError(409, "address_taken", `${address} is taken. Try another username.`);
    }
    const name = String(b?.name || address.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (x) => x.toUpperCase())).trim().slice(0, 60);
    const { data: i, error } = await db.from("inboxes").insert({
      team_id: c.teamId, domain_id: dom.id, address, name: name || "Inbox", description: b?.description ? String(b.description).slice(0, 300) : null,
      agent: (() => { const a = agentConfig(b?.agent || {}); if (a.reply_mode === "send" && c.via !== "dashboard") throw new HttpError(403, "restricted_api_key", "Only a person in the dashboard can let the agent send replies automatically. Create the inbox, then turn it on in its settings."); return a; })(), created_by: c.userId, pod_id: podId, ...settings,
    }).select().single();
    if (error) throw /duplicate|unique/.test(error.message) ? new HttpError(409, "address_taken", shared ? `${address} is taken. Try another username.` : `There's already an inbox for ${address}`) : bad(error.message);
    if (c.inboxScope) c.inboxScope.push(i.id); // a pod key can use the inbox it just made
    await emit(c.teamId, "inbox.created", { inbox_id: i.id, pod_id: i.pod_id, address: i.address, name: i.name });
    return inboxOut(i);
  });
  route("GET", "/inboxes/:id", async (_r, c, p) => { d.needFull(c); return inboxOut(await getInbox(c.teamId, decodeURIComponent(p.id), sc(c))); });
  route("PATCH", "/inboxes/:id", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const i = await getInbox(c.teamId, decodeURIComponent(p.id), sc(c));
    const patch: Any = {};
    if (b?.name !== undefined) { const n = String(b.name || "").trim().slice(0, 60); if (!n) throw bad("name can't be empty"); patch.name = n; }
    if (b?.description !== undefined) patch.description = b.description ? String(b.description).slice(0, 300) : null;
    if (b?.agent !== undefined) patch.agent = agentConfig(b.agent, i.agent);
    // Letting the agent send replies by itself loosens a guardrail, so only a person in the dashboard can turn it on.
    if (patch.agent?.reply_mode === "send" && i.agent?.reply_mode !== "send" && c.via !== "dashboard") throw new HttpError(403, "restricted_api_key", "Only a person in the dashboard can let the agent send replies automatically (Inbox → inbox settings → Replies). The API can switch it back to draft.");
    Object.assign(patch, settingsFrom(b, i));
    if (b?.pod !== undefined || b?.pod_id !== undefined) {
      if (c.podId) throw new HttpError(403, "restricted_api_key", "This API key can't move inboxes between pods");
      const ref = b.pod_id ?? b.pod; patch.pod_id = ref ? (await getPod(c, String(ref))).id : null;
    }
    if (!Object.keys(patch).length) throw bad("Nothing to change. Pass name, display_name, description, signature, metadata, send_rules, receive_rules, label_rules, status, deactivate_at, pod or agent.");
    const { data: out } = await db.from("inboxes").update(patch).eq("id", i.id).select().single();
    await emit(c.teamId, "inbox.updated", { inbox_id: i.id, changes: Object.keys(patch) });
    return inboxOut(out);
  });
  route("DELETE", "/inboxes/:id", async (_r, c, p) => {
    d.needFull(c);
    scopedOut(c);
    const i = await getInbox(c.teamId, decodeURIComponent(p.id), sc(c));
    await db.from("api_keys").delete().eq("inbox_id", i.id);
    await db.from("inboxes").delete().eq("id", i.id);
    await emit(c.teamId, "inbox.deleted", { inbox_id: i.id, address: i.address });
    return { object: "inbox", id: i.id, deleted: true, note: "Its conversations stay in the Inbox under Other mail." };
  });
  route("GET", "/inboxes/:id/agent-runs", async (_r, c, p, url) => {
    d.needFull(c);
    const i = await getInbox(c.teamId, decodeURIComponent(p.id), sc(c));
    const { data } = await db.from("inbox_agent_runs").select("*").eq("inbox_id", i.id).order("created_at", { ascending: false }).limit(clampLimit(url));
    return { object: "list", data: data || [], limits: { actions: AGENT_ACTIONS, tones: AGENT_TONES, runs_per_month: AGENT_RUNS } };
  });

  // ------------------------------------------------------------ threads
  route("GET", "/inbox/threads", async (_r, c, _p, url) => {
    d.needFull(c);
    const sp = url.searchParams, Q = parseQuery(sp.get("q") || "");
    const { byId, rows: labelRows } = await labelMap(c.teamId);
    const limit = clampLimit(url);
    const post = Q.has.size > 0 || sp.get("needs_reply") === "true" || Q.is.has("needs-reply");
    let q = db.from("inbox_threads").select("*").eq("team_id", c.teamId).order("last_at", { ascending: false }).limit(post ? Math.min(limit * 5, 500) : limit);
    if (sc(c)) q = q.in("inbox_id", sc(c)!);
    // folder: status param, then in:/is: in the query, else open mail
    const status = sp.get("status") || (Q.in ? IN_STATUS[Q.in] : null) || ["archived", "spam", "trash"].find((s) => Q.is.has(s)) || "open";
    if (status !== "all") { if (!STATUSES.includes(status)) throw bad("status must be open, archived, spam, trash or all"); q = q.eq("status", status); }
    const inboxRef = sp.get("inbox");
    if (inboxRef === "none") q = q.is("inbox_id", null);
    else if (inboxRef) q = q.eq("inbox_id", (await getInbox(c.teamId, inboxRef, sc(c))).id);
    const mailbox = sp.get("mailbox"); if (mailbox) q = q.eq("mailbox", lower(mailbox));
    if (sp.get("unread") === "true" || Q.is.has("unread")) q = q.eq("unread", true);
    if (Q.is.has("read")) q = q.eq("unread", false);
    const assignee = sp.get("assignee");
    if (assignee === "none" || Q.is.has("unassigned")) q = q.is("assignee_id", null);
    else if (assignee) q = q.eq("assignee_id", await member(c, assignee));
    else if (Q.is.has("assigned")) q = q.not("assignee_id", "is", null);
    for (const name of [...(sp.get("label") ? [sp.get("label") as string] : []), ...Q.label]) {
      const l = labelRows.find((x: Any) => x.name.toLowerCase() === name.toLowerCase());
      if (!l) return { object: "list", data: [] };
      q = q.contains("labels", [l.id]);
    }
    for (const f of Q.from) { const s = term(f); if (s) q = q.or(`contact.ilike.%${s}%,contact_name.ilike.%${s}%`); }
    for (const f of Q.to) { const s = term(f); if (s) q = q.ilike("mailbox", `%${s}%`); }
    for (const f of Q.subject) { const s = term(f); if (s) q = q.ilike("subject", `%${s}%`); }
    if (Q.before) q = q.lt("last_at", Q.before);
    if (Q.after) q = q.gte("last_at", Q.after);
    for (const w of [...Q.text, ...(sp.get("search") ? [sp.get("search") as string] : [])]) { const s = term(w); if (s) q = q.or(`subject.ilike.%${s}%,contact.ilike.%${s}%,contact_name.ilike.%${s}%,snippet.ilike.%${s}%`); }
    const { data, error } = await q;
    if (error) throw bad(error.message);
    let list = data || [];
    if (sp.get("needs_reply") === "true" || Q.is.has("needs-reply")) list = list.filter(needsReply);
    if (list.length && Q.has.has("attachment")) {
      const { data: hits } = await db.from("emails").select("thread_id,attachments").in("thread_id", list.map((t: Any) => t.id)).limit(5000);
      const ids = new Set((hits || []).filter((h: Any) => (h.attachments || []).length).map((h: Any) => h.thread_id));
      list = list.filter((t: Any) => ids.has(t.id));
    }
    if (list.length && Q.has.has("draft")) {
      const { data: hits } = await db.from("inbox_drafts").select("thread_id").in("thread_id", list.map((t: Any) => t.id)).eq("status", "draft");
      const ids = new Set((hits || []).map((h: Any) => h.thread_id));
      list = list.filter((t: Any) => ids.has(t.id));
    }
    list = list.slice(0, limit);
    const who = await people(list.map((t: Any) => t.assignee_id));
    return { object: "list", data: list.map((t: Any) => threadOut(t, byId, who)) };
  });
  // Search by meaning: "customers asking for a refund" finds them however they phrased it.
  route("GET", "/inbox/search", async (_r, c, _p, url) => {
    d.needFull(c);
    const sp = url.searchParams;
    let inboxes = sc(c);
    if (sp.get("inbox")) { const i = await getInbox(c.teamId, sp.get("inbox")!, sc(c)); inboxes = [i.id]; }
    const hits = await semanticSearch(c.teamId, sp.get("q") || "", { inboxes, limit: Number(sp.get("limit")) || 10 });
    if (!hits.length) return { object: "list", data: [] };
    const [{ byId }, { data: threads }, { data: mails }] = await Promise.all([
      labelMap(c.teamId),
      db.from("inbox_threads").select("*").eq("team_id", c.teamId).in("id", hits.map((h: Any) => h.thread_id)),
      db.from("emails").select("id,subject,text,html,from,created_at").in("id", hits.map((h: Any) => h.email_id)),
    ]);
    const who = await people((threads || []).map((t: Any) => t.assignee_id));
    const out = hits.map((h: Any) => {
      const t = (threads || []).find((x: Any) => x.id === h.thread_id); if (!t) return null;
      const m = (mails || []).find((x: Any) => x.id === h.email_id);
      const snip = String(m?.text || (m?.html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 200);
      return { ...threadOut(t, byId, who), match: { email_id: h.email_id, score: Math.round(h.similarity * 1000) / 1000, from: m?.from || null, subject: m?.subject || null, snippet: snip, created_at: m?.created_at || null } };
    }).filter(Boolean);
    return { object: "list", data: out };
  });
  // Structured data from one email: pass the fields you want, or a JSON Schema.
  route("POST", "/emails/:id/extract", async (_r, c, p, _u, b) => {
    d.needFull(c);
    if (!isUuid(p.id)) throw notFound("Email");
    const { data: e } = await db.from("emails").select("id,team_id,thread_id,from,to,subject,text,html,attachments,created_at").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
    if (!e) throw notFound("Email");
    if (sc(c)) { const { data: t } = e.thread_id ? await db.from("inbox_threads").select("inbox_id").eq("id", e.thread_id).maybeSingle() : { data: null }; if (!t || !sc(c)!.includes(t.inbox_id)) throw notFound("Email"); }
    return { object: "extraction", email_id: e.id, data: await extractFromEmail(c.teamId, e, b) };
  });
  // ---------------------------------------------------------------- calendar: invites received in the Inbox
  route("GET", "/inbox/events", async (_r, c, _p, url) => {
    d.needFull(c);
    const sp = url.searchParams;
    let q = db.from("calendar_events").select("*").eq("team_id", c.teamId).order("starts_at", { ascending: true }).limit(clampLimit(url, 50, 200));
    if (sc(c)) q = q.in("inbox_id", sc(c)!);
    if (sp.get("inbox")) q = q.eq("inbox_id", (await getInbox(c.teamId, sp.get("inbox")!, sc(c))).id);
    if (sp.get("thread")) q = q.eq("thread_id", sp.get("thread")!);
    const status = sp.get("status");
    if (status) { if (!["needs_action", "accepted", "declined", "tentative", "cancelled"].includes(status)) throw bad("status must be needs_action, accepted, declined, tentative or cancelled"); q = q.eq("status", status); }
    // Upcoming by default; from/to are ISO dates.
    const from = sp.get("from") || (sp.get("past") === "true" ? null : new Date(Date.now() - 86400e3).toISOString());
    if (from) { if (isNaN(Date.parse(from))) throw bad("from must be an ISO 8601 date"); q = q.gte("starts_at", new Date(from).toISOString()); }
    if (sp.get("to")) { if (isNaN(Date.parse(sp.get("to")!))) throw bad("to must be an ISO 8601 date"); q = q.lte("starts_at", new Date(sp.get("to")!).toISOString()); }
    const { data } = await q;
    return { object: "list", data: (data || []).map(eventOut) };
  });
  const getEvent = async (c: Any, id: string) => {
    if (!isUuid(id)) throw notFound("Event");
    const { data: ev } = await db.from("calendar_events").select("*").eq("team_id", c.teamId).eq("id", id).maybeSingle();
    if (!ev || (sc(c) && !sc(c)!.includes(ev.inbox_id))) throw notFound("Event");
    return ev;
  };
  route("GET", "/inbox/events/:id", async (_r, c, p) => { d.needFull(c); return eventOut(await getEvent(c, p.id)); });
  route("POST", "/inbox/events/:id/respond", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const ev = await getEvent(c, p.id);
    const out = await respondToInvite(c, ev, b, d.sendEmails);
    await emit(c.teamId, "inbox.calendar.responded", { event_id: ev.id, inbox_id: ev.inbox_id, thread_id: ev.thread_id, uid: ev.uid, response: out.status });
    return eventOut(out);
  });
  route("GET", "/inbox/threads/:id", async (_r, c, p) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const [{ byId }, { data: msgs }, { data: notes }, { data: drafts }, { data: runs }] = await Promise.all([
      labelMap(c.teamId),
      db.from("emails").select("id,direction,from,to,cc,subject,text,html,status,created_at,headers,attachments,screening").eq("thread_id", t.id).order("created_at").limit(100),
      db.from("inbox_notes").select("*").eq("thread_id", t.id).order("created_at"),
      db.from("inbox_drafts").select("*").eq("thread_id", t.id).eq("status", "draft").order("updated_at", { ascending: false }),
      db.from("inbox_agent_runs").select("id,status,actions,summary,error,created_at").eq("thread_id", t.id).order("created_at", { ascending: false }).limit(5),
    ]);
    const { data: events } = await db.from("calendar_events").select("*").eq("thread_id", t.id).order("starts_at");
    const who = await people([t.assignee_id, ...(notes || []).map((n: Any) => n.author_id)]);
    const strip = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
    return {
      ...threadOut(t, byId, who),
      messages: (msgs || []).map((m: Any) => ({ id: m.id, direction: m.direction, screening: m.screening && m.screening.verdict !== "safe" ? { verdict: m.screening.verdict, reasons: m.screening.reasons } : null, from: m.from, to: m.to, cc: m.cc, subject: m.subject, status: m.status, created_at: m.created_at, message_id: m.headers?.["message-id"] || null, text: (m.text || (m.html ? strip(m.html) : "")).slice(0, 20000), attachments: (m.attachments || []).map((a: Any) => a.filename) })),
      notes: (notes || []).map((n: Any) => ({ id: n.id, body: n.body, author: n.author_kind === "agent" ? { agent: true } : who.get(n.author_id) || null, created_at: n.created_at })),
      drafts: (drafts || []).map(draftOut),
      agent_runs: runs || [],
      calendar_events: (events || []).map(eventOut),
    };
  });
  route("POST", "/inbox/threads/:id/reply", async (_r, c, p, _u, b) => {
    const t = await getThread(c.teamId, p.id, sc(c));
    const text = String(b?.text || "").trim();
    const html = b?.html ? String(b.html) : text ? textToHtml(text) : "";
    if (!text && !html) throw bad("Write a reply in `text` or `html`");
    const { data: last } = await db.from("emails").select("headers").eq("thread_id", t.id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const mid = last?.headers?.["message-id"];
    const refs = [last?.headers?.references, mid].filter(Boolean).join(" ").trim();
    const [out] = await d.sendEmails(c, [{ from: b?.from || t.mailbox, to: [t.contact], cc: b?.cc || undefined, subject: reSubject(t.subject), text: text || undefined, html, headers: mid ? { "In-Reply-To": mid, References: refs } : {}, tags: [{ name: "source", value: "inbox" }] }], null);
    if (b?.draft_id && isUuid(String(b.draft_id))) await db.from("inbox_drafts").update({ status: "sent", sent_email_id: out.id }).eq("team_id", c.teamId).eq("id", b.draft_id);
    await emit(c.teamId, "inbox.email.sent", { email_id: out.id, thread_id: t.id, inbox_id: t.inbox_id, to: [t.contact], subject: reSubject(t.subject), draft_id: b?.draft_id || null });
    return { object: "email", id: out.id, thread_id: t.id };
  });
  route("PATCH", "/inbox/threads/:id", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const patch: Any = {};
    if (b?.status) { if (!STATUSES.includes(b.status)) throw bad("status must be open, archived, spam or trash"); patch.status = b.status; }
    if (typeof b?.unread === "boolean") patch.unread = b.unread;
    if (b?.assignee !== undefined) patch.assignee_id = b.assignee === null || b.assignee === "" || b.assignee === "none" ? null : await member(c, b.assignee);
    if (Array.isArray(b?.labels)) {
      const { rows } = await labelMap(c.teamId);
      const ids: string[] = [];
      for (const name of b.labels.map((x: unknown) => String(x).trim()).filter(Boolean)) {
        let l = rows.find((x: Any) => x.name.toLowerCase() === name.toLowerCase());
        if (!l) { const { data } = await db.from("inbox_labels").insert({ team_id: c.teamId, name: name.slice(0, 40), color: "#a774f2" }).select("id,name").single(); l = data; if (l) rows.push(l); }
        if (l) ids.push(l.id);
      }
      patch.labels = ids;
    }
    if (!Object.keys(patch).length) throw bad("Nothing to change. Pass status, unread, assignee or labels.");
    await db.from("inbox_threads").update(patch).eq("id", t.id);
    await emit(c.teamId, "inbox.thread.updated", { thread_id: t.id, inbox_id: t.inbox_id, changes: { ...patch, ...(patch.labels ? { labels: b.labels } : {}) }, by: c.via === "dashboard" ? "member" : "api" });
    return { object: "inbox_thread", id: t.id, ...patch, labels: b?.labels };
  });
  route("GET", "/inbox/labels", async (_r, c) => { d.needFull(c); const { rows } = await labelMap(c.teamId); return { object: "list", data: rows }; });
  route("POST", "/inbox/threads/:id/agent", async (_r, c, p) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const run = await runAgent(c.teamId, t.id, { manual: true });
    return { object: "inbox_agent_run", ...(run || { status: "skipped" }) };
  });

  route("POST", "/inbox/threads/:id/copilot", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const q = String(b?.question || "").trim().slice(0, 2000);
    if (!q) throw bad("Ask a question in `question`");
    try { return { object: "inbox_copilot", answer: await copilot(c.teamId, t.id, q) }; } catch (e) { throw bad((e as Error).message); }
  });

  // ------------------------------------------------------------ notes (internal, never emailed)
  route("GET", "/inbox/threads/:id/notes", async (_r, c, p) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const { data } = await db.from("inbox_notes").select("*").eq("thread_id", t.id).order("created_at");
    const who = await people((data || []).map((n: Any) => n.author_id));
    return { object: "list", data: (data || []).map((n: Any) => ({ object: "inbox_note", id: n.id, body: n.body, author: n.author_kind === "agent" ? { agent: true } : who.get(n.author_id) || null, created_at: n.created_at })) };
  });
  route("POST", "/inbox/threads/:id/notes", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const t = await getThread(c.teamId, p.id, sc(c));
    const body = String(b?.body || "").trim();
    if (!body || body.length > 5000) throw bad("A note needs a body of 1 to 5,000 characters");
    const { data: n } = await db.from("inbox_notes").insert({ team_id: c.teamId, thread_id: t.id, author_id: c.userId, author_kind: "member", body }).select().single();
    await emit(c.teamId, "inbox.note.created", { note_id: n.id, thread_id: t.id, inbox_id: t.inbox_id, author: "member", body: n.body });
    return { object: "inbox_note", id: n.id, body: n.body, created_at: n.created_at };
  });
  route("DELETE", "/inbox/notes/:id", async (_r, c, p) => {
    d.needFull(c);
    if (!isUuid(p.id)) throw notFound("Note");
    const { data: n } = await db.from("inbox_notes").select("id,author_id,author_kind,thread_id").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
    if (!n) throw notFound("Note");
    if (sc(c)) await getThread(c.teamId, n.thread_id, sc(c));
    if (c.userId && n.author_kind === "member" && n.author_id !== c.userId) throw new HttpError(403, "forbidden", "You can only delete your own notes");
    await db.from("inbox_notes").delete().eq("id", n.id);
    return { object: "inbox_note", id: n.id, deleted: true };
  });

  // ------------------------------------------------------------ drafts (shared by the team; the agent writes them too)
  const getDraft = async (teamId: string, id: string, scope: string[] | null = null) => {
    if (!isUuid(id)) throw notFound("Draft");
    const { data } = await db.from("inbox_drafts").select("*").eq("team_id", teamId).eq("id", id).maybeSingle();
    if (!data || (scope && !scope.includes(data.inbox_id))) throw notFound("Draft");
    return data;
  };
  const addrList = (v: unknown, field: string) => {
    const list = (Array.isArray(v) ? v : v ? [v] : []).map((a) => String(a).trim()).filter(Boolean);
    if (list.length > 50) throw bad(`${field} can have at most 50 addresses`);
    for (const a of list) if (!EMAIL_RE.test(a.replace(/^.*<([^>]+)>.*$/, "$1"))) throw bad(`Invalid ${field} address: ${a}`);
    return list;
  };
  route("GET", "/inbox/drafts", async (_r, c, _p, url) => {
    d.needFull(c);
    let q = db.from("inbox_drafts").select("*").eq("team_id", c.teamId).eq("status", url.searchParams.get("status") || "draft").order("updated_at", { ascending: false }).limit(clampLimit(url));
    if (sc(c)) q = q.in("inbox_id", sc(c)!);
    const th = url.searchParams.get("thread_id"); if (th) q = q.eq("thread_id", th);
    const ib = url.searchParams.get("inbox"); if (ib) q = q.eq("inbox_id", (await getInbox(c.teamId, ib, sc(c))).id);
    const src = url.searchParams.get("source"); if (src) q = q.eq("source", src);
    const { data } = await q;
    return { object: "list", data: (data || []).map(draftOut) };
  });
  route("POST", "/inbox/drafts", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    const row: Any = { team_id: c.teamId, created_by: c.userId, source: "user" };
    if (b?.thread_id) {
      const t = await getThread(c.teamId, String(b.thread_id), sc(c));
      Object.assign(row, { thread_id: t.id, inbox_id: t.inbox_id, from: t.mailbox, to: [t.contact], subject: reSubject(t.subject) });
    } else if (b?.inbox) {
      const i = await getInbox(c.teamId, String(b.inbox), sc(c));
      Object.assign(row, { inbox_id: i.id, from: i.address });
    } else if (!b?.from) throw bad("Pass thread_id to reply in a conversation, or inbox (or from) to start a new email");
    if (sc(c) && !row.inbox_id) {
      if (sc(c)!.length !== 1) throw bad("Pass `inbox` (or `thread_id`): this key can use more than one inbox");
      const i = await getInbox(c.teamId, sc(c)![0]); Object.assign(row, { inbox_id: i.id, from: i.address });
    }
    if (b?.from && !sc(c)) row.from = String(b.from);
    if (b?.to !== undefined) row.to = addrList(b.to, "to");
    if (b?.cc !== undefined) row.cc = addrList(b.cc, "cc");
    if (b?.bcc !== undefined) row.bcc = addrList(b.bcc, "bcc");
    if (b?.subject !== undefined) row.subject = String(b.subject).slice(0, 998);
    row.text = String(b?.text || "").slice(0, 100000);
    row.html = b?.html ? String(b.html).slice(0, 500000) : row.text ? textToHtml(row.text) : null;
    const { data: dr, error } = await db.from("inbox_drafts").insert(row).select().single();
    if (error) throw bad(error.message);
    await emit(c.teamId, "inbox.draft.created", { draft_id: dr.id, thread_id: dr.thread_id, inbox_id: dr.inbox_id, source: "user" });
    return draftOut(dr);
  });
  route("GET", "/inbox/drafts/:id", async (_r, c, p) => { d.needFull(c); return draftOut(await getDraft(c.teamId, p.id, sc(c))); });
  route("PATCH", "/inbox/drafts/:id", async (_r, c, p, _u, b) => {
    d.needFull(c);
    const dr = await getDraft(c.teamId, p.id, sc(c));
    if (dr.status !== "draft") throw bad(`This draft was already ${dr.status}`);
    const patch: Any = {};
    if (b?.to !== undefined) patch.to = addrList(b.to, "to");
    if (b?.cc !== undefined) patch.cc = addrList(b.cc, "cc");
    if (b?.bcc !== undefined) patch.bcc = addrList(b.bcc, "bcc");
    if (b?.subject !== undefined) patch.subject = String(b.subject).slice(0, 998);
    if (b?.from !== undefined) patch.from = String(b.from);
    if (b?.text !== undefined) { patch.text = String(b.text).slice(0, 100000); if (b?.html === undefined) patch.html = patch.text ? textToHtml(patch.text) : null; }
    if (b?.html !== undefined) patch.html = b.html ? String(b.html).slice(0, 500000) : null;
    if (!Object.keys(patch).length) throw bad("Nothing to change");
    const { data } = await db.from("inbox_drafts").update(patch).eq("id", dr.id).select().single();
    return draftOut(data);
  });
  route("DELETE", "/inbox/drafts/:id", async (_r, c, p) => {
    d.needFull(c);
    const dr = await getDraft(c.teamId, p.id, sc(c));
    await db.from("inbox_drafts").update({ status: "discarded" }).eq("id", dr.id);
    await emit(c.teamId, "inbox.draft.discarded", { draft_id: dr.id, thread_id: dr.thread_id, inbox_id: dr.inbox_id });
    return { object: "inbox_draft", id: dr.id, discarded: true };
  });
  route("POST", "/inbox/drafts/:id/send", async (_r, c, p) => {
    d.needFull(c);
    const dr = await getDraft(c.teamId, p.id, sc(c));
    if (dr.status !== "draft") throw bad(`This draft was already ${dr.status}`);
    if (!dr.to?.length) throw bad("Add at least one recipient (to) before sending");
    if (!dr.text && !dr.html) throw bad("The draft is empty");
    let headers: Any = {};
    if (dr.thread_id) {
      const { data: last } = await db.from("emails").select("headers").eq("thread_id", dr.thread_id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
      const mid = last?.headers?.["message-id"];
      if (mid) headers = { "In-Reply-To": mid, References: [last?.headers?.references, mid].filter(Boolean).join(" ").trim() };
    }
    const [out] = await d.sendEmails(c, [{ from: dr.from, to: dr.to, cc: dr.cc?.length ? dr.cc : undefined, bcc: dr.bcc?.length ? dr.bcc : undefined, subject: dr.subject || "(no subject)", text: dr.text || undefined, html: dr.html || undefined, headers, tags: [{ name: "source", value: dr.source === "agent" ? "inbox_agent_draft" : "inbox" }] }], `draft-${dr.id}`);
    await db.from("inbox_drafts").update({ status: "sent", sent_email_id: out.id }).eq("id", dr.id);
    await emit(c.teamId, "inbox.draft.sent", { draft_id: dr.id, email_id: out.id, thread_id: dr.thread_id, inbox_id: dr.inbox_id, to: dr.to, subject: dr.subject || "(no subject)" });
    if (dr.thread_id) await emit(c.teamId, "inbox.email.sent", { email_id: out.id, thread_id: dr.thread_id, inbox_id: dr.inbox_id, to: dr.to, subject: dr.subject || "(no subject)", draft_id: dr.id });
    return { object: "email", id: out.id, draft_id: dr.id, thread_id: dr.thread_id };
  });
}
