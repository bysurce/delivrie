// What the IMAP server (imap/server.mjs, on Fly next to the SMTP relay) calls, with the user's own API key. Mailboxes
// map onto an inbox: INBOX, Archive, Spam and Trash are its conversations by folder; Sent is what it sent.
// Each message's UID is emails.imap_uid (global, only ever increases), and its flags are emails.imap_flags.
import { type Any, bad, db, emailOnly, HttpError, notFound } from "./util.ts";
import { buildMime } from "./mime.ts";
import { loadAttachments } from "./attachments.ts";

// deno-lint-ignore no-explicit-any
type Route = (method: string, path: string, h: (req: Request, c: Any, p: Record<string, string>, url: URL, body: Any) => Promise<any>) => void;

export const IMAP_FOLDERS: Record<string, string | null> = { INBOX: "open", Archive: "archived", Spam: "spam", Trash: "trash", Sent: null };
const MAX_LIST = 20000;
const EXPUNGED = "$Expunged";
const FLAG_RE = /^(\\(Seen|Answered|Flagged|Deleted|Draft)|\$?[A-Za-z0-9_.-]{1,64})$/;

async function inboxFor(c: Any, ref: string) {
  const r = String(ref || "").trim().toLowerCase();
  if (!r) throw bad("inbox is required (the inbox's address)");
  const { data } = await db.from("inboxes").select("*").eq("team_id", c.teamId).eq("address", r).maybeSingle();
  if (!data || (c.inboxScope && !c.inboxScope.includes(data.id))) throw notFound("Inbox");
  return data;
}
async function chunked<T>(ids: string[], size: number, fn: (part: string[]) => Promise<T[]>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) out.push(...await fn(ids.slice(i, i + size)));
  return out;
}
/** The emails in one folder of an inbox, oldest first: [{ uid, id, flags, date }]. */
async function folderMessages(c: Any, inbox: Any, folder: string) {
  if (!(folder in IMAP_FOLDERS)) throw notFound("Folder");
  let rows: Any[];
  if (folder === "Sent") {
    const { data } = await db.from("emails").select("id,imap_uid,imap_flags,created_at").eq("team_id", c.teamId).eq("direction", "outbound")
      .ilike("from", `%${inbox.address}%`).order("imap_uid").limit(MAX_LIST);
    rows = (data || []).filter((e: Any) => true);
  } else {
    const { data: threads } = await db.from("inbox_threads").select("id").eq("team_id", c.teamId).eq("inbox_id", inbox.id).eq("status", IMAP_FOLDERS[folder]!).limit(MAX_LIST);
    const ids = (threads || []).map((t: Any) => t.id);
    rows = await chunked(ids, 300, async (part) => {
      const { data } = await db.from("emails").select("id,imap_uid,imap_flags,created_at").eq("team_id", c.teamId).eq("direction", "inbound").in("thread_id", part).limit(MAX_LIST);
      return data || [];
    });
    rows.sort((a, b) => a.imap_uid - b.imap_uid);
  }
  return rows.filter((e) => !(e.imap_flags || []).includes(EXPUNGED)).map((e) => ({ uid: e.imap_uid, id: e.id, flags: (e.imap_flags || []).filter((f: string) => f !== EXPUNGED), date: e.created_at }));
}
/** An email this key may read through IMAP: in one of the inbox's threads, or sent from its address. */
async function emailFor(c: Any, inbox: Any, id: string) {
  const { data: e } = await db.from("emails").select("*").eq("team_id", c.teamId).eq("id", id).maybeSingle();
  if (!e) return null;
  if (e.direction === "inbound") {
    if (!e.thread_id) return null;
    const { data: t } = await db.from("inbox_threads").select("inbox_id").eq("id", e.thread_id).maybeSingle();
    if (t?.inbox_id !== inbox.id) return null;
  } else if (emailOnly(String(e.from || "")).toLowerCase() !== inbox.address) return null;
  return e;
}
/** The full message as RFC 822 bytes, rebuilt from what Delivrie stored. The same email always gives the same bytes. */
async function rawOf(e: Any) {
  const h: Record<string, string> = {};
  const src = e.headers || {};
  const get = (k: string) => src[k] ?? src[k.toLowerCase()] ?? Object.entries(src).find(([x]) => x.toLowerCase() === k.toLowerCase())?.[1];
  for (const k of ["Message-ID", "In-Reply-To", "References"]) { const v = get(k); if (v) h[k] = String(v).replace(/[\r\n]+/g, " "); }
  if (!h["Message-ID"]) h["Message-ID"] = e.ses_message_id ? `<${e.ses_message_id}@email.amazonses.com>` : `<${e.id}@delivrie.io>`;
  const atts = (e.attachments || []).some((a: Any) => a.path) ? await loadAttachments(e, 25 * 1024 * 1024) : [];
  return buildMime({
    from: e.from || "", to: Array.isArray(e.to) ? e.to : [e.to].filter(Boolean), cc: e.cc || [], replyTo: e.reply_to || [],
    subject: e.subject || "", html: e.html, text: e.text, headers: h, attachments: atts, date: e.sent_at || e.created_at, stableId: e.id,
  });
}

