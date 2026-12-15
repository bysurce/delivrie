// Content guard: bans scam accounts the moment they write scam content, before anything can be sent.
//
// Every write that carries message text is scored with outbound_scan.ts before its handler runs: sending (API, batch,
// MCP), broadcasts, templates, drafts, inbox replies, the AI writer and assistant prompts, customer support messages,
// and the dashboard's live check while someone is still typing (POST /dashboard/screen, called by the composer as
// they type). See guardContent.
//
// Policy (the same for every account: new or old, free or paying):
//   Anything that reads as a scam or spam (verdict "review" or "block", score >= 5) is stopped on the spot:
//   everyone in the workspace is banned and signed out, every network address they've used is blocked
//   (block_user_ips), including this request's, its sending is paused, everything queued is canceled and its API keys
//   stop working. The account owners get an email saying their sending is under review and that we'll restore it if
//   it's legitimate; Delivrie's admins get the full report. Only Delivrie's own staff accounts are exempt (they test
//   scam samples in the admin area), and their workspaces are paused like anyone's, but staff are never banned.
// Bans are lifted in Admin → Users (Unban) and sending resumed in Admin → Workspaces.

import { collectContent as collect, type OutboundScan, scanOutbound } from "./outbound_scan.ts";
import { type Any, db, domainOf, HttpError } from "./util.ts";
import { activeRules, countHits, learnFromBan } from "./abuse_rules.ts";

type Ctx = { teamId: string; userId: string | null; ip?: string; via: string; email?: string; apiKey?: Any };
type Deps = { alertAdmins: (subject: string, text: string) => Promise<void>; onIpBlocked: (ip: string) => void; notifyReview: (team: { id: string; name: string }) => Promise<void> };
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

// Delivrie's own workspaces (any member is Delivrie staff) are never screened, stopped or banned, however the request
// arrives. Checking only the signed-in person missed API-key requests (no person), so an app's sign-in email once got
// Delivrie's own workspace banned and every one of its keys switched off.
const staffTeamCache = new Map<string, { at: number; staff: boolean }>();
// Trusted workspaces (teams.trusted_at, set by Delivrie staff in Admin for senders they've vetted) get the same pass.
export async function teamHasStaff(teamId: string | null | undefined) {
  if (!teamId) return false;
  const hit = staffTeamCache.get(teamId);
  if (hit && Date.now() - hit.at < 60_000) return hit.staff;
  const { data: tr } = await db.from("teams").select("trusted_at").eq("id", teamId).maybeSingle();
  let staff = !!tr?.trusted_at;
  const { data: mem } = staff ? { data: [] } : await db.from("team_members").select("user_id").eq("team_id", teamId);
  for (const m of mem || []) if (await isStaff(m.user_id)) { staff = true; break; }
  staffTeamCache.set(teamId, { at: Date.now(), staff });
  return staff;
}

/** Runs before every handler. Throws (after banning) when the content is a scam. */
export async function guardContent(c: Ctx, method: string, path: string, body: Any) {
  if (method === "GET" || !GUARDED.test(path)) return;
  if (await isStaff(c.userId) || await teamHasStaff(c.teamId)) return;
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
  // Broadcasts, templates and automations are filled in per contact at send time, so their {{first_name}}-style
  // tags are Delivrie's own personalisation, not a spam tool's leftovers.
  const templated = /^\/(broadcasts|templates|automations)\b/.test(path);
  const scan = scanOutbound({ subject, html, text: html ? null : text, fromName: displayName(from), fromDomain: domainOf(from || "") || undefined, ownDomains: (doms || []).map((d: Any) => d.name), rules: await activeRules(), templated });
  await countHits(scan.rules);
  if (scan.verdict === "clean") return;
  const { data: t } = await db.from("teams").select("id,name,created_at,plan_transactional,parent_team_id").eq("id", c.teamId).maybeSingle();
  if (!t) return;
  await stopForReview(c, t, scan, subject, path);
}

