---
name: send-email
description: Add transactional email (sign-up, receipts, password resets, notifications) to an app with Delivrie, in any language - the right SDK or SMTP, a verified sender, idempotency keys, safe retries, templates and tests. Use when the user wants their code to send email, or a send is failing.
license: MIT
version: 1.3.0
---
# Send email with Delivrie

## Requirements

| Need | Where it comes from |
| --- | --- |
| `DELIVRIE_API_KEY` | https://delivrie.io/api-keys. A **sending-only** key is enough for sending; full access is needed for domains, templates and webhooks |
| A verified sending domain | https://delivrie.io/domains (domain-setup skill). The free sandbox sends only to the team and test addresses from a shared sender |
| SDK, at least | Node `delivrie` 0.3.1 · Python `delivrie` 0.2.1 (3.10+) · Go 0.3.1 · PHP `delivrie/delivrie-php` 0.2.1 · Ruby 0.1.1 (3.1+) · Java `io.delivrie:delivrie-java` 0.1.1 · .NET `Delivrie` 0.1.1 · Rust 0.1.1 |
| Delivrie MCP tools (optional) | To check domains, send a test and confirm delivery from here |

## References (read the one you need)

| File | When |
| --- | --- |
| `references/docs-send-email.md` | Every field: cc/bcc, reply_to, attachments, inline images, tags, headers, scheduling, batch |
| `references/docs-errors.md` | Full error table and `validation_error` messages |
| `references/docs-idempotency.md` | Key design, queues and background jobs, batch keys |
| `references/docs-<language>.md` | Full SDK guide: `sdks` (Node), `python`, `go`, `php`, `ruby`, `java`, `dotnet`, `rust`, `smtp`, and frameworks `nextjs`, `express`, `cloudflare-workers`, `supabase`, `vercel` |
| `references/docs-test-mode.md`, `docs-limits.md`, `docs-email-status.md`, `docs-api-keys.md` | Test addresses, plan limits, status lifecycle, key guardrails |

Docs for any page as Markdown: append `.md` to its URL. Everything in one file: https://delivrie.io/llms-full.txt

## 1. Pick the client

| Language | Install | Client |
| --- | --- | --- |
| Node.js / TypeScript / Bun / Deno / edge | `npm install delivrie` | `new Delivrie(process.env.DELIVRIE_API_KEY)`; calls return `{ data, error }` and don't throw for API errors |
| Python | `pip install delivrie` | `Delivrie()` (reads `DELIVRIE_API_KEY`); `from_=` because `from` is a keyword; raises `DelivrieError` |
| Go | `go get github.com/bysurce/delivrie/sdk/go` | `delivrie.New(os.Getenv("DELIVRIE_API_KEY"))`, `client.Emails.Send(ctx, &delivrie.SendEmailRequest{...}, delivrie.WithIdempotencyKey(k))` |
| PHP | `composer require delivrie/delivrie-php` | `new \Delivrie\Delivrie(getenv('DELIVRIE_API_KEY'))`, `->emails->send([...], ['idempotency_key' => $k])` |
| Ruby | `gem install delivrie` | `Delivrie::Client.new(ENV["DELIVRIE_API_KEY"])`, `emails.send_email(..., idempotency_key: k)` |
| Java / Kotlin | `io.delivrie:delivrie-java` | `new Delivrie(System.getenv("DELIVRIE_API_KEY"))` |
| C# / .NET | `dotnet add package Delivrie` | `new DelivrieClient(...)`, `await Emails.SendAsync(..., idempotencyKey: k)` |
| Rust | `cargo add delivrie` | `delivrie::Client::new(key)`, `emails().send_idempotent(&email, &key)` |
| Anything else | HTTP | `POST https://delivrie.io/api/emails`, `Authorization: Bearer $DELIVRIE_API_KEY`, `Idempotency-Key: <key>` |

Framework mailers (Rails Action Mailer, Laravel, Django, Spring, Nodemailer, WordPress) can use SMTP instead: `smtp.delivrie.io`, port 587 (STARTTLS) or 465 (SSL/TLS), 2587/2465 if those are blocked, user `delivrie`, password = the API key. See `references/docs-smtp.md`.

## 2. The pattern

Node (Next.js route handler; the same shape works in Express, a server action or a job):

```ts
// lib/email.ts
import { Delivrie } from "delivrie";
export const delivrie = new Delivrie(process.env.DELIVRIE_API_KEY);
export const FROM = process.env.EMAIL_FROM ?? "Acme <hello@mail.acme.com>";

export async function sendWelcome(user: { id: string; email: string; firstName?: string }) {
  const { data, error } = await delivrie.emails.send(
    { from: FROM, to: user.email, template: { id: "welcome", variables: { first_name: user.firstName ?? "" } } },
    { idempotencyKey: `welcome-${user.id}` },          // one welcome per user, however often this runs
  );
  if (error) console.error("welcome email failed", { userId: user.id, name: error.name, message: error.message });
  return data?.id;
}
```

```ts
// app/api/signup/route.ts
const user = await db.user.create({ data: input });   // 1. the write that triggers the email
void sendWelcome(user);                               // 2. don't make sign-up wait for (or fail on) email
return Response.json({ ok: true });
```

Python (FastAPI / Django / a worker):

