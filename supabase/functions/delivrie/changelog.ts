// The changelog email. Once a day (from 6pm in Lagos), any changelog entries that haven't been emailed yet go out
// as one broadcast from "Matthew from Delivrie" to every Delivrie user. Days without a new entry send nothing.
//
// - The changelog is tools/site_content.py CHANGELOG (copied into changelog-data.ts by tools/build_site.py), so
//   adding an entry there and pushing is what schedules the email. Entries are remembered by id (date + title)
//   in changelog_emails; renaming an entry from the last 7 days after it went out would send it again.
// - It's an ordinary broadcast on the team that owns the system sender's domain, to a segment kept in step with
//   the user list, so the unsubscribe link, one-click unsubscribe, suppressions and open/click stats all work as
//   they do for customers. Someone who unsubscribes stays unsubscribed: the sync never resubscribes a contact.
// - To pause it, set system_settings changelog_emails = off.
import { type Any, db, domainOf, SYSTEM_FROM } from "./util.ts";
import { senderFor, SUPPORT_ADDRESS } from "../_shared/brand-email.ts";
import { changelog as changelogEmail } from "../_shared/emails.ts";
import { CHANGELOG } from "./changelog-data.ts";

const ANNOUNCE_FROM = "2026-11-29"; // entries before this were public before these emails started
const SEND_HOUR_UTC = 17; // 6pm in Lagos
const SEGMENT = "Delivrie users (changelog email)";
const DAY = 86400e3;

async function systemTeam(): Promise<string | null> {
  if (!SYSTEM_FROM) return null;
  const { data } = await db.from("domains").select("team_id").eq("name", domainOf(SYSTEM_FROM)).eq("status", "verified").limit(1);
  return data?.[0]?.team_id || null;
}

/** Every confirmed, not banned user, with a first name where we have one. */
async function users(now: Date) {
  const out: { email: string; first_name: string | null }[] = [];
  const names = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("profiles").select("id,full_name").order("id").range(from, from + 999);
    for (const r of data || []) if (r.full_name) names.set(r.id, String(r.full_name).trim().split(/\s+/)[0]);
    if (!data || data.length < 1000) break;
  }
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const list = data?.users || [];
    for (const u of list) {
      if (!u.email || !u.email_confirmed_at) continue;
      if (u.banned_until && new Date(u.banned_until) > now) continue;
      out.push({ email: u.email.toLowerCase(), first_name: names.get(u.id) || null });
    }
    if (list.length < 1000) break;
  }
  return out;
}

/** Makes the segment hold exactly the current users. Returns its id. */
async function syncSegment(teamId: string, people: { email: string; first_name: string | null }[]) {
  let { data: seg } = await db.from("segments").select("id").eq("team_id", teamId).eq("name", SEGMENT).maybeSingle();
  if (!seg) ({ data: seg } = await db.from("segments").insert({ team_id: teamId, name: SEGMENT }).select("id").single());
  if (!seg) throw new Error("Couldn't create the changelog segment");
  // New contacts only: an existing contact (and whether it unsubscribed) is left as it is.
  for (let i = 0; i < people.length; i += 500) {
    await db.from("contacts").upsert(people.slice(i, i + 500).map((x) => ({ team_id: teamId, ...x })), { onConflict: "team_id,email", ignoreDuplicates: true });
  }
  const ids = new Set<string>();
  for (let i = 0; i < people.length; i += 200) {
    const { data } = await db.from("contacts").select("id").eq("team_id", teamId).in("email", people.slice(i, i + 200).map((x) => x.email));
    for (const r of data || []) ids.add(r.id);
  }
  const rows = [...ids].map((contact_id) => ({ segment_id: seg!.id, contact_id, team_id: teamId }));
  for (let i = 0; i < rows.length; i += 500) await db.from("segment_contacts").upsert(rows.slice(i, i + 500), { onConflict: "segment_id,contact_id", ignoreDuplicates: true });
  // People who deleted their account (or were banned) leave the segment.
  const gone: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("segment_contacts").select("contact_id").eq("segment_id", seg.id).order("contact_id").range(from, from + 999);
    for (const r of data || []) if (!ids.has(r.contact_id)) gone.push(r.contact_id);
    if (!data || data.length < 1000) break;
  }
  for (let i = 0; i < gone.length; i += 200) await db.from("segment_contacts").delete().eq("segment_id", seg.id).in("contact_id", gone.slice(i, i + 200));
  return seg.id as string;
}

/** Called by the cron every minute. Creates the day's changelog broadcast (the cron sends it) or does nothing. */
export async function runChangelog(now = new Date()): Promise<Any | null> {
  if (now.getUTCHours() < SEND_HOUR_UTC) return null;
  const today = now.toISOString().slice(0, 10), weekAgo = new Date(now.getTime() - 7 * DAY).toISOString().slice(0, 10);
  const due = CHANGELOG.filter((e) => e.iso >= ANNOUNCE_FROM && e.iso >= weekAgo && e.iso <= today);
  if (!due.length) return null;
  const { data: done } = await db.from("changelog_emails").select("entry_id").in("entry_id", due.map((e) => e.id));
  const fresh = due.filter((e) => !(done || []).some((d: Any) => d.entry_id === e.id));
  if (!fresh.length) return null;
  const { data: off } = await db.from("system_settings").select("value").eq("key", "changelog_emails").maybeSingle();
  if (String(off?.value || "").toLowerCase() === "off") return null;
  const teamId = await systemTeam();
  if (!teamId) return null;

  // Claim the entries first, so two cron runs at once can't both send them.
  const { data: claimed } = await db.from("changelog_emails").upsert(fresh.map((e) => ({ entry_id: e.id })), { onConflict: "entry_id", ignoreDuplicates: true }).select("entry_id");
  const entries = fresh.filter((e) => (claimed || []).some((c: Any) => c.entry_id === e.id));
  if (!entries.length) return null;
  try {
    const segmentId = await syncSegment(teamId, await users(now));
    const label = entries[0].date;
    const r = changelogEmail({ name: "{{first_name}}", date: label, entries, link: "https://delivrie.io/changelog", unsubscribe: "{{{unsubscribe_url}}}" });
    const { data: b, error } = await db.from("broadcasts").insert({
      team_id: teamId, name: `Changelog · ${label}`, status: "scheduled", scheduled_at: now.toISOString(),
      from: senderFor("updates", SYSTEM_FROM), reply_to: SUPPORT_ADDRESS, segment_id: segmentId,
      subject: r.subject, preview_text: entries.map((e) => e.title).join(" · "), html: r.html, text: r.text,
    }).select("*").single();
    if (error || !b) throw new Error(error?.message || "Couldn't create the changelog broadcast");
    await db.from("changelog_emails").update({ broadcast_id: b.id }).in("entry_id", entries.map((e) => e.id));
    return b;
  } catch (e) {
    // Let the next run try again.
    await db.from("changelog_emails").delete().in("entry_id", entries.map((x) => x.id)).is("broadcast_id", null);
    console.error("changelog email", e);
    return null;
  }
}
