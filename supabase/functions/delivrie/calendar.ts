// Meeting invites in the Inbox: an iCalendar invite (text/calendar part or .ics file) on received mail becomes a
// calendar event for the inbox address it was sent to. Agents and people can list events and accept, decline or
// tentatively accept; the reply goes to the organizer as a standard iTIP REPLY, so calendars update on their side.
import { type Any, db, HttpError } from "./util.ts";

// ------------------------------------------------------------------ parsing
type Prop = { name: string; params: Record<string, string>; value: string };
function unfold(ics: string) { return ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).filter(Boolean); }
function prop(line: string): Prop | null {
  const i = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (i < 0) return null;
  const [name, ...ps] = line.slice(0, i).split(";");
  const params: Record<string, string> = {};
  for (const p of ps) { const j = p.indexOf("="); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ""); }
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}
const unescapeText = (v: string) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
const mailto = (v: string) => v.replace(/^mailto:/i, "").trim().toLowerCase();

/** A local date-time in an IANA zone → UTC (no library: correct the guess by the zone's offset at that moment). */
function zoned(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  try {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const parts = Object.fromEntries(f.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
    const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return new Date(guess - (asLocal - guess));
  } catch { return new Date(guess); } // unknown zone (e.g. a Windows name): treat as UTC
}
function when(p: Prop | undefined): { at: Date | null; allDay: boolean; tz: string | null } {
  if (!p) return { at: null, allDay: false, tz: null };
  const m = p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return { at: null, allDay: false, tz: null };
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h) return { at: new Date(Date.UTC(+y, +mo - 1, +d)), allDay: true, tz: null };
  if (z) return { at: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)), allDay: false, tz: "UTC" };
  const tz = p.params.TZID || null;
  return { at: tz ? zoned(+y, +mo, +d, +h, +mi, +s, tz) : new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)), allDay: false, tz };
}

export function parseInvite(ics: string) {
  const lines = unfold(ics);
  const method = (lines.map(prop).find((p) => p?.name === "METHOD")?.value || "PUBLISH").toUpperCase();
  const start = lines.findIndex((l) => /^BEGIN:VEVENT$/i.test(l)), end = lines.findIndex((l, i) => i > start && /^END:VEVENT$/i.test(l));
  if (start < 0 || end < 0) return null;
  const props = lines.slice(start + 1, end).map(prop).filter(Boolean) as Prop[];
  const get = (n: string) => props.find((p) => p.name === n);
  const uid = get("UID")?.value;
  if (!uid) return null;
  const s = when(get("DTSTART")), e = when(get("DTEND"));
  return {
    method, uid, sequence: Number(get("SEQUENCE")?.value || 0) || 0,
    summary: unescapeText(get("SUMMARY")?.value || "").slice(0, 500) || null,
    description: unescapeText(get("DESCRIPTION")?.value || "").slice(0, 4000) || null,
    location: unescapeText(get("LOCATION")?.value || "").slice(0, 500) || null,
    starts_at: s.at?.toISOString() || null, ends_at: e.at?.toISOString() || null, all_day: s.allDay, timezone: s.tz,
    organizer: get("ORGANIZER") ? mailto(get("ORGANIZER")!.value) : null,
    organizer_name: get("ORGANIZER")?.params.CN || null,
    attendees: props.filter((p) => p.name === "ATTENDEE").map((p) => ({ email: mailto(p.value), name: p.params.CN || null, status: (p.params.PARTSTAT || "NEEDS-ACTION").toLowerCase().replace("-", "_"), role: (p.params.ROLE || "REQ-PARTICIPANT").toLowerCase() })).slice(0, 200),
    cancelled: method === "CANCEL" || /^CANCELLED$/i.test(get("STATUS")?.value || ""),
  };
}

// ------------------------------------------------------------------ storing
export const eventOut = (r: Any) => ({
  object: "calendar_event", id: r.id, inbox_id: r.inbox_id, thread_id: r.thread_id, email_id: r.email_id, address: r.address, uid: r.uid,
  summary: r.summary, description: r.description, location: r.location, starts_at: r.starts_at, ends_at: r.ends_at, all_day: r.all_day, timezone: r.timezone,
  organizer: r.organizer, attendees: r.attendees || [], status: r.status, responded_at: r.responded_at, created_at: r.created_at, updated_at: r.updated_at,
});