```python
from delivrie import Delivrie, DelivrieError
client = Delivrie()  # DELIVRIE_API_KEY

def send_receipt(order):
    try:
        client.emails.send(
            from_="Acme <orders@mail.acme.com>", to=order.email,
            template={"id": "receipt", "variables": {"order_id": order.id, "total": order.total_display}},
            idempotency_key=f"order-{order.id}-receipt",
        )
    except DelivrieError as e:            # e.status_code, e.name, e.message
        logger.warning("receipt email failed: %s %s", e.name, e.message)
```

Other languages: the same request in `references/docs-<language>.md`.

## 3. Rules

- **The key stays on the server.** Read it from `DELIVRIE_API_KEY`; add it to `.env.example` without a value. Never hard-code or commit it, never ship it in browser or mobile code. Send from a route, server action, job or function.
- **`from` is on a verified domain**, written `"Name <address@domain>"`. Call `list_domains` (MCP) to pick a verified one, or ask. Use a subdomain sender (`mail.acme.com`) and a monitored `reply_to` if replies matter.
- **Idempotency key per business event** (`order-${id}-receipt`, `welcome-${userId}`, `reset-${userId}-${requestedAt}`), never a random value made at send time. Same key = the original email, never a second one. Under 256 characters.
- **Retry only what can succeed:** network errors, timeouts, `5xx` and `429 rate_limit_exceeded`, with backoff (1s, 2s, 4s; the SDKs do this when given a key) and the **same** key. Don't retry other `4xx`, including `daily_quota_exceeded`, `monthly_quota_exceeded`, `spending_cap_reached`, `key_limit_reached`, `sending_paused`: alert a person.
- **Send after the database write succeeds**, and don't fail the user's request when email fails: log `name` and `message`, or enqueue a retry with the same key.
- **Queues:** derive the key from the job, not the attempt, so the queue can retry freely (`references/docs-idempotency.md`).
- **Repeated emails use a published template:** `{ from, to, template: { id: "welcome", variables } }`. Variables in `{{double}}` braces are escaped; never put user input in `{{{triple}}}`.
- **Many recipients:** up to 50 in `to`; for different content per person use `POST /emails/batch` (up to 100, one idempotency key for the batch). For a newsletter, use broadcasts.
- **Test with the test addresses:** `delivered@test.delivrie.io`, `bounced@test.delivrie.io`, `complained@test.delivrie.io`. They never reach a real inbox and don't hurt reputation. Never use made-up addresses at real domains.
- **Rate limit:** 20 requests a second per API key on every plan.

## 4. Check it

With the MCP tools: `send_email` to `delivered@test.delivrie.io` from the chosen sender, then `get_email` with the id and confirm `last_event` reaches `delivered` (a few seconds). Try `bounced@test.delivrie.io` once if the app handles bounces. Without MCP: run the app's code path and check https://delivrie.io/emails, or `delivrie emails get <id>` with the CLI.

For delivery events in the app (delivered, bounced, complained), use the email-webhooks skill.

## Errors

| Status | `name` | Do |
| --- | --- | --- |
| 401 | `missing_api_key`, `invalid_api_key`, `api_key_expired` | Check `DELIVRIE_API_KEY` is set on the server and current |
| 402 | `plan_required` | Free sandbox: send to the team/test addresses, or choose a plan (Basic $4) |
| 403 | `restricted_api_key` | Sending-only key used elsewhere, or a key's domain/recipient rule. Use the right key |
| 403 | `approval_required` | Over the key's approval limit; a person approves in the dashboard. Don't split the send to dodge it |
| 403 | `sending_paused`, `sending_held` | Account paused. deliverability-check skill; don't retry |
| 422 | `validation_error` | Read `message`: it names the field (unverified `from` domain is the usual one) |
| 429 | `rate_limit_exceeded` | Back off and retry with the same key |
| 429 | `daily_quota_exceeded`, `monthly_quota_exceeded`, `spending_cap_reached`, `key_limit_reached` | Don't retry; tell a person |
| 500 / 503 | `application_error`, `sending_not_configured` | Retry with the same key, with backoff |

The Node SDK returns `error` with `statusCode`, `name`, `message`; problems that never reached the API have `statusCode: 0` and `network_error`, `timeout` or `aborted`.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Calling Delivrie from React/Vue/browser code (CORS error, leaked key) | Move the send to a server route or function |
| `from: "hello@acme.com"` when only `mail.acme.com` is verified | Use an address on the verified domain, exactly |
| Random idempotency key (`crypto.randomUUID()`) per attempt | Derive it from the event: `order-${id}-receipt` |
| `await`ing the send inside sign-up and returning 500 if it fails | Send after the write; log failures; don't block the user |
| Retrying every error in a loop | Retry only network/5xx/429 rate limit, with backoff and the same key |
| Sending tests to `test@example.com` or real colleagues' addresses | `delivered@test.delivrie.io` and friends |
| Sending the template's draft and wondering why changes don't show | `publish_template` (only the published version is sent) |
| User input in `{{{triple}}}` variables | `{{double}}` (escaped) for anything a user typed |
| Using Node's `try/catch` around `delivrie.emails.send` and missing errors | The Node SDK returns `{ error }` instead of throwing: check it |
| One big `to` list for a newsletter | Broadcasts (unsubscribe, segments) or batch |
| Hard-coding the sender in many files | One `EMAIL_FROM` setting |
| Committing `.env` with the key | `.env.example` without the value; key in the host's secret settings |
