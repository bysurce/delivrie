// Content guard: bans scam accounts the moment they write scam content, before anything can be sent.
//
// Every write that carries message text is scored with outbound_scan.ts before its handler runs: sending (API, batch,
// MCP), broadcasts, templates, drafts, inbox replies, the AI writer and assistant prompts, customer support messages,
// and the dashboard's live check while someone is still typing (POST /dashboard/screen, called by the composer as
// they type). See guardContent.
//
// Policy:
//   - Clear scam (verdict "block", score >= 8), or borderline (review, 5–7) from an account that isn't established:
//     the person is banned (auth ban, which also blocks every network address they've used — see the ip_bans
//     migration), the address of this request is blocked, the account's sending is paused and everything queued is
//     canceled. Delivrie's admins get an email. The scammer gets no explanation beyond "account suspended".
//   - Established accounts (paying and over 30 days old) are never auto-banned: clear scam content pauses their
//     sending and alerts the admins instead; borderline content passes here and is screened again at send time.
//   - Delivrie's own staff are never screened (they test scam samples in the admin area).
// Bans are lifted in Admin → Users (Unban) and sending resumed in Admin → Workspaces.

import { collectContent as collect, type OutboundScan, scanOutbound } from "./outbound_scan.ts";
import { type Any, db, domainOf, HttpError } from "./util.ts";

type Ctx = { teamId: string; userId: string | null; ip?: string; via: string; email?: string; apiKey?: Any };
type Deps = { alertAdmins: (subject: string, text: string) => Promise<void>; onIpBlocked: (ip: string) => void };
let deps: Deps | null = null;
export function setAbuseDeps(d: Deps) { deps = d; }

// Paths whose bodies carry message content. GET requests are never screened.
const GUARDED = /^\/(emails(\/batch)?|emails\/[^/]+\/(forward|reply)|broadcasts(\/[^/]+(\/send)?)?|templates(\/[^/]+(\/publish)?)?|drafts(\/[^/]+)?|inbox\/.+|ai\/.+|assistant(\/.*)?|chat(\/.*)?|dashboard\/(screen|chat|assistant|ai)(\/.*)?|support\/(?!admin\/).+|automations(\/[^/]+)?)$/;
const displayName = (from: string) => { const m = String(from || "").match(/^\s*"?([^"<]*?)"?\s*</); return m ? m[1].trim() : ""; };

const staffCache = new Map<string, { at: number; staff: boolean }>();
async function isStaff(userId: string | null) {
  if (!userId) return false;
  const hit = staffCache.get(userId);
  if (hit && Date.now() - hit.at < 300_000) return hit.staff;
  const { data } = await db.from("platform_admins").select("role").eq("user_id", userId).maybeSingle();
  staffCache.set(userId, { at: Date.now(), staff: !!data });
  return !!data;
}

/** Runs before every handler. Throws (after banning) when the content is a scam. */
export async function guardContent(c: Ctx, method: string, path: string, body: Any) {
  if (method === "GET" || !GUARDED.test(path)) return;
  if (await isStaff(c.userId)) return;
  // Broadcasts and templates are saved straight from the dashboard; sending or publishing one screens what's stored.
  const stored = path.match(/^\/(broadcasts|templates)\/([^/]+)\/(send|publish)$/);
  if (stored) {
    const { data } = await db.from(stored[1]).select(stored[1] === "broadcasts" ? "subject,html,text,from,preview_text" : "subject,html,text,from,content").eq("team_id", c.teamId).eq("id", stored[2]).maybeSingle();
    body = { ...(data || {}), ...(body || {}) };
  }
  if (body == null) return;
  const { subject, text, from } = collect(body);
  if ((subject + text).replace(/\s+/g, "").length < 20) return;
  const html = /<[a-z][\s\S]*>/i.test(text) ? text : null;
  const { data: doms } = await db.from("domains").select("name").eq("team_id", c.teamId).eq("status", "verified");
  const scan = scanOutbound({ subject, html, text: html ? null : text, fromName: displayName(from), fromDomain: domainOf(from || "") || undefined, ownDomains: (doms || []).map((d: Any) => d.name) });
  if (scan.verdict === "clean") return;
  const { data: t } = await db.from("teams").select("id,name,created_at,plan_transactional,parent_team_id").eq("id", c.teamId).maybeSingle();
  if (!t) return;
  // Workspaces Delivrie's own staff belong to (our own products) are treated as established: paused, never banned.
  const { data: mem } = await db.from("team_members").select("user_id").eq("team_id", t.id);
  let staffTeam = false;
  for (const m of mem || []) if (await isStaff(m.user_id)) { staffTeam = true; break; }
  const established = staffTeam || ((t.plan_transactional || "free") !== "free" && Date.now() - new Date(t.created_at).getTime() > 30 * 864e5);
  if (established && scan.verdict === "review") return; // screened again at send time (spam_guard.ts)
  if (established) {
    await pauseTeam(t.id, "Sending is paused for a review: an email from this account looks like a scam or phishing. Write to support@delivrie.io and we'll clear it.");
    await deps?.alertAdmins(`Paused ${t.name}: scam content (established account, not banned)`, report(c, t, scan, subject, path, "Sending paused; the account was not banned because it pays and is over 30 days old."));
    throw new HttpError(403, "sending_paused", "Sending is paused for a review. Contact support@delivrie.io.");
  }
  const banned = await banTeam(c, t, scan, `Scam content (${path})`);
  await deps?.alertAdmins(`Banned ${t.name}: scam content`, report(c, t, scan, subject, path, `Banned ${banned.users.length} account(s) (${banned.users.join(", ") || "none"}), blocked ${banned.ips} network address(es), canceled ${banned.canceled} queued email(s). Undo in Admin → Users (Unban) and Admin → Workspaces (Resume).`));
  throw new HttpError(403, "account_suspended", "This account has been suspended. Contact support@delivrie.io if you think this is a mistake.");
}