/** Bans, blocks, pauses and cancels (banTeam), tells the owners it's under review, alerts Delivrie, then refuses. */
export async function stopForReview(c: { userId: string | null; ip?: string; teamId: string; via?: string; email?: string }, t: Any, scan: OutboundScan, subject: string, path: string): Promise<void> {
  if (await teamHasStaff(t?.id || c.teamId)) return; // trusted or staff workspace: never stopped
  // Owners are emailed before the ban so the address list is still readable the same way as for any pause.
  await deps?.notifyReview({ id: t.id, name: t.name }).catch(() => {});
  const banned = await banTeam(c, t, scan, `Scam content (${path})`);
  await deps?.alertAdmins(`Stopped ${t.name}: scam/spam content`, report(c as Ctx, t, scan, subject, path, `Banned ${banned.users.length} account(s) (${banned.users.join(", ") || "none"}), blocked ${banned.ips} network address(es), canceled ${banned.canceled} queued email(s). The owners were told it's under review.\n\nIf it's legitimate: Admin → Users → Unban, then Admin → Workspaces → Resume sending, and reply to them. If it isn't, leave it.`));
  throw new HttpError(403, "account_suspended", "Your account is under review: something you wrote looks like spam or a scam, so sending is stopped. We've emailed you; if it's legitimate we'll restore it.");
}

function report(c: Ctx, t: Any, scan: OutboundScan, subject: string, path: string, outcome: string) {
  return `${t.name} (created ${new Date(t.created_at).toUTCString()}) wrote content scored as ${scan.verdict} (score ${scan.score}) in ${path} via ${c.via}${c.email ? ` by ${c.email}` : ""}${c.ip ? ` from ${c.ip}` : ""}.\n\nSubject: ${subject || "(none)"}\n- ${scan.reasons.join("\n- ")}\n\n${outcome}`;
}

async function pauseTeam(teamId: string, reason: string) {
  await db.from("teams").update({ sending_paused_at: new Date().toISOString(), sending_paused_reason: reason }).eq("id", teamId).is("sending_paused_at", null);
}

