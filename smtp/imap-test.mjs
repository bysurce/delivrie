// End-to-end test of imap.mjs against a fake Delivrie API: login, LIST, SELECT, FETCH (structure, sections,
// partial), STORE, SEARCH, MOVE, EXPUNGE, IDLE. Run: node smtp/imap-test.mjs
import http from "node:http";
import net from "node:net";
import assert from "node:assert/strict";

const KEY = "dlv_testkey_123456", INBOX = "bot@agents.delivrie.io";
const raw = (id, subj, body) => [
  `From: Ada <ada@example.com>`, `To: ${INBOX}`, `Subject: ${subj}`, `Date: Sat, 05 Dec 2026 10:00:00 +0000`, `Message-ID: <${id}@x>`, `MIME-Version: 1.0`,
  `Content-Type: multipart/alternative; boundary="b1"`, ``, `--b1`, `Content-Type: text/plain; charset=UTF-8`, ``, body, `--b1`, `Content-Type: text/html; charset=UTF-8`, ``, `<p>${body}</p>`, `--b1--`, ``].join("\r\n");
const db = {
  e1: { id: "e1", uid: 10, folder: "INBOX", flags: [], date: "2026-12-05T10:00:00Z", raw: raw("e1", "Hello there", "First message") },
  e2: { id: "e2", uid: 11, folder: "INBOX", flags: ["\\Seen"], date: "2026-12-05T11:00:00Z", raw: raw("e2", "Invoice 42", "Pay invoice") },
  e3: { id: "e3", uid: 12, folder: "Sent", flags: ["\\Seen"], date: "2026-12-05T12:00:00Z", raw: raw("e3", "Re: Hello", "Reply") },
};
const fake = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  let body = ""; for await (const c of req) body += c; body = body ? JSON.parse(body) : {};
  const send = (s, j) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
  if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { name: "invalid_api_key", message: "bad key" });
  const ib = u.searchParams.get("inbox") || body.inbox;
  if (ib !== INBOX) return send(404, { name: "not_found", message: "Inbox not found" });
  const list = (f) => Object.values(db).filter((m) => m.folder === f && !m.gone).sort((a, b) => a.uid - b.uid).map((m) => ({ uid: m.uid, id: m.id, flags: m.flags, date: m.date }));
  if (u.pathname === "/imap/folders") return send(200, { data: [] });
  if (u.pathname === "/imap/messages") return send(200, { data: list(u.searchParams.get("folder")) });
  if (u.pathname === "/imap/raw") return send(200, { data: u.searchParams.get("ids").split(",").map((id) => ({ id, uid: db[id].uid, raw: db[id].raw })) });
  if (u.pathname === "/imap/flags") {
    const out = [];
    for (const id of body.ids) { const m = db[id]; m.flags = body.set ? body.set : [...new Set([...m.flags.filter((f) => !(body.remove || []).includes(f)), ...(body.add || [])])]; out.push({ id, uid: m.uid, flags: m.flags }); }
    return send(200, { data: out });
  }
  if (u.pathname === "/imap/move") { for (const id of body.ids) db[id].folder = body.to; return send(200, { data: body.ids }); }
  if (u.pathname === "/imap/expunge") { for (const id of body.ids) db[id].folder = "Trash"; return send(200, { data: body.ids }); }
  send(404, { name: "not_found", message: "no route" });
});
await new Promise((r) => fake.listen(0, r));
process.env.DELIVRIE_API = `http://127.0.0.1:${fake.address().port}`;
process.env.PROXY_PROTOCOL = "0"; process.env.IMAP_PORT = "0"; process.env.IMAP_NO_LISTEN = "1"; process.env.IMAP_IDLE_POLL_MS = "200";
const { imapServer } = await import("./imap.mjs");
await new Promise((r) => imapServer.listen(0, r));
const port = imapServer.address().port;

// A tiny client: send a tagged command, collect everything up to its tagged reply (literals included).
const sock = net.connect(port, "127.0.0.1"); sock.setEncoding("binary");
let inbuf = ""; const waiters = [];
sock.on("data", (d) => { inbuf += d; for (const w of [...waiters]) w(); });
const until = (pred) => new Promise((resolve) => { const check = () => { const r = pred(); if (r !== undefined) { waiters.splice(waiters.indexOf(check), 1); resolve(r); } }; waiters.push(check); check(); });
let n = 0;
async function cmd(c) { const tag = `t${++n}`; sock.write(`${tag} ${c}\r\n`); return until(() => { const m = new RegExp(`(^|\\r\\n)${tag} (OK|NO|BAD)[^\\r]*\\r\\n`).exec(inbuf); if (!m) return; const out = inbuf.slice(0, m.index + m[0].length); inbuf = inbuf.slice(m.index + m[0].length); return out; }); }
await until(() => /^\* OK/.test(inbuf) ? (inbuf = "", true) : undefined);

