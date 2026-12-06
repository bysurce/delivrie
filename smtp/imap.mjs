// Delivrie IMAP server: read an inbox from any mail app or IMAP library.
// Username: the inbox's address (e.g. research-bot@agents.delivrie.io). Password: a Delivrie API key that can use
// that inbox (a key limited to the inbox or its pod, or a full access key).
// Folders: INBOX, Archive, Spam, Trash (the inbox's conversations by folder) and Sent. Flags are kept per message;
// \Seen marks the conversation read in the dashboard. Moving a message moves its conversation.
// TLS is terminated by Fly (port 993); this process speaks plain IMAP behind it, like the SMTP relay.
import net from "node:net";
import crypto from "node:crypto";

const PORT = +(process.env.IMAP_PORT || 2993);
const API = (process.env.DELIVRIE_API || "https://delivrie.io/api").replace(/\/$/, "");
const PROXY = process.env.PROXY_PROTOCOL !== "0";
const IDLE_POLL_MS = +(process.env.IMAP_IDLE_POLL_MS || 15_000);
const AUTOLOGOUT_MS = 30 * 60 * 1000;
const MAX_LINE = 64 * 1024;
const MAX_LITERAL = 40 * 1024 * 1024;
const FOLDERS = [["INBOX", ""], ["Archive", "\\Archive"], ["Spam", "\\Junk"], ["Trash", "\\Trash"], ["Sent", "\\Sent"]];
const SYSTEM_FLAGS = ["\\Seen", "\\Answered", "\\Flagged", "\\Deleted", "\\Draft"];
const log = (o) => console.log(JSON.stringify({ t: new Date().toISOString(), svc: "imap", ...o }));

// ---- brute-force protection (per machine)
const fails = new Map();
function blocked(ip) { const f = fails.get(ip); return f && f.n >= 8 && f.until > Date.now(); }
function failed(ip) { const f = fails.get(ip) || { n: 0, until: 0 }; if (f.until < Date.now()) f.n = 0; f.n++; f.until = Date.now() + 15 * 60 * 1000; fails.set(ip, f); }
setInterval(() => { const now = Date.now(); for (const [k, v] of fails) if (v.until < now) fails.delete(k); }, 60_000).unref();

// ---- the Delivrie API
class ApiError extends Error { constructor(status, name, message) { super(message); this.status = status; this.name = name; } }
// With MAIL_RELAY_SECRET set (see server.mjs), sign-ins pass the client's address so the API's shared failed-login
// count applies per client.
const RELAY_SECRET = process.env.MAIL_RELAY_SECRET || "";
async function api(key, method, path, body, clientIp) {
  const relay = RELAY_SECRET && clientIp ? { "x-dlv-relay": RELAY_SECRET, "x-dlv-relay-ip": String(clientIp) } : {};
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "Delivrie-IMAP/1.0", ...relay }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.name || "error", j.message || `HTTP ${r.status}`);
  return j;
}

// ---- IMAP syntax helpers
const q = (s) => s == null ? "NIL" : /[\r\n\x00\x80-\uffff]/.test(s) ? lit(s) : `"${String(s).replace(/(["\\])/g, "\\$1")}"`;
const lit = (s) => { const b = Buffer.from(String(s), "binary"); return `{${b.length}}\r\n${b.toString("binary")}`; };
const nstr = (s) => s == null || s === "" ? "NIL" : q(s);
const imapDate = (d) => {
  const t = new Date(d), m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][t.getUTCMonth()];
  const p = (n) => String(n).padStart(2, "0");
  return `"${p(t.getUTCDate())}-${m}-${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())} +0000"`;
};
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const parseSearchDate = (s) => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(s)); return m ? Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1]) : NaN; };

/** Tokenizes one command (already joined with its literals) into atoms, strings, lists and literals. */
function tokenize(s) {
  let i = 0;
  const parse = () => {
    const out = [];
    while (i < s.length) {
      const ch = s[i];
      if (ch === " ") { i++; continue; }
      if (ch === "(") { i++; out.push(parse()); continue; }
      if (ch === ")") { i++; return out; }
      if (ch === '"') {
        let v = ""; i++;
        while (i < s.length && s[i] !== '"') { if (s[i] === "\\") i++; v += s[i++]; }
        i++; out.push({ str: v }); continue;
      }
      if (ch === "\u0000" && s[i + 1] === "L") { // literal placeholder \0L<index>\0
        const end = s.indexOf("\u0000", i + 2); out.push({ lit: +s.slice(i + 2, end) }); i = end + 1; continue;
      }
      // an atom; a BODY[...]<...> section stays one token
      let v = "";
      while (i < s.length && s[i] !== " " && s[i] !== "(" && s[i] !== ")") {
        if (s[i] === "[") { const e = s.indexOf("]", i); v += s.slice(i, e + 1); i = e + 1; continue; }
        v += s[i++];
      }
      out.push(v);
    }
    return out;
  };
  return parse();
}
const val = (t, lits) => t == null ? "" : typeof t === "string" ? t : t.str !== undefined ? t.str : t.lit !== undefined ? lits[t.lit].toString("binary") : "";