/** Saves the invite on a received email for each of the team's inbox addresses it was sent to. Returns the events. */
export async function saveInvite(teamId: string, e: Any, ics: string) {
  const inv = parseInvite(ics);
  if (!inv || !["REQUEST", "PUBLISH", "CANCEL", "ADD"].includes(inv.method)) return [];
  const rcpts = [...(e.to || []), ...(e.cc || [])].map((x: string) => (String(x).match(/<([^>]+)>/)?.[1] || String(x)).trim().toLowerCase());
  const { data: t } = e.thread_id ? await db.from("inbox_threads").select("inbox_id,mailbox").eq("id", e.thread_id).maybeSingle() : { data: null };
  const addresses = [...new Set([t?.mailbox, ...rcpts].filter(Boolean))].slice(0, 5) as string[];
  const out: Any[] = [];
  for (const address of addresses) {
    const { data: old } = await db.from("calendar_events").select("id,sequence,status").eq("team_id", teamId).eq("address", address).eq("uid", inv.uid).maybeSingle();
    if (old && inv.sequence < old.sequence) continue; // an older copy arrived late
    const me = inv.attendees.find((a) => a.email === address);
    if (!old && !me && address !== t?.mailbox) continue;
    const row: Any = {
      team_id: teamId, inbox_id: t?.inbox_id || null, thread_id: e.thread_id || null, email_id: e.id, address, uid: inv.uid, sequence: inv.sequence, method: inv.method,
      summary: inv.summary, description: inv.description, location: inv.location, starts_at: inv.starts_at, ends_at: inv.ends_at, all_day: inv.all_day, timezone: inv.timezone,
      organizer: inv.organizer, attendees: inv.attendees, raw: ics.slice(0, 200_000), updated_at: new Date().toISOString(),
      // A new or rescheduled invite needs an answer again; a cancellation cancels it.
      status: inv.cancelled ? "cancelled" : old && inv.sequence === old.sequence ? old.status : "needs_action",
    };
    const { data } = await db.from("calendar_events").upsert(row, { onConflict: "team_id,address,uid" }).select("*").single();
    if (data) out.push(data);
  }
  return out;
}

// ------------------------------------------------------------------ replying
const RESPONSES: Record<string, { partstat: string; word: string }> = {
  accepted: { partstat: "ACCEPTED", word: "Accepted" }, declined: { partstat: "DECLINED", word: "Declined" }, tentative: { partstat: "TENTATIVE", word: "Tentative" },
};
const icsDate = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const fold = (line: string) => line.length <= 74 ? line : line.match(/.{1,74}/g)!.join("\r\n ");
const escText = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** The iTIP REPLY for one attendee, built from the stored invite (keeps the organizer's UID and SEQUENCE). */
export function replyIcs(ev: Any, response: string, comment?: string) {
  const r = RESPONSES[response];
  const lines = [
    "BEGIN:VCALENDAR", "PRODID:-//Delivrie//Inbox//EN", "VERSION:2.0", "METHOD:REPLY", "BEGIN:VEVENT",
    `UID:${ev.uid}`, `SEQUENCE:${ev.sequence || 0}`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
    ...(ev.starts_at ? [ev.all_day ? `DTSTART;VALUE=DATE:${ev.starts_at.slice(0, 10).replace(/-/g, "")}` : `DTSTART:${icsDate(ev.starts_at)}`] : []),
    ...(ev.ends_at ? [ev.all_day ? `DTEND;VALUE=DATE:${ev.ends_at.slice(0, 10).replace(/-/g, "")}` : `DTEND:${icsDate(ev.ends_at)}`] : []),
    ...(ev.summary ? [`SUMMARY:${escText(ev.summary)}`] : []),
    `ORGANIZER:mailto:${ev.organizer}`,
    `ATTENDEE;PARTSTAT=${r.partstat}:mailto:${ev.address}`,
    ...(comment ? [`COMMENT:${escText(comment)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export async function respondToInvite(c: Any, ev: Any, b: Any, sendEmails: (c: Any, bodies: Any[], idem: string | null) => Promise<{ id: string }[]>) {
  const response = String(b?.response || "").toLowerCase();
  if (!RESPONSES[response]) throw new HttpError(422, "validation_error", "response must be accepted, declined or tentative");
  if (ev.status === "cancelled") throw new HttpError(409, "event_cancelled", "The organizer cancelled this event");
  if (!ev.organizer) throw new HttpError(422, "validation_error", "This invite has no organizer to reply to");
  const comment = b?.comment ? String(b.comment).slice(0, 1000) : undefined;
  const r = RESPONSES[response];
  const ics = replyIcs(ev, response, comment);
  const text = `${r.word}: ${ev.summary || "Invitation"}${comment ? `\n\n${comment}` : ""}`;
  const [out] = await sendEmails(c, [{
    from: ev.address, to: [ev.organizer], subject: `${r.word}: ${ev.summary || "Invitation"}`, text,
    attachments: [{ filename: "invite.ics", content: btoa(unescape(encodeURIComponent(ics))), content_type: "text/calendar; method=REPLY; charset=UTF-8" }],
  }], null);
  const { data } = await db.from("calendar_events").update({ status: response, response_email_id: out.id, responded_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", ev.id).select("*").single();
  return data;
}
