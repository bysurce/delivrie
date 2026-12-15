// Content screening at the last step before Amazon SES (called from deliver() in send.ts for every email that isn't
// one of Delivrie's own system notices). See outbound_scan.ts for the scorer itself.
//
// Policy:
//   Anything that reads as spam or a scam (score >= 5) is held (held_reason "spam") and never reaches SES, for every
//   account alike. The first hold stops the account for review (abuse_guard.ts stopForReview, via the hook): banned,
//   addresses blocked, owners emailed that it's under review. A Delivrie admin then releases or discards the held
//   emails in Admin -> Spam review.
// Released emails carry screening.released = true and aren't screened again.

import { type OutboundScan, scanOutbound } from "./outbound_scan.ts";
import { type Any, db, domainOf, setting } from "./util.ts";
import { activeRules, countHits } from "./abuse_rules.ts";
import { teamHasStaff } from "./abuse_guard.ts";


type PauseHook = (team: { id: string; name: string }, reason: string, scan: OutboundScan, sample: { subject: string; from: string }) => Promise<void>;
let onPause: PauseHook | null = null;
/** index.ts registers how to notify the team and Delivrie's admins (those helpers live there). */
export function setSpamPauseHook(fn: PauseHook) { onPause = fn; }

// A broadcast is the same content for every recipient (only names change), so it's scored once per instance.
const broadcastCache = new Map<string, OutboundScan>();
const domainCache = new Map<string, { at: number; names: string[] }>();
async function teamDomains(teamId: string) {
  const hit = domainCache.get(teamId);
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.names;
  const { data } = await db.from("domains").select("name").eq("team_id", teamId).eq("status", "verified");
  const names = (data || []).map((d: Any) => String(d.name).toLowerCase());
  domainCache.set(teamId, { at: Date.now(), names });
  return names;
}
export function displayName(from: string): string { const m = String(from || "").match(/^\s*"?([^"<]*?)"?\s*</); return m ? m[1].trim() : ""; }

/** Returns true when the email was held and must not be sent. */
export async function spamCheck(e: Any, team: { name?: string; created_at?: string } | null, content: { subject: string; html: string | null; text: string | null }): Promise<boolean> {
  if (e.screening?.released) return false;
  if (await teamHasStaff(e.team_id)) return false; // Delivrie's own workspaces are never held
  let scan = e.broadcast_id ? broadcastCache.get(e.broadcast_id) : undefined;
  if (!scan) {
    scan = scanOutbound({ subject: content.subject, html: content.html, text: content.text, fromName: displayName(e.from), fromDomain: domainOf(e.from), ownDomains: await teamDomains(e.team_id), rules: await activeRules() });
    await countHits(scan.rules);
    if (e.broadcast_id) { if (broadcastCache.size > 500) broadcastCache.clear(); broadcastCache.set(e.broadcast_id, scan); }
  }
  if (scan.verdict === "clean") return false;
  void team;
  const screening = { kind: "outbound", verdict: scan.verdict, score: scan.score, reasons: scan.reasons, at: new Date().toISOString() };
  // system_settings.spam_guard = "observe" records verdicts without holding anything (for tuning); default enforces.
  let mode = "enforce";
  try { mode = (await setting("spam_guard")) || "enforce"; } catch { /* default */ }
  if (mode === "observe") {
    await db.from("emails").update({ screening }).eq("id", e.id);
    return false;
  }
  const { data: held } = await db.from("emails").update({ status: "held", held_reason: "spam", screening }).eq("id", e.id).eq("status", "queued").select("id");
  if (!held?.length) return true;

  const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", e.team_id).eq("held_reason", "spam").gte("created_at", new Date(Date.now() - 864e5).toISOString());
  if ((count || 0) >= 1) {
    const reason = "Sending is paused for a review: recent emails from this account look like spam or phishing, so they were held before sending. If they're legitimate, write to support@delivrie.io and we'll clear your account.";
    const { data: p } = await db.from("teams").update({ sending_paused_at: new Date().toISOString(), sending_paused_reason: reason }).eq("id", e.team_id).is("sending_paused_at", null).select("id,name").maybeSingle();
    if (p && onPause) await onPause(p, reason, scan, { subject: content.subject, from: e.from }).catch((err) => console.error("spam pause notice failed", err));
  }
  return true;
}

/** Admin: release spam-held emails back to the queue (they skip screening next time) or discard them. */
export async function releaseSpam(ids: string[], action: "release" | "discard") {
  const { data: rows } = await db.from("emails").select("id,screening,scheduled_at").in("id", ids).eq("status", "held").eq("held_reason", "spam");
  let n = 0;
  for (const r of rows || []) {
    const upd = action === "release"
      ? { status: r.scheduled_at && new Date(r.scheduled_at).getTime() > Date.now() ? "scheduled" : "queued", held_reason: null, screening: { ...(r.screening || {}), released: true } }
      : { status: "canceled", held_reason: null };
    const { data } = await db.from("emails").update(upd).eq("id", r.id).eq("status", "held").select("id");
    n += data?.length || 0;
  }
  return n;
}