function report(c: Ctx, t: Any, scan: OutboundScan, subject: string, path: string, outcome: string) {
  return `${t.name} (created ${new Date(t.created_at).toUTCString()}) wrote content scored as ${scan.verdict} (score ${scan.score}) in ${path} via ${c.via}${c.email ? ` by ${c.email}` : ""}${c.ip ? ` from ${c.ip}` : ""}.\n\nSubject: ${subject || "(none)"}\n- ${scan.reasons.join("\n- ")}\n\n${outcome}`;
}

async function pauseTeam(teamId: string, reason: string) {
  await db.from("teams").update({ sending_paused_at: new Date().toISOString(), sending_paused_reason: reason }).eq("id", teamId).is("sending_paused_at", null);
}

/** Bans everyone in the workspace (and the acting person), blocks their addresses, stops all its mail. */
export async function banTeam(c: { userId: string | null; ip?: string; teamId: string }, t: Any, scan: OutboundScan, why: string) {
  const reason = `Banned automatically: ${why}. ${scan.reasons.slice(0, 3).join("; ")}`.slice(0, 500);
  await pauseTeam(t.id, "This account has been suspended.");
  const { data: canceled } = await db.from("emails").update({ status: "canceled", held_reason: null }).eq("team_id", t.id).eq("direction", "outbound").in("status", ["queued", "scheduled", "held"]).select("id");
  await db.from("broadcasts").update({ status: "draft", scheduled_at: null }).eq("team_id", t.id).in("status", ["scheduled", "sending"]);
  await db.from("api_keys").update({ expires_at: new Date().toISOString() }).eq("team_id", t.id).then(() => {}, () => {});
  const { data: members } = await db.from("team_members").select("user_id").eq("team_id", t.id);
  const ids = new Set<string>((members || []).map((m: Any) => m.user_id));
  if (c.userId) ids.add(c.userId);
  const users: string[] = [];
  let ips = 0;
  for (const id of ids) {
    if (await isStaff(id)) continue;
    // Members of a paying workspace elsewhere are left alone (they may have been invited into this one).
    const { data: other } = await db.from("team_members").select("team_id,teams!inner(plan_transactional)").eq("user_id", id).neq("team_id", t.id);
    if ((other || []).some((o: Any) => (o.teams?.plan_transactional || "free") !== "free")) continue;
    if (c.ip && id === c.userId) await db.rpc("note_ip", { p_user: id, p_team: t.id, p_ip: c.ip }).then(() => {}, () => {});
    const { data: u } = await db.auth.admin.updateUserById(id, { ban_duration: "87600h" } as Any);
    if (u?.user?.email) users.push(u.user.email);
    // The ban trigger blocks the person's addresses; make sure this one is blocked even if it was never recorded.
    const { data: n } = await db.rpc("block_user_ips", { p_user: id, p_email: u?.user?.email || null, p_reason: reason });
    ips += Number(n) || 0;
  }
  // An API-key request comes from the scammer's server: block that address too, unless a paying customer or admin uses it.
  if (c.ip) {
    const { data: shared } = await db.from("account_ips").select("user_id,team_id").eq("ip", c.ip).limit(50);
    const ok = !(shared || []).some((s: Any) => s.team_id && s.team_id !== t.id);
    if (ok) { await db.from("blocked_ips").upsert({ ip: c.ip, reason, user_id: c.userId, expires_at: new Date(Date.now() + 90 * 864e5).toISOString() }); ips++; }
    deps?.onIpBlocked(c.ip);
  }
  await db.from("audit_logs").insert({ team_id: t.id, actor_type: "system", actor_label: "Delivrie", action: "account.banned", target_type: "team", target_id: t.id, target_label: t.name, metadata: { reason, score: scan.score, reasons: scan.reasons, users }, ip: c.ip || null }).then(() => {}, () => {});
  return { users, ips, canceled: canceled?.length || 0 };
}
