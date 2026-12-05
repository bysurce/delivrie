---
name: email-webhooks
description: Receive Delivrie webhooks in an app - delivered, bounced, complained, opened, clicked, received mail, contacts, domains, broadcasts and inbox events - with signature verification, deduplication, fast responses and the right action for each event. Use when the user wants their app to react to email events or keep its own records in step with Delivrie.
license: MIT
version: 1.3.0
---
# Delivrie webhooks

## Requirements

| Need | Notes |
| --- | --- |
| A public HTTPS endpoint | Locally: `ngrok http 3000` or `cloudflared tunnel --url http://localhost:3000` |
| `DELIVRIE_WEBHOOK_SECRET` | The endpoint's `whsec_…` secret, shown when it's created |
| SDK verify helper | Node `verifyWebhook` (async), Python `verify_webhook`, Go `delivrie.VerifyWebhook`, PHP `\Delivrie\Webhook::verify`, Ruby/Java/.NET `Webhook.verify`, Rust `delivrie::webhook::verify` |

## References

| File | When |
| --- | --- |
| `references/docs-webhooks.md` | Every event and payload, verification in every language, retries, replay, local testing |
| `references/docs-email-status.md` | Status lifecycle behind the `email.*` events |

## 1. The endpoint

```ts
// app/api/webhooks/delivrie/route.ts
import { verifyWebhook } from "delivrie";

export async function POST(req: Request) {
  const payload = await req.text();                       // the exact bytes; never re-serialise parsed JSON
  let event: any;
  try { event = await verifyWebhook({ payload, headers: req.headers, secret: process.env.DELIVRIE_WEBHOOK_SECRET! }); }
  catch { return new Response("invalid signature", { status: 400 }); }

  const id = req.headers.get("webhook-id")!;             // same for every retry of one event
  if (!(await markSeen(id))) return new Response("duplicate");   // e.g. INSERT … ON CONFLICT DO NOTHING
  await queue.add("delivrie-event", event);               // slow work later
  return new Response("ok");                              // any 2xx within 15 seconds
}
```

- **Express:** `app.post("/webhooks/delivrie", express.raw({ type: "application/json" }), handler)` so the body stays raw; register it before any global `express.json()`.
- **Other languages:** `references/docs-webhooks.md`.
- **No SDK:** Standard Webhooks. Signed content is `${webhook-id}.${webhook-timestamp}.${raw body}`; HMAC-SHA256 with the base64-decoded part of the secret after `whsec_`; compare in constant time against each `v1,<base64>` in `webhook-signature` (several during secret rotation); reject timestamps more than 5 minutes off.

## 2. Create it

`create_webhook` (or https://delivrie.io/webhooks, or `delivrie webhooks create <url> --events …`) with **only the events you handle**. Store the secret. `test_webhook` sends a test event; the response should be 2xx.

## 3. What to do with each event

| Event | Typical action |
| --- | --- |
| `email.delivered` | Mark the message delivered in your records |
| `email.bounced` | Hard bounce: flag the address on the user (`email_bounced=true`), ask them to update it in-app; stop optional email. Delivrie already suppresses it |
| `email.complained` | Turn off marketing email for that user; never re-subscribe them automatically |
| `email.delivery_delayed` | Usually nothing; alert only if many pile up |
| `email.failed` | Log `failed.reason`; alert, since it wasn't sent |
| `email.opened`, `email.clicked` | Analytics only (open tracking is approximate; Apple Mail pre-loads images) |
| `email.received` | Inbound mail: receive-email skill |
| `contact.updated`, `contact.deleted` | Sync the user's email preferences (contacts-sync skill) |
| `contact.import.completed` | Report `created`, `updated`, `skipped`, `errors` |
| `domain.updated` | Notify when a domain becomes `verified` or fails |
| `broadcast.sending`, `broadcast.sent` | Record the final recipient count and stats |
| `inbox.*` | Mirror the Inbox into another tool (Slack, a CRM) |

Look the email up by `data.email_id`; use `data.tags` (sent as an object) to map it back to your own records, e.g. send with `tags: [{ name: "order_id", value: "1042" }]`.

## 4. Reliability

- Retries after ~5 s, 5 min, 30 min, 2 h, 5 h, then every 10 h, for 72 hours, on any non-2xx, timeout or connection error. Redirects count as failures.
- Events can arrive **more than once** and **out of order**: dedupe on `webhook-id`, order by `created_at`, and never let an older event overwrite a newer state (e.g. `delivered` after `bounced`).
- Debug with `list_webhook_events` (every attempt, status, response) and `replay_webhook_delivery`.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Verifying `JSON.stringify(req.body)` | Verify the raw body |
| Global `express.json()` before the webhook route | `express.raw` on this route, registered first |
| Forgetting `await` on Node's `verifyWebhook` | It's async |
| Doing database and API work before responding | Enqueue, respond 2xx within 15 s |
| No dedupe: double counts, duplicate tickets | Unique on `webhook-id` |
| Returning 500 for events you don't handle | Return 2xx and ignore them, or unsubscribe from them |
| Subscribing to `*` then ignoring most events | Choose only what you handle |
| Secret in the repo | Host secrets; rotate if leaked |
| Treating `email.opened` as proof a person read it | It's approximate |