/** Bans everyone in the workspace (and the acting person), blocks their addresses, stops all its mail. */
export async function banTeam(c: { userId: string | null; ip?: string; teamId: string }, t: Any, scan: OutboundScan, why: string) {
  if (await teamHasStaff(t.id)) { console.warn("refused to ban a Delivrie staff workspace", t.id, why); return { users: [], ips: 0, canceled: 0 }; }
  const reason = `Banned automatically: ${why}. ${scan.reasons.slice(0, 3).join("; ")}`.slice(0, 500);
  await pauseTeam(t.id, "This account has been suspended.");
  const { data: canceled } = await db.from("emails").update({ status: "canceled", held_reason: null }).eq("team_id", t.id).eq("direction", "outbound").in("status", ["queued", "scheduled"]).select("id"); // spam-held emails stay for Admin → Spam review
  await db.from("broadcasts").update({ status: "draft", scheduled_at: null }).eq("team_id", t.id).in("status", ["scheduled", "sending"]);
  await db.from("api_keys").update({ expires_at: new Date().toISOString() }).eq("team_id", t.id).then(() => {}, () => {});
  const { data: members } = await db.from("team_members").select("user_id").eq("team_id", t.id);
  const ids = new Set<string>((members || []).map((m: Any) => m.user_id));
  if (c.userId) ids.add(c.userId);
  const users: string[] = [];
  let ips = 0;
  for (const id of ids) {
    if (await isStaff(id)) continue;
    if (c.ip && id === c.userId) await db.rpc("note_ip", { p_user: id, p_team: t.id, p_ip: c.ip }).then(() => {}, () => {});
    const { data: u } = await db.auth.admin.updateUserById(id, { ban_duration: "87600h" } as Any);
    if (u?.user?.email) users.push(u.user.email);
    // The ban trigger blocks the person's addresses; make sure this one is blocked even if it was never recorded.
    const { data: n } = await db.rpc("block_user_ips", { p_user: id, p_email: u?.user?.email || null, p_reason: reason });
    ips += Number(n) || 0;
  }
  // The address this request came from is always blocked too (for an API key, the scammer's server). The only
  // exception is an address Delivrie's own staff use, so a ban can never lock us out of the admin area.
  // Not for API-key requests: those come from the customer's server, often a shared cloud address (Supabase, Vercel,
  // AWS) that other, honest customers send from too. The keys are already switched off above.
  if (c.ip && (c as Any).via !== "api") {
    const { data: shared } = await db.from("account_ips").select("user_id").eq("ip", c.ip).limit(200);
    let staffIp = false;
    for (const sh of shared || []) if (await isStaff(sh.user_id)) { staffIp = true; break; }
    if (!staffIp) { await db.from("blocked_ips").upsert({ ip: c.ip, reason, user_id: c.userId, expires_at: new Date(Date.now() + 90 * 864e5).toISOString() }); ips++; deps?.onIpBlocked(c.ip); }
  }
  // Everything this account sent becomes a rule, so the same ring can't come back with the same links or subjects.
  // Only when the ban was for scam content: a ban for behaviour alone (a volume spike, a link to a banned account)
  // says nothing about what they sent, and learning from it would brand a real sender's own domain as a scam.
  const behaviourOnly = /\(monitor:/.test(why) || (c as Any).via === "monitor";
  if (!behaviourOnly) await learnFromBan(t.id, t.name).catch((e) => console.error("learn from ban", e));
  await db.from("audit_logs").insert({ team_id: t.id, actor_type: "system", actor_label: "Delivrie", action: "account.banned", target_type: "team", target_id: t.id, target_label: t.name, metadata: { reason, score: scan.score, reasons: scan.reasons, users }, ip: c.ip || null }).then(() => {}, () => {});
  return { users, ips, canceled: canceled?.length || 0 };
}

/** Someone already banned, back under a new account (same browser, or found linked by the monitor): banned again on
 *  the spot, with their new email, browser and addresses, and without the "under review" email. */
export async function banEvader(c: { userId: string | null; ip?: string; teamId: string; via?: string; email?: string }, why: string): Promise<void> {
  if (await teamHasStaff(c.teamId)) return; // trusted or staff workspace: never banned
  if (await isStaff(c.userId)) throw new HttpError(403, "account_suspended", "This account has been suspended.");
  const { data: t } = await db.from("teams").select("id,name,created_at").eq("id", c.teamId).maybeSingle();
  const scan: OutboundScan = { verdict: "block", score: 10, reasons: [why] };
  if (t) {
    const r = await banTeam(c, t, scan, why);
    await deps?.alertAdmins(`Banned ${t.name}: ${why.toLowerCase()}`, `${c.email || "An account"} in ${t.name}${c.ip ? ` (from ${c.ip})` : ""} was banned automatically: ${why}.\n\nBanned ${r.users.join(", ") || "no accounts"}, blocked ${r.ips} address(es), canceled ${r.canceled} queued email(s).`);
  } else if (c.userId) {
    await db.auth.admin.updateUserById(c.userId, { ban_duration: "87600h" } as Any);
  }
  throw new HttpError(403, "account_suspended", "This account has been suspended. Contact support@delivrie.io if you think this is a mistake.");
}

/** Behaviour that's off, found by the monitor (not by content): stopped for review exactly like scam content. */
export async function stopForBehaviour(teamId: string, why: string, details: string) {
  if (await teamHasStaff(teamId)) return; // trusted or staff workspace: never stopped
  const { data: t } = await db.from("teams").select("id,name,created_at,sending_paused_at").eq("id", teamId).maybeSingle();
  if (!t) return;
  const { data: mem } = await db.from("team_members").select("user_id").eq("team_id", t.id);
  for (const m of mem || []) if (await isStaff(m.user_id)) return; // our own workspaces: never auto-stopped
  await stopForReview({ userId: null, teamId: t.id, via: "monitor" }, t, { verdict: "block", score: 10, reasons: [why, details].filter(Boolean) }, "", `monitor: ${why}`).catch(() => {});
}

/** Staff or trusted workspace: never screened, held, stopped or banned automatically. */
export const teamExempt = teamHasStaff;