/** "1:3,5,7:*" over numbers 1..max (sequence numbers or UIDs). */
function inSet(set, n, max) {
  for (const part of String(set).split(",")) {
    const [a, b] = part.split(":");
    const x = a === "*" ? max : +a, y = b === undefined ? x : b === "*" ? max : +b;
    if (n >= Math.min(x, y) && n <= Math.max(x, y)) return true;
  }
  return false;
}

// ---- MIME: structure for BODYSTRUCTURE and BODY[n] sections
function splitHead(raw) {
  const i = raw.indexOf("\r\n\r\n");
  return i === -1 ? { head: raw, body: "" } : { head: raw.slice(0, i + 2), body: raw.slice(i + 4) };
}
function headers(head) {
  const out = [];
  for (const line of head.replace(/\r\n[ \t]/g, " ").split("\r\n")) { const k = line.indexOf(":"); if (k > 0) out.push([line.slice(0, k).trim(), line.slice(k + 1).trim()]); }
  return out;
}
const hget = (hs, name) => hs.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
function ctype(v) {
  const [t, ...ps] = String(v || "text/plain").split(";");
  const [type, sub] = t.trim().toLowerCase().split("/");
  const params = {};
  for (const p of ps) { const k = p.indexOf("="); if (k > 0) params[p.slice(0, k).trim().toLowerCase()] = p.slice(k + 1).trim().replace(/^"|"$/g, ""); }
  return { type: type || "text", sub: sub || "plain", params };
}
function parsePart(raw) {
  const { head, body } = splitHead(raw);
  const hs = headers(head);
  const ct = ctype(hget(hs, "Content-Type"));
  const part = { raw, head, body, hs, ct, parts: null };
  if (ct.type === "multipart" && ct.params.boundary) {
    const b = "--" + ct.params.boundary, pieces = [];
    let pos = body.indexOf(b);
    while (pos !== -1) {
      const start = body.indexOf("\r\n", pos) + 2;
      if (body.startsWith(b + "--", pos) || start < 2) break;
      const next = body.indexOf("\r\n" + b, start);
      pieces.push(body.slice(start, next === -1 ? body.length : next));
      pos = next === -1 ? -1 : next + 2;
    }
    part.parts = pieces.map(parsePart);
  }
  return part;
}
function bodystructure(p, ext = true) {
  if (p.parts) return `(${p.parts.map((x) => bodystructure(x, ext)).join("")} ${q(p.ct.sub.toUpperCase())}${ext ? ` (${q("BOUNDARY")} ${q(p.ct.params.boundary)}) NIL NIL` : ""})`;
  const params = Object.entries(p.ct.params);
  const plist = params.length ? `(${params.map(([k, v]) => `${q(k.toUpperCase())} ${q(v)}`).join(" ")})` : "NIL";
  const enc = (hget(p.hs, "Content-Transfer-Encoding") || "7BIT").toUpperCase();
  const size = Buffer.byteLength(p.body, "binary");
  const id = hget(p.hs, "Content-ID");
  let s = `(${q(p.ct.type.toUpperCase())} ${q(p.ct.sub.toUpperCase())} ${plist} ${nstr(id)} NIL ${q(enc)} ${size}`;
  if (p.ct.type === "text") s += ` ${p.body.split("\r\n").length}`;
  if (ext) {
    const disp = hget(p.hs, "Content-Disposition");
    if (disp) {
      const [kind, ...rest] = disp.split(";"); const dp = {};
      for (const x of rest) { const k = x.indexOf("="); if (k > 0) dp[x.slice(0, k).trim().toLowerCase()] = x.slice(k + 1).trim().replace(/^"|"$/g, ""); }
      const dl = Object.entries(dp);
      s += ` NIL (${q(kind.trim().toUpperCase())} ${dl.length ? `(${dl.map(([k, v]) => `${q(k.toUpperCase())} ${q(v)}`).join(" ")})` : "NIL"}) NIL`;
    } else s += " NIL NIL NIL";
  }
  return s + ")";
}
function addrList(v) {
  if (!v) return "NIL";
  const out = [];
  for (const a of splitAddrs(v)) {
    const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/.exec(a) || [null, null, a.trim()];
    const [mbox, host] = String(m[2]).split("@");
    out.push(`(${nstr(m[1] ? m[1].trim() : null)} NIL ${nstr(mbox)} ${nstr(host || null)})`);
  }
  return out.length ? `(${out.join("")})` : "NIL";
}
function splitAddrs(v) { const out = []; let cur = "", inQ = false, inA = false; for (const ch of v) { if (ch === '"') inQ = !inQ; if (ch === "<") inA = true; if (ch === ">") inA = false; if (ch === "," && !inQ && !inA) { if (cur.trim()) out.push(cur); cur = ""; } else cur += ch; } if (cur.trim()) out.push(cur); return out; }
function envelope(p) {
  const h = (n) => hget(p.hs, n);
  const from = h("From");
  return `(${nstr(h("Date"))} ${nstr(h("Subject"))} ${addrList(from)} ${addrList(h("Sender") || from)} ${addrList(h("Reply-To") || from)} ${addrList(h("To"))} ${addrList(h("Cc"))} ${addrList(h("Bcc"))} ${nstr(h("In-Reply-To"))} ${nstr(h("Message-ID"))})`;
}
/** BODY[section]: "", HEADER, TEXT, HEADER.FIELDS (..), HEADER.FIELDS.NOT (..), 1, 1.2, 1.MIME, 1.HEADER/TEXT. */
function section(root, spec) {
  const m = /^((?:\d+\.)*\d+)?\.?(HEADER\.FIELDS\.NOT|HEADER\.FIELDS|HEADER|TEXT|MIME)?\s*(?:\((.*)\))?$/i.exec(spec.trim());
  if (!m) return "";
  let p = root;
  if (m[1]) for (const n of m[1].split(".").map(Number)) { if (p.parts) p = p.parts[n - 1]; else if (n !== 1) p = null; if (!p) return ""; }
  const kind = (m[2] || "").toUpperCase();
  if (!kind) return m[1] ? p.body : p.raw;
  if (kind === "TEXT") return p.body;
  if (kind === "HEADER" || kind === "MIME") return p.head + "\r\n";
  const names = (m[3] || "").split(/\s+/).map((x) => x.replace(/"/g, "").toLowerCase()).filter(Boolean);
  const lines = p.head.replace(/\r\n$/, "").split(/\r\n(?![ \t])/);
  const keep = lines.filter((l) => { const n = l.slice(0, l.indexOf(":")).trim().toLowerCase(); return kind === "HEADER.FIELDS" ? names.includes(n) : !names.includes(n); });
  return (keep.length ? keep.join("\r\n") + "\r\n" : "") + "\r\n";
}

// ---- one connection
function session(sock, ip) {
  let buf = Buffer.alloc(0), busy = false, closed = false;
  let key = null, inbox = null, sel = null, idle = null, idleTimer = null, pending = null; // pending: { line, lits, need }
  const raws = new Map(); // email id -> raw (this session only)
  const write = (s) => { if (!closed) sock.write(s.endsWith("\r\n") ? s : s + "\r\n", "binary"); };
  const untagged = (s) => write("* " + s);
  let lastActive = Date.now();
  const autologout = setInterval(() => { if (Date.now() - lastActive > AUTOLOGOUT_MS) { untagged("BYE Autologout; idle for too long"); sock.end(); } }, 60_000);
  sock.on("close", () => { closed = true; clearInterval(autologout); if (idleTimer) clearInterval(idleTimer); });
  sock.on("error", () => {});

  async function rawFor(ids) {
    const need = ids.filter((id) => !raws.has(id));
    for (let i = 0; i < need.length; i += 25) {
      const r = await api(key, "GET", `/imap/raw?inbox=${encodeURIComponent(inbox)}&ids=${need.slice(i, i + 25).join(",")}`);
      for (const m of r.data || []) raws.set(m.id, m.raw);
    }
    if (raws.size > 400) for (const k of [...raws.keys()].slice(0, raws.size - 400)) raws.delete(k);
  }
  async function load(folder) {
    const r = await api(key, "GET", `/imap/messages?inbox=${encodeURIComponent(inbox)}&folder=${encodeURIComponent(folder)}`);
    return r.data || [];
  }
  /** Tell the client what changed since it last looked: removed messages, new ones, and flag changes. */
  async function refresh() {
    if (!sel) return;
    const now = await load(sel.name);
    const ids = new Set(now.map((m) => m.id));
    for (let i = sel.msgs.length - 1; i >= 0; i--) if (!ids.has(sel.msgs[i].id)) { untagged(`${i + 1} EXPUNGE`); sel.msgs.splice(i, 1); }
    const known = new Map(sel.msgs.map((m, i) => [m.id, i]));
    for (const m of now) {
      const i = known.get(m.id);
      if (i === undefined) continue;
      if (sel.msgs[i].flags.join(" ") !== m.flags.join(" ")) { sel.msgs[i].flags = m.flags; untagged(`${i + 1} FETCH (UID ${m.uid} FLAGS (${m.flags.join(" ")}))`); }
    }
    const fresh = now.filter((m) => !known.has(m.id));
    if (fresh.length) { sel.msgs.push(...fresh); untagged(`${sel.msgs.length} EXISTS`); untagged(`${fresh.length} RECENT`); }
  }
  const pick = (set, byUid) => {
    if (!sel) return [];
    const maxSeq = sel.msgs.length, maxUid = sel.msgs.length ? sel.msgs[sel.msgs.length - 1].uid : 0;
    return sel.msgs.map((m, i) => [i + 1, m]).filter(([n, m]) => byUid ? inSet(set, m.uid, maxUid) : inSet(set, n, maxSeq));
  };

  async function doFetch(tag, args, byUid, lits) {
    const set = val(args[0], lits);
    let items = args[1];
    if (typeof items === "string") items = { ALL: ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE"], FAST: ["FLAGS", "INTERNALDATE", "RFC822.SIZE"], FULL: ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE", "BODY"] }[items.toUpperCase()] || [items];
    items = items.map((x) => typeof x === "string" ? x : `(${x.map((y) => val(y, lits)).join(" ")})`);
    // HEADER.FIELDS (A B) arrives as two tokens: glue the list back onto its section.
    const want = [];
    for (let i = 0; i < items.length; i++) { const it = items[i]; if (/\[[^\]]*HEADER\.FIELDS(\.NOT)?\s*$/i.test(it) || /HEADER\.FIELDS(\.NOT)?$/i.test(it)) { want.push(it + " " + items[i + 1]); i++; } else want.push(it); }
    if (byUid && !want.some((w) => w.toUpperCase() === "UID")) want.unshift("UID");
    const rows = pick(set, byUid);
    const needRaw = want.some((w) => !/^(UID|FLAGS|INTERNALDATE)$/i.test(w));
    if (needRaw) await rawFor(rows.map(([, m]) => m.id));
    const markSeen = [];
    for (const [n, m] of rows) {
      const raw = raws.get(m.id) || "";
      const root = needRaw ? parsePart(raw) : null;
      const out = [];
      for (const w of want) {
        const W = w.toUpperCase();
        if (W === "UID") out.push(`UID ${m.uid}`);
        else if (W === "FLAGS") out.push(`FLAGS (${m.flags.join(" ")})`);
        else if (W === "INTERNALDATE") out.push(`INTERNALDATE ${imapDate(m.date)}`);
        else if (W === "RFC822.SIZE") out.push(`RFC822.SIZE ${Buffer.byteLength(raw, "binary")}`);
        else if (W === "ENVELOPE") out.push(`ENVELOPE ${envelope(root)}`);
        else if (W === "BODYSTRUCTURE") out.push(`BODYSTRUCTURE ${bodystructure(root, true)}`);
        else if (W === "BODY") out.push(`BODY ${bodystructure(root, false)}`);
        else if (W === "RFC822") { out.push(`RFC822 ${lit(raw)}`); markSeen.push(m); }
        else if (W === "RFC822.HEADER") out.push(`RFC822.HEADER ${lit(section(root, "HEADER"))}`);
        else if (W === "RFC822.TEXT") { out.push(`RFC822.TEXT ${lit(section(root, "TEXT"))}`); markSeen.push(m); }
        else {
          const bm = /^BODY(\.PEEK)?\[(.*)\](?:<(\d+)(?:\.(\d+))?>)?$/is.exec(w);
          if (!bm) continue;
          let data = section(root, bm[2]);
          let label = `BODY[${bm[2].replace(/\s+/g, " ")}]`;
          if (bm[3] !== undefined) { const start = +bm[3]; data = data.slice(start, bm[4] !== undefined ? start + +bm[4] : undefined); label += `<${start}>`; }
          out.push(`${label} ${lit(data)}`);
          if (!bm[1]) markSeen.push(m);
        }
      }
      write(`* ${n} FETCH (${out.join(" ")})`);
    }
    // Reading a message marks it \Seen (not with .PEEK, and not in a read-only folder).
    const toSee = [...new Set(markSeen)].filter((m) => !m.flags.includes("\\Seen"));
    if (toSee.length && !sel.readOnly) {
      await api(key, "POST", "/imap/flags", { inbox, ids: toSee.map((m) => m.id), add: ["\\Seen"] }).catch(() => {});
      for (const m of toSee) { m.flags = [...m.flags, "\\Seen"]; const n = sel.msgs.indexOf(m) + 1; write(`* ${n} FETCH (UID ${m.uid} FLAGS (${m.flags.join(" ")}))`); }
    }
    write(`${tag} OK ${byUid ? "UID " : ""}FETCH completed`);
  }

  async function doStore(tag, args, byUid, lits) {
    const set = val(args[0], lits), op = val(args[1], lits).toUpperCase();
    const flags = (Array.isArray(args[2]) ? args[2] : args.slice(2)).map((x) => val(x, lits)).filter(Boolean);
    const silent = op.endsWith(".SILENT"), mode = op.replace(".SILENT", "");
    const rows = pick(set, byUid);
    if (!rows.length) return write(`${tag} OK STORE completed`);
    const body = { inbox, ids: rows.map(([, m]) => m.id) };
    if (mode === "FLAGS") body.set = flags; else if (mode === "+FLAGS") body.add = flags; else if (mode === "-FLAGS") body.remove = flags;
    else return write(`${tag} BAD Unknown STORE item`);
    const r = await api(key, "POST", "/imap/flags", body);
    const byId = new Map((r.data || []).map((x) => [x.id, x.flags]));
    for (const [n, m] of rows) {
      if (byId.has(m.id)) m.flags = byId.get(m.id);
      if (!silent) write(`* ${n} FETCH (FLAGS (${m.flags.join(" ")})${byUid ? ` UID ${m.uid}` : ""})`);
    }
    write(`${tag} OK STORE completed`);
  }

  async function doSearch(tag, args, byUid, lits) {
    if (val(args[0], lits).toUpperCase() === "CHARSET") args = args.slice(2);
    const all = sel.msgs.map((m, i) => [i + 1, m]);
    const textNeeded = JSON.stringify(args).match(/"(FROM|TO|CC|BCC|SUBJECT|TEXT|BODY|HEADER)"/i);
    if (textNeeded) await rawFor(sel.msgs.map((m) => m.id));
    const maxSeq = sel.msgs.length, maxUid = sel.msgs.length ? sel.msgs[sel.msgs.length - 1].uid : 0;
    const has = (m, f) => m.flags.includes(f);
    const hdr = (m, name) => { const p = parsePart(raws.get(m.id) || ""); return String(hget(p.hs, name) || "").toLowerCase(); };
    // Parses one search key at a time and returns a test for [seq, message].
    const keyAt = (toks, i) => {
      const t = toks[i];
      if (Array.isArray(t)) { const tests = []; let j = 0; while (j < t.length) { const [f, nj] = keyAt(t, j); tests.push(f); j = nj; } return [(x) => tests.every((f) => f(x)), i + 1]; }
      const k = val(t, lits).toUpperCase(), arg = () => val(toks[i + 1], lits);
      const simple = { ALL: () => true, SEEN: ([, m]) => has(m, "\\Seen"), UNSEEN: ([, m]) => !has(m, "\\Seen"), FLAGGED: ([, m]) => has(m, "\\Flagged"), UNFLAGGED: ([, m]) => !has(m, "\\Flagged"),
        DELETED: ([, m]) => has(m, "\\Deleted"), UNDELETED: ([, m]) => !has(m, "\\Deleted"), ANSWERED: ([, m]) => has(m, "\\Answered"), UNANSWERED: ([, m]) => !has(m, "\\Answered"),
        DRAFT: ([, m]) => has(m, "\\Draft"), UNDRAFT: ([, m]) => !has(m, "\\Draft"), NEW: ([, m]) => !has(m, "\\Seen"), OLD: () => true, RECENT: () => false };
      if (simple[k]) return [simple[k], i + 1];
      if (k === "NOT") { const [f, j] = keyAt(toks, i + 1); return [(x) => !f(x), j]; }
      if (k === "OR") { const [a, j] = keyAt(toks, i + 1); const [b, l] = keyAt(toks, j); return [(x) => a(x) || b(x), l]; }
      if (k === "UID") { const s = arg(); return [([, m]) => inSet(s, m.uid, maxUid), i + 2]; }
      if (k === "KEYWORD" || k === "UNKEYWORD") { const f = arg(); return [([, m]) => k === "KEYWORD" ? has(m, f) : !has(m, f), i + 2]; }
      if (["SINCE", "BEFORE", "ON", "SENTSINCE", "SENTBEFORE", "SENTON"].includes(k)) {
        const d = parseSearchDate(arg()), day = 86400e3, kk = k.replace("SENT", "");
        return [([, m]) => { const t = new Date(m.date).getTime(); return kk === "SINCE" ? t >= d : kk === "BEFORE" ? t < d : t >= d && t < d + day; }, i + 2];
      }
      if (["FROM", "TO", "CC", "BCC", "SUBJECT"].includes(k)) { const s = arg().toLowerCase(), name = k[0] + k.slice(1).toLowerCase(); return [([, m]) => hdr(m, name).includes(s), i + 2]; }
      if (k === "HEADER") { const name = arg(), s = val(toks[i + 2], lits).toLowerCase(); return [([, m]) => hdr(m, name).includes(s), i + 3]; }
      if (k === "TEXT" || k === "BODY") { const s = arg().toLowerCase(); return [([, m]) => (raws.get(m.id) || "").toLowerCase().includes(s), i + 2]; }
      if (k === "LARGER" || k === "SMALLER") { const n = +arg(); return [([, m]) => { const z = (raws.get(m.id) || "").length; return k === "LARGER" ? z > n : z < n; }, i + 2]; }
      if (/^[\d*:,]+$/.test(k)) return [([n]) => inSet(k, n, maxSeq), i + 1];
      throw new ApiError(400, "bad", `Unsupported search key ${k}`);
    };
    const tests = []; let i = 0;
    while (i < args.length) { const [f, j] = keyAt(args, i); tests.push(f); i = j; }
    if ((args.some((a) => /^(LARGER|SMALLER)$/i.test(val(a, lits))))) await rawFor(sel.msgs.map((m) => m.id));
    const hits = all.filter((x) => tests.every((f) => f(x))).map(([n, m]) => byUid ? m.uid : n);
    untagged(`SEARCH${hits.length ? " " + hits.join(" ") : ""}`);
    write(`${tag} OK ${byUid ? "UID " : ""}SEARCH completed`);
  }

  async function expunge(tag, uidSet, silent = false) {
    const doomed = sel.msgs.map((m, i) => [i + 1, m]).filter(([, m]) => m.flags.includes("\\Deleted") && (!uidSet || inSet(uidSet, m.uid, sel.msgs[sel.msgs.length - 1]?.uid || 0)));
    if (doomed.length) await api(key, "POST", "/imap/expunge", { inbox, folder: sel.name, ids: doomed.map(([, m]) => m.id) });
    for (const [n] of doomed.reverse()) { if (!silent) untagged(`${n} EXPUNGE`); sel.msgs.splice(n - 1, 1); }
    if (tag) write(`${tag} OK EXPUNGE completed`);
  }

  async function select(tag, name, readOnly) {
    const folder = FOLDERS.find(([f]) => f.toLowerCase() === name.toLowerCase())?.[0];
    if (!folder) { sel = null; return write(`${tag} NO [NONEXISTENT] No such folder`); }
    const msgs = await load(folder);
    sel = { name: folder, readOnly, msgs };
    const unseen = msgs.findIndex((m) => !m.flags.includes("\\Seen"));
    untagged(`FLAGS (${SYSTEM_FLAGS.join(" ")})`);
    untagged(`OK [PERMANENTFLAGS (${SYSTEM_FLAGS.join(" ")} \\*)] Flags permitted`);
    untagged(`${msgs.length} EXISTS`);
    untagged(`0 RECENT`);
    if (unseen >= 0) untagged(`OK [UNSEEN ${unseen + 1}] First unseen`);
    untagged(`OK [UIDVALIDITY 1] UIDs valid`);
    untagged(`OK [UIDNEXT ${(msgs[msgs.length - 1]?.uid || 0) + 1}] Predicted next UID`);
    write(`${tag} OK [${sel.readOnly ? "READ-ONLY" : "READ-WRITE"}] ${readOnly ? "EXAMINE" : "SELECT"} completed`);
  }

  async function login(tag, user, pass) {
    if (blocked(ip)) { write(`${tag} NO [UNAVAILABLE] Too many failed logins, try again later`); return sock.end(); }
    user = String(user || "").trim().toLowerCase();
    try { await api(pass, "GET", `/imap/folders?inbox=${encodeURIComponent(user)}`, undefined, ip); }
    catch (e) {
      if (e.status >= 500) return write(`${tag} NO [UNAVAILABLE] Temporary problem, try again`);
      if (e.name === "too_many_failures") { log({ ev: "auth_locked", ip }); write(`${tag} NO [UNAVAILABLE] Too many failed logins, try again later`); return sock.end(); }
      failed(ip); log({ ev: "auth_fail", ip, user, reason: e.name });
      return write(`${tag} NO [AUTHENTICATIONFAILED] Use the inbox's address as the username and a Delivrie API key that can use it as the password`);
    }
    key = pass; inbox = user; log({ ev: "auth_ok", ip, user, key: pass.slice(0, 8) });
    write(`${tag} OK [CAPABILITY ${CAPS}] Logged in`);
  }

  const CAPS = "IMAP4rev1 AUTH=PLAIN IDLE MOVE SPECIAL-USE LITERAL+ ENABLE UNSELECT NAMESPACE ID CHILDREN";
  async function command(line, lits) {
    lastActive = Date.now();
    const toks = tokenize(line);
    const tag = val(toks[0], lits);
    let cmd = val(toks[1], lits).toUpperCase();
    let args = toks.slice(2);
    if (!tag || !cmd) return write(`${tag || "*"} BAD Empty command`);
    let byUid = false;
    if (cmd === "UID") { byUid = true; cmd = val(args[0], lits).toUpperCase(); args = args.slice(1); }
    const authed = !!key;
    try {
      switch (cmd) {
        case "CAPABILITY": untagged(`CAPABILITY ${CAPS}`); return write(`${tag} OK CAPABILITY completed`);
        case "NOOP": case "CHECK": if (sel) await refresh(); return write(`${tag} OK ${cmd} completed`);
        case "LOGOUT": untagged("BYE Delivrie IMAP logging out"); write(`${tag} OK LOGOUT completed`); return sock.end();
        case "ID": untagged(`ID ("name" "Delivrie" "support-url" "https://delivrie.io/docs/imap")`); return write(`${tag} OK ID completed`);
        case "ENABLE": return write(`${tag} OK ENABLE completed`);
        case "STARTTLS": return write(`${tag} BAD Already on TLS (port 993)`);
        case "LOGIN": return login(tag, val(args[0], lits), val(args[1], lits));
        case "AUTHENTICATE": {
          if (val(args[0], lits).toUpperCase() !== "PLAIN") return write(`${tag} NO [CANNOT] Only AUTHENTICATE PLAIN is supported`);
          const finish = (b64) => { const [, u = "", p = ""] = Buffer.from(b64 || "", "base64").toString("utf8").split("\0"); return login(tag, u, p); };
          if (args[1]) return finish(val(args[1], lits));
          write("+ "); pending = { sasl: (lineIn) => finish(lineIn.trim()) }; return;
        }
      }
      if (!authed) return write(`${tag} NO [AUTHENTICATIONFAILED] Log in first`);
      switch (cmd) {
        case "NAMESPACE": untagged(`NAMESPACE (("" "/")) NIL NIL`); return write(`${tag} OK NAMESPACE completed`);
        case "LIST": case "LSUB": case "XLIST": {
          const pat = val(args[1], lits);
          const re = new RegExp("^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/%/g, "[^/]*") + "$", "i");
          if (pat === "") untagged(`${cmd === "XLIST" ? "XLIST" : cmd} (\\Noselect) "/" ""`);
          else for (const [f, use] of FOLDERS) if (re.test(f)) untagged(`${cmd === "XLIST" ? "XLIST" : cmd} (\\HasNoChildren${use ? " " + use : ""}) "/" ${q(f)}`);
          return write(`${tag} OK ${cmd} completed`);
        }
        case "SUBSCRIBE": case "UNSUBSCRIBE": return write(`${tag} OK ${cmd} completed`);
        case "CREATE": case "DELETE": case "RENAME": return write(`${tag} NO [CANNOT] Delivrie inboxes have fixed folders: INBOX, Archive, Spam, Trash and Sent`);
        case "STATUS": {
          const name = val(args[0], lits), folder = FOLDERS.find(([f]) => f.toLowerCase() === name.toLowerCase())?.[0];
          if (!folder) return write(`${tag} NO [NONEXISTENT] No such folder`);
          const msgs = await load(folder);
          const items = (args[1] || []).map((x) => val(x, lits).toUpperCase());
          const v = { MESSAGES: msgs.length, RECENT: 0, UIDNEXT: (msgs[msgs.length - 1]?.uid || 0) + 1, UIDVALIDITY: 1, UNSEEN: msgs.filter((m) => !m.flags.includes("\\Seen")).length };
          untagged(`STATUS ${q(folder)} (${items.filter((k) => k in v).map((k) => `${k} ${v[k]}`).join(" ")})`);
          return write(`${tag} OK STATUS completed`);
        }
        case "SELECT": case "EXAMINE": return select(tag, val(args[0], lits), cmd === "EXAMINE");
        case "APPEND": {
          // Mail apps save a copy of what they sent to Sent; Delivrie already has it there, so accept and drop it.
          const name = val(args[0], lits);
          if (!/^(sent|drafts?)$/i.test(name)) return write(`${tag} NO [CANNOT] Messages can only arrive by email; send mail through smtp.delivrie.io`);
          return write(`${tag} OK APPEND completed (Delivrie keeps sent mail in Sent automatically)`);
        }
      }
      if (!sel) return write(`${tag} NO Select a folder first`);
      switch (cmd) {
        case "FETCH": return doFetch(tag, args, byUid, lits);
        case "STORE": if (sel.readOnly) return write(`${tag} NO Folder is read-only`); return doStore(tag, args, byUid, lits);
        case "SEARCH": return doSearch(tag, args, byUid, lits);
        case "EXPUNGE": if (sel.readOnly) return write(`${tag} NO Folder is read-only`); return expunge(tag, byUid ? val(args[0], lits) : null);
        case "CLOSE": if (!sel.readOnly) await expunge(null, null, true).catch(() => {}); sel = null; return write(`${tag} OK CLOSE completed`);
        case "UNSELECT": sel = null; return write(`${tag} OK UNSELECT completed`);
        case "COPY": case "MOVE": {
          const set = val(args[0], lits), dest = val(args[1], lits);
          const folder = FOLDERS.find(([f]) => f.toLowerCase() === dest.toLowerCase())?.[0];
          if (!folder) return write(`${tag} NO [TRYCREATE] No such folder`);
          if (folder === sel.name) return write(`${tag} OK ${cmd} completed`);
          const rows = pick(set, byUid);
          if (folder !== "Sent" && sel.name !== "Sent") await api(key, "POST", "/imap/move", { inbox, ids: rows.map(([, m]) => m.id), to: folder });
          if (cmd === "MOVE") { for (const [n] of rows.reverse()) { untagged(`${n} EXPUNGE`); sel.msgs.splice(n - 1, 1); } }
          return write(`${tag} OK ${cmd} completed`);
        }
        case "IDLE": {
          write("+ idling");
          idle = tag;
          idleTimer = setInterval(() => refresh().catch((e) => log({ ev: "idle_refresh", err: String(e) })), IDLE_POLL_MS);
          return;
        }
      }
      return write(`${tag} BAD Unknown command ${cmd}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) return write(`${tag} BAD ${e.message}`);
      if (e instanceof ApiError && e.status === 401) { write(`${tag} NO [AUTHENTICATIONFAILED] The API key no longer works`); return sock.end(); }
      log({ ev: "command_error", ip, cmd, err: String(e?.message || e) });
      return write(`${tag} NO [UNAVAILABLE] ${e instanceof ApiError ? e.message : "Temporary problem, try again"}`);
    }
  }

  // Reads lines, collecting {n} literals (and {n+} non-synchronizing ones) into the command they belong to.
  async function pump() {
    if (busy) return; busy = true;
    try {
      while (!closed) {
        if (pending?.need != null) {
          if (buf.length < pending.need) break;
          pending.lits.push(buf.subarray(0, pending.need)); buf = buf.subarray(pending.need); pending.need = null;
          continue;
        }
        const i = buf.indexOf("\r\n");
        if (i === -1) { if (buf.length > MAX_LINE && !pending) { write("* BAD Line too long"); sock.end(); } break; }
        const line = buf.subarray(0, i).toString("binary"); buf = buf.subarray(i + 2);
        if (idle) { if (line.trim().toUpperCase() === "DONE") { clearInterval(idleTimer); idleTimer = null; write(`${idle} OK IDLE terminated`); idle = null; } continue; }
        if (pending?.sasl) { const f = pending.sasl; pending = null; await f(line); continue; }
        const lm = /\{(\d+)(\+?)\}$/.exec(line);
        const acc = pending || { line: "", lits: [] };
        if (lm) {
          const n = +lm[1];
          if (n > MAX_LITERAL) { write("* BAD Literal too big"); sock.end(); return; }
          acc.line += line.slice(0, lm.index) + `\u0000L${acc.lits.length}\u0000`;
          acc.need = n; pending = acc;
          if (!lm[2]) write("+ Ready for literal data");
          continue;
        }
        acc.line += line; pending = null;
        await command(acc.line, acc.lits);
      }
    } finally { busy = false; }
  }

  // Fly passes the client's address first (PROXY protocol v1), then the session starts.
  let proxyDone = !PROXY;
  const greet = () => { if (blocked(ip)) { write("* BYE Too many failed logins, try again later"); return sock.end(); } untagged(`OK [CAPABILITY ${CAPS}] Delivrie IMAP ready`); };
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (!proxyDone) {
      const i = buf.indexOf("\r\n"); if (i === -1) return;
      const hdr = buf.subarray(0, i).toString("latin1"); buf = buf.subarray(i + 2); proxyDone = true;
      const m = /^PROXY TCP[46] (\S+) /.exec(hdr); if (m) ip = m[1];
      greet();
    }
    pump().catch((e) => { log({ ev: "session_error", ip, err: String(e) }); sock.destroy(); });
  });
  if (proxyDone) greet();
}

let open = 0;
export const imapServer = net.createServer((sock) => {
  if (open >= 1000) { sock.end("* BYE Busy, try again later\r\n"); return; }
  open++; sock.on("close", () => open--);
  session(sock, sock.remoteAddress || "unknown");
});
if (process.env.IMAP_NO_LISTEN !== "1") imapServer.listen(PORT, () => log({ ev: "listening", port: PORT, api: API, proxy: PROXY }));
process.on("SIGTERM", () => { imapServer.close(); });
export { tokenize, parsePart, bodystructure, section, envelope, inSet };
