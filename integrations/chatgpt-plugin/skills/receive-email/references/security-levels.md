# Security levels for inbound email

Code is TypeScript with the Node SDK; the same logic ports directly to other languages. Every level starts with the
helpers at the bottom (`addressOf`, `authPassed`, `isAutomated`).

## Level 1: signed reply addresses

Your app sends a notification with `reply_to: reply+<token>@in.acme.com`, where the token is an HMAC of the thing being
replied to and the user it was sent to. Only replies to a valid token, from that user, do anything.

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
const SECRET = process.env.REPLY_TOKEN_SECRET!;              // long random value, in the host's secrets

export function replyAddress(kind: string, id: string, userId: string) {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;     // 30 days
  const body = `${kind}.${id}.${userId}.${exp}`;
  const sig = createHmac("sha256", SECRET).update(body).digest("base64url").slice(0, 22);
  return `reply+${Buffer.from(body).toString("base64url")}.${sig}@in.acme.com`;
}

export function readReplyAddress(to: string[]) {
  for (const a of to.map(addressOf)) {
    const m = /^reply\+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{22})@in\.acme\.com$/.exec(a);
    if (!m) continue;
    const body = Buffer.from(m[1], "base64url").toString();
    const want = createHmac("sha256", SECRET).update(body).digest("base64url").slice(0, 22);
    if (want.length !== m[2].length || !timingSafeEqual(Buffer.from(want), Buffer.from(m[2]))) continue;
    const [kind, id, userId, exp] = body.split(".");
    if (Number(exp) < Date.now() / 1000) continue;
    return { kind, id, userId };
  }
  return null;
}

// In the job:
const target = readReplyAddress(email.to);
const user = target && await db.user.findUnique({ where: { id: target.userId } });
if (!target || !user || addressOf(email.from) !== user.email.toLowerCase() || !authPassed(email)) return reject("not a valid reply");
await addComment(target.kind, target.id, user.id, stripQuoted(email.text ?? ""));
```

Some mail providers lowercase the local part: keep tokens case-insensitive-safe (base64url is not), or use hex.

## Level 2: known users

```ts
const sender = addressOf(email.from);
const user = await db.user.findUnique({ where: { email: sender } });
if (!user) return reject("unknown sender");
if (!authPassed(email)) return reject("sender not authenticated");
```

For anything that changes the account (cancel, change plan, delete), don't act on the email: send a confirmation link
to the account's address and act when it's clicked.

## Level 3: domain allowlist

```ts
const ALLOWED = (process.env.INBOUND_ALLOWED_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
const domain = addressOf(email.from).split("@")[1] ?? "";
const ok = ALLOWED.some((d) => domain === d || domain.endsWith(`.${d}`));
if (!ok || !authPassed(email)) return reject("domain not allowed");
```

Never allow free-mail domains (gmail.com, outlook.com) at this level.

## Level 4: anyone, sandboxed

Everyone gets through, but the code (or agent) can only:

- create or update a ticket, add a label or note, assign;
- **draft** a reply (`create_draft`) for a person to send;
- reply automatically only with fixed, harmless content ("We got your message, ticket #123"), rate-limited per sender.

Anything else (refunds, account changes, sending to other addresses, deleting data) becomes a task for a person.
See `agent-pipeline.md` for an AI agent at this level.

## Level 5: human in the loop

Store the message, notify a person (Slack, the Delivrie Inbox, a dashboard), and do nothing until they decide.

## Helpers

```ts
/** "Ada Lovelace <ADA@Example.com>" → "ada@example.com" (the display name is ignored on purpose). */
export function addressOf(v: string) {
  const m = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(v);
  return (m ? m[1] : v).trim().toLowerCase();
}

/** True when the receiving server recorded DMARC (or DKIM for the From domain) passing. */
export function authPassed(email: { headers?: Record<string, string | string[]>; from: string }) {
  const raw = email.headers?.["authentication-results"] ?? email.headers?.["Authentication-Results"];
  const results = (Array.isArray(raw) ? raw.join(";") : raw ?? "").toLowerCase();
  if (/\bdmarc=pass\b/.test(results)) return true;
  const domain = addressOf(email.from).split("@")[1];
  return !!domain && new RegExp(`\\bdkim=pass\\b[^;]*header\\.(d|i)=@?${domain.replace(/\./g, "\\.")}\\b`).test(results);
}

/** Auto-replies, bounces, mailing lists and no-reply senders: never answer these automatically. */
export function isAutomated(email: { headers?: Record<string, string | string[]>; from: string }) {
  const h = (k: string) => { const v = email.headers?.[k] ?? email.headers?.[k.toLowerCase()]; return (Array.isArray(v) ? v[0] : v ?? "").toLowerCase(); };
  const from = addressOf(email.from);
  return (h("Auto-Submitted") && h("Auto-Submitted") !== "no")
    || ["bulk", "list", "junk"].includes(h("Precedence"))
    || !!h("List-Id") || !!h("List-Unsubscribe")
    || /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/.test(from);
}

/** Drop quoted history ("On … wrote:", "> " lines, Outlook's "From:" block) and signatures. */
export function stripQuoted(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^On .+wrote:$/.test(l.trim()) || /^-{2,}\s*Original Message/i.test(l) || /^From: .+/.test(l) && out.length) break;
    if (/^-- ?$/.test(l)) break;
    if (/^>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").trim();
}
```

Header names in the stored `headers` object may keep their original case; check both, as above.
