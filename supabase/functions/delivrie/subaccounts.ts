// Sub-accounts: a separate Delivrie account for each customer of a platform built on Delivrie, with its own domains,
// inboxes, contacts, templates, keys and logs, kept apart from every other customer. The parent creates and manages
// them with its own API key: send `Delivrie-Account: <sub-account id or client_id>` to act inside one.
//
// They have no members and no billing of their own: they're on the parent's plan, and their sending counts toward
// the parent's allowance and invoice (team_usage includes them). Plan limits (domains, inboxes, pods, webhooks)
// apply to the parent and its sub-accounts together.
import { type Any, bad, db, HttpError, notFound, randomToken, sha256 } from "./util.ts";

/** How many sub-accounts each plan can create (0 = none; enterprise is unlimited). */
export const SUB_ACCOUNT_LIMITS: Record<string, number> = { free: 0, basic: 0, starter: 3, pro: 25, scale: 250, enterprise: -1 };

/** A team and the account it belongs to: `root` is the parent (or itself), `ids` every team in the family. */
export async function family(teamId: string): Promise<{ root: string; ids: string[] }> {
  const { data: t } = await db.from("teams").select("id,parent_team_id").eq("id", teamId).maybeSingle();
  const root = t?.parent_team_id || teamId;
  const { data: kids } = await db.from("teams").select("id").eq("parent_team_id", root);
  return { root, ids: [root, ...(kids || []).map((k: Any) => k.id)] };
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
async function findSub(parentId: string, ref: string) {
  const r = String(ref || "").trim();
  if (!r) return null;
  const q = db.from("teams").select("*").eq("parent_team_id", parentId);
  const { data } = await (isUuid(r) ? q.eq("id", r) : q.eq("client_id", r)).maybeSingle();
  return data;
}

/** `Delivrie-Account` on a request: the parent's full, unscoped key acts inside one of its sub-accounts. */
export async function actAs(c: Any, ref: string | null) {
  if (!ref) return c;
  if (!c.apiKey || c.permission !== "full" || c.inboxScope || c.apiKey.domain_id) throw new HttpError(403, "restricted_api_key", "Only a full access key that isn't limited to a domain, inbox or pod can act in a sub-account");
  const sub = await findSub(c.teamId, ref);
  if (!sub) throw new HttpError(404, "not_found", `No sub-account ${ref} under this account`);
  if (sub.closed_at) throw new HttpError(403, "account_closed", "This sub-account is closed");
  return { ...c, teamId: sub.id, parentTeamId: c.teamId, subAccount: sub.id };
}

const out = (t: Any, extra: Any = {}) => ({ object: "sub_account", id: t.id, name: t.name, client_id: t.client_id || null, metadata: t.metadata || {}, plan: t.plan_transactional, status: t.closed_at ? "closed" : "active", closed_at: t.closed_at || null, created_at: t.created_at, ...extra });
function meta(v: Any, cur: Any = {}) {
  if (v === undefined) return cur;
  if (v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) throw bad("metadata must be an object");
  const next = { ...cur };
  for (const [k, x] of Object.entries(v)) { if (x === null) delete next[k]; else next[String(k).slice(0, 40)] = typeof x === "string" ? x.slice(0, 500) : x; }
  if (Object.keys(next).length > 50) throw bad("metadata can have at most 50 keys");
  return next;
}
async function newKey(teamId: string, name: string) {
  const token = "dlv_" + randomToken(24);
  const { data, error } = await db.from("api_keys").insert({ team_id: teamId, name: name.slice(0, 80), prefix: token.slice(0, 8), key_hash: await sha256(token), permission: "full" }).select("id").single();
  if (error) throw bad(error.message);
  return { id: data.id, token };
}

type Route = (m: string, p: string, h: (r: Request, c: Any, p: Any, u: URL, b: Any) => Promise<Any>) => void;
export function registerSubAccounts(route: Route, needFull: (c: Any) => void) {
  // Sub-accounts are managed from the parent only: never from inside one, and never by a scoped key.
  const parentOnly = async (c: Any) => {
    needFull(c);
    if (c.subAccount) throw new HttpError(403, "restricted_api_key", "Manage sub-accounts without the Delivrie-Account header");
    if (c.inboxScope || c.apiKey?.domain_id) throw new HttpError(403, "restricted_api_key", "This API key can't manage sub-accounts");
    const { data: t } = await db.from("teams").select("id,parent_team_id,plan_transactional,closed_at").eq("id", c.teamId).single();
    if (t.parent_team_id) throw new HttpError(403, "restricted_api_key", "A sub-account can't have sub-accounts");
    return t;
  };
  route("GET", "/sub-accounts", async (_r, c, _p, url) => {
    await parentOnly(c);
    let q = db.from("teams").select("*").eq("parent_team_id", c.teamId).order("created_at", { ascending: false }).limit(Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100));
    if (url.searchParams.get("client_id")) q = q.eq("client_id", url.searchParams.get("client_id")!);
    if (url.searchParams.get("status") === "active") q = q.is("closed_at", null);
    const { data } = await q;
    return { object: "list", data: (data || []).map((t: Any) => out(t)) };
  });
  route("POST", "/sub-accounts", async (_r, c, _p, _u, b) => {
    const parent = await parentOnly(c);
    const name = String(b?.name || "").trim().slice(0, 80);
    if (!name) throw bad("Give the sub-account a name, e.g. your customer's name");
    const client_id = b?.client_id ? String(b.client_id).trim().slice(0, 128) : null;
    if (client_id) { const had = await findSub(c.teamId, client_id); if (had) return out(had); } // safe to retry
    const cap = SUB_ACCOUNT_LIMITS[parent.plan_transactional || "free"] ?? 0;
    if (cap === 0) throw new HttpError(403, "plan_limit_reached", "Sub-accounts are on Starter and above. Upgrade in Billing: https://delivrie.io/billing");
    if (cap > 0) {
      const { count } = await db.from("teams").select("id", { count: "exact", head: true }).eq("parent_team_id", c.teamId).is("closed_at", null);
      if ((count || 0) >= cap) throw new HttpError(403, "plan_limit_reached", `Your plan includes ${cap.toLocaleString("en-US")} sub-accounts. Upgrade in Billing for more.`);
    }
    const { data: t, error } = await db.from("teams").insert({ name, parent_team_id: c.teamId, client_id, metadata: meta(b?.metadata), plan_transactional: parent.plan_transactional, created_by: c.userId || null }).select("*").single();
    if (error) throw /duplicate|unique/.test(error.message) ? new HttpError(409, "sub_account_exists", `A sub-account with client_id ${client_id} already exists`) : bad(error.message);
    // A key for the sub-account itself, shown once (for handing to the customer, or for your own backend).
    const key = b?.create_api_key === false ? null : await newKey(t.id, "Created with the sub-account");
    return out(t, key ? { api_key: { id: key.id, token: key.token } } : {});
  });
  route("GET", "/sub-accounts/:id", async (_r, c, p) => {
    await parentOnly(c);
    const t = await findSub(c.teamId, decodeURIComponent(p.id));
    if (!t) throw notFound("Sub-account");
    const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
    const [{ count: sent }, { count: domains }, { count: inboxes }] = await Promise.all([
      db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", t.id).eq("direction", "outbound").gte("created_at", month),
      db.from("domains").select("id", { count: "exact", head: true }).eq("team_id", t.id),
      db.from("inboxes").select("id", { count: "exact", head: true }).eq("team_id", t.id),
    ]);
    return out(t, { usage: { emails_this_month: sent || 0, domains: domains || 0, inboxes: inboxes || 0 } });
  });
  route("PATCH", "/sub-accounts/:id", async (_r, c, p, _u, b) => {
    await parentOnly(c);
    const t = await findSub(c.teamId, decodeURIComponent(p.id));
    if (!t) throw notFound("Sub-account");
    const patch: Any = {};
    if (b?.name !== undefined) { const n = String(b.name || "").trim().slice(0, 80); if (!n) throw bad("name can't be empty"); patch.name = n; }
    if (b?.metadata !== undefined) patch.metadata = meta(b.metadata, t.metadata);
    if (b?.status === "closed" || b?.status === "active") patch.closed_at = b.status === "closed" ? (t.closed_at || new Date().toISOString()) : null;
    if (!Object.keys(patch).length) throw bad("Nothing to change. Pass name, metadata or status (active or closed).");
    const { data } = await db.from("teams").update(patch).eq("id", t.id).select("*").single();
    return out(data);
  });
  // Closing stops its keys and sending at once; its data stays until you delete it.
  route("DELETE", "/sub-accounts/:id", async (_r, c, p) => {
    await parentOnly(c);
    const t = await findSub(c.teamId, decodeURIComponent(p.id));
    if (!t) throw notFound("Sub-account");
    const { count } = await db.from("domains").select("id", { count: "exact", head: true }).eq("team_id", t.id);
    if (count) throw new HttpError(409, "sub_account_not_empty", `This sub-account still has ${count} domain${count === 1 ? "" : "s"}. Remove them first, or close it instead (PATCH status: closed).`);
    await db.from("api_keys").delete().eq("team_id", t.id);
    await db.from("teams").delete().eq("id", t.id);
    return { object: "sub_account", id: t.id, deleted: true };
  });
  route("POST", "/sub-accounts/:id/api-keys", async (_r, c, p, _u, b) => {
    await parentOnly(c);
    const t = await findSub(c.teamId, decodeURIComponent(p.id));
    if (!t) throw notFound("Sub-account");
    if (t.closed_at) throw new HttpError(403, "account_closed", "This sub-account is closed");
    const key = await newKey(t.id, String(b?.name || "Created by the parent account"));
    return { object: "api_key", id: key.id, token: key.token, sub_account_id: t.id };
  });
}