let r = await cmd(`LOGIN ${INBOX} wrong_key`); assert.match(r, /NO \[AUTHENTICATIONFAILED\]/);
r = await cmd(`LOGIN "${INBOX}" ${KEY}`); assert.match(r, /OK \[CAPABILITY/);
r = await cmd(`LIST "" "*"`); assert.match(r, /\\Sent\) "\/" "Sent"/); assert.match(r, /\\Junk\) "\/" "Spam"/);
r = await cmd(`STATUS INBOX (MESSAGES UNSEEN UIDNEXT)`); assert.match(r, /MESSAGES 2 UNSEEN 1 UIDNEXT 12/);
r = await cmd(`SELECT INBOX`); assert.match(r, /\* 2 EXISTS/); assert.match(r, /UIDVALIDITY 1/); assert.match(r, /READ-WRITE/);
r = await cmd(`UID FETCH 1:* (UID FLAGS RFC822.SIZE BODYSTRUCTURE ENVELOPE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])`);
assert.match(r, /\* 1 FETCH \(UID 10 FLAGS \(\)/); assert.match(r, /BODYSTRUCTURE \(\("TEXT" "PLAIN"/); assert.match(r, /"ALTERNATIVE"/);
assert.match(r, /ENVELOPE \("Sat, 05 Dec 2026 10:00:00 \+0000" "Hello there" \(\("Ada" NIL "ada" "example.com"\)\)/);
assert.match(r, /BODY\[HEADER.FIELDS \(FROM SUBJECT\)\] \{\d+\}\r\nFrom: Ada <ada@example.com>\r\nSubject: Hello there\r\n\r\n/);
assert.deepEqual(db.e1.flags, []); // PEEK doesn't mark seen
r = await cmd(`FETCH 1 (BODY[1])`); assert.match(r, /BODY\[1\] \{13\}\r\nFirst message/); assert.match(r, /FLAGS \(\\Seen\)/);
assert.deepEqual(db.e1.flags, ["\\Seen"]);
r = await cmd(`FETCH 2 (BODY.PEEK[]<0.4>)`); assert.match(r, /BODY\[\]<0> \{4\}\r\nFrom/);
r = await cmd(`UID SEARCH UNSEEN`); assert.match(r, /\* SEARCH\r\n/);
r = await cmd(`SEARCH SUBJECT invoice`); assert.match(r, /\* SEARCH 2\r\n/);
r = await cmd(`SEARCH OR FROM ada UID 10 SINCE 1-Dec-2026`); assert.match(r, /\* SEARCH 1 2\r\n/);
r = await cmd(`STORE 1 -FLAGS (\\Seen)`); assert.match(r, /\* 1 FETCH \(FLAGS \(\)\)/); assert.deepEqual(db.e1.flags, []);
r = await cmd(`UID STORE 11 +FLAGS.SILENT (\\Flagged)`); assert.doesNotMatch(r, /FETCH/); assert.ok(db.e2.flags.includes("\\Flagged"));
r = await cmd(`UID MOVE 11 Archive`); assert.match(r, /\* 2 EXPUNGE/); assert.equal(db.e2.folder, "Archive");
r = await cmd(`STORE 1 +FLAGS (\\Deleted)`); r = await cmd(`EXPUNGE`); assert.match(r, /\* 1 EXPUNGE/); assert.equal(db.e1.folder, "Trash");
// New mail arrives while idling
r = await cmd(`SELECT Archive`); assert.match(r, /\* 1 EXISTS/);
sock.write(`t99 IDLE\r\n`); await until(() => /\+ idling\r\n/.test(inbuf) ? (inbuf = "", true) : undefined);
db.e4 = { id: "e4", uid: 13, folder: "Archive", flags: [], date: "2026-12-05T13:00:00Z", raw: raw("e4", "New", "Hi") };
await until(() => /\* 2 EXISTS/.test(inbuf) ? true : undefined);
sock.write("DONE\r\n"); await until(() => /t99 OK IDLE terminated/.test(inbuf) ? (inbuf = "", true) : undefined);
// Literals (how some clients send passwords)
r = await cmd(`LOGOUT`); assert.match(r, /BYE/);
const s2 = net.connect(port, "127.0.0.1"); s2.setEncoding("binary"); let b2 = "";
s2.on("data", (d) => { b2 += d; if (b2.includes("+ Ready") && !b2.includes("sentpw")) { b2 += "sentpw"; s2.write(`${KEY}\r\n`); } });
await new Promise((res) => setTimeout(res, 100));
s2.write(`a1 LOGIN ${INBOX} {${KEY.length}}\r\n`);
await new Promise((res) => { const i = setInterval(() => { if (/a1 OK/.test(b2)) { clearInterval(i); res(); } }, 20); });
s2.end(); sock.end(); imapServer.close(); fake.close();
console.log("imap: all checks passed");
process.exit(0);