export function registerImap(route: Route, d: { needFull: (c: Any) => void }) {
  // Which folders there are and how many messages each has.
  route("GET", "/imap/folders", async (_r, c, _p, url) => {
    d.needFull(c);
    const inbox = await inboxFor(c, url.searchParams.get("inbox") || "");
    const out = [];
    for (const name of Object.keys(IMAP_FOLDERS)) {
      const m = await folderMessages(c, inbox, name);
      out.push({ name, messages: m.length, unseen: m.filter((x) => !x.flags.includes("\\Seen")).length, uidnext: (m[m.length - 1]?.uid || 0) + 1 });
    }
    return { object: "list", inbox_id: inbox.id, address: inbox.address, uidvalidity: 1, data: out };
  });
  route("GET", "/imap/messages", async (_r, c, _p, url) => {
    d.needFull(c);
    const inbox = await inboxFor(c, url.searchParams.get("inbox") || "");
    const folder = url.searchParams.get("folder") || "INBOX";
    return { object: "list", inbox_id: inbox.id, folder, uidvalidity: 1, data: await folderMessages(c, inbox, folder) };
  });
  // Full messages by id (up to 25 at a time), as RFC 822 text.
  route("GET", "/imap/raw", async (_r, c, _p, url) => {
    d.needFull(c);
    const inbox = await inboxFor(c, url.searchParams.get("inbox") || "");
    const ids = (url.searchParams.get("ids") || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 25);
    const out = [];
    for (const id of ids) {
      const e = await emailFor(c, inbox, id);
      if (e) out.push({ id: e.id, uid: e.imap_uid, raw: await rawOf(e) });
    }
    return { object: "list", data: out };
  });
  // Change flags: { ids, add, remove } or { ids, set }. \Seen also marks the conversation read in the dashboard.
  route("POST", "/imap/flags", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    const inbox = await inboxFor(c, b?.inbox);
    const ids: string[] = (Array.isArray(b?.ids) ? b.ids : []).map(String).slice(0, 500);
    const list = (v: Any) => (Array.isArray(v) ? v : []).map(String).filter((f: string) => FLAG_RE.test(f) && f !== EXPUNGED);
    const add = list(b?.add), remove = list(b?.remove), set = Array.isArray(b?.set) ? list(b.set) : null;
    const out = [];
    for (const id of ids) {
      const e = await emailFor(c, inbox, id);
      if (!e) continue;
      const keep = (e.imap_flags || []).filter((f: string) => f === EXPUNGED);
      let flags: string[] = set ? [...set] : [...new Set([...(e.imap_flags || []).filter((f: string) => f !== EXPUNGED && !remove.includes(f)), ...add])];
      flags = [...new Set(flags)];
      await db.from("emails").update({ imap_flags: [...flags, ...keep] }).eq("id", e.id);
      if (e.thread_id && e.direction === "inbound") {
        const seen = flags.includes("\\Seen"), was = (e.imap_flags || []).includes("\\Seen");
        if (seen !== was) await db.from("inbox_threads").update({ unread: !seen }).eq("id", e.thread_id);
      }
      out.push({ id: e.id, uid: e.imap_uid, flags });
    }
    return { object: "list", data: out };
  });
  // EXPUNGE: messages marked \Deleted leave the folder. From INBOX, Archive or Spam their conversation moves to Trash;
  // from Trash or Sent they're hidden from IMAP (Delivrie keeps the email itself for its normal retention).
  route("POST", "/imap/expunge", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    const inbox = await inboxFor(c, b?.inbox);
    const folder = String(b?.folder || "INBOX");
    if (!(folder in IMAP_FOLDERS)) throw notFound("Folder");
    const ids: string[] = (Array.isArray(b?.ids) ? b.ids : []).map(String).slice(0, 500);
    const done: string[] = [];
    for (const id of ids) {
      const e = await emailFor(c, inbox, id);
      if (!e || !(e.imap_flags || []).includes("\\Deleted")) continue;
      if (e.thread_id && folder !== "Trash" && folder !== "Sent") await db.from("inbox_threads").update({ status: "trash" }).eq("id", e.thread_id);
      else await db.from("emails").update({ imap_flags: [...new Set([...(e.imap_flags || []), EXPUNGED])] }).eq("id", e.id);
      done.push(e.id);
    }
    return { object: "list", data: done };
  });
  // MOVE/COPY between folders: the message's conversation moves (Sent can't be a source or target).
  route("POST", "/imap/move", async (_r, c, _p, _u, b) => {
    d.needFull(c);
    const inbox = await inboxFor(c, b?.inbox);
    const to = String(b?.to || "");
    if (!(to in IMAP_FOLDERS) || to === "Sent") throw new HttpError(422, "validation_error", "Messages can move to INBOX, Archive, Spam or Trash");
    const ids: string[] = (Array.isArray(b?.ids) ? b.ids : []).map(String).slice(0, 500);
    const moved: string[] = [];
    for (const id of ids) {
      const e = await emailFor(c, inbox, id);
      if (!e?.thread_id || e.direction !== "inbound") continue;
      await db.from("inbox_threads").update({ status: IMAP_FOLDERS[to] }).eq("id", e.thread_id);
      moved.push(e.id);
    }
    return { object: "list", data: moved };
  });
}
