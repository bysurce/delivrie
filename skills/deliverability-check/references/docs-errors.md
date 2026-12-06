<!-- Generated from https://delivrie.io/docs/errors by tools/skills_publish.py. Edit the docs, not this file. -->
# Errors

Every Delivrie API error, what causes it and how to fix it, with the JSON error format and which errors are safe to retry.

Errors use standard HTTP status codes and a JSON body:

```json
{
  "statusCode": 422,
  "name": "validation_error",
  "message": "The from domain mail.acme.com is not verified yet (status: pending)."
}
```

Branch on `name` in code and show `message` to people: it's written to say exactly what went wrong. Every request, including failed ones, appears in [Logs](https://delivrie.io/logs) with its request and response bodies.

## Error reference

| Status | `name` | Cause | Fix |
| --- | --- | --- | --- |
| 401 | `missing_api_key` | No `Authorization` header | Add `Authorization: Bearer dlv_...` |
| 401 | `invalid_api_key` | The key doesn't exist or was deleted | Check the key; create a new one in [API keys](https://delivrie.io/api-keys) |
| 401 | `api_key_expired` | The key passed its `expires_at` | Create a new key |
| 401 | `reauthentication_needed` | Deleting an account needs a sign-in in the last 15 minutes (and two-factor, if it's on) | Sign in again, then delete |
| 403 | `restricted_api_key` | A sending-only or inbox key called another endpoint, sent from a domain or address it isn't allowed to use, or emailed someone its [recipient rule](/docs/api-keys#guardrails-for-ai-agents) doesn't allow | Use a full access key, send from the key's domain, or change the key's guardrails in the dashboard |
| 403 | `approval_required` | Only a person in the dashboard can do this (approve held emails, resume sending, loosen a key's guardrails), or a broadcast is bigger than the key's `approval_over` | Do it in the dashboard |
| 403 | `sending_held` | Your team paused all sending | A person resumes it in Settings → Team |
| 403 | `plan_limit_reached` | You've reached your plan's domain, webhook, inbox or pod limit | Remove one, or upgrade in [Billing](https://delivrie.io/billing) |
| 403 | `contact_limit_reached` | Adding these contacts would take the team past its plan's contacts (plus any add-on) | Add contacts with Growth or Pro marketing, or upgrade, in [Billing](https://delivrie.io/billing). Existing contacts and broadcasts keep working |
| 403 | `sending_paused` | Sending is paused because your bounce or complaint rate went over the limit (see [Deliverability](/docs/deliverability)) | Fix the cause, then email support@delivrie.io to resume |
| 403 | `insufficient_scope` | An MCP or OAuth connection wasn't granted this scope | Reconnect and approve the scope |
| 404 | `not_found` | Nothing with that id in this team | Check the id, and that the key belongs to the right team |
| 409 | `domain_exists` | The domain is already in this team | Use the existing domain |
| 403 | `inbox_deactivated` | The inbox sending this is deactivated | Reactivate it (`PATCH /inboxes/:id { "status": "active" }`) |
| 403 | `recipient_not_allowed` | The inbox's send list doesn't allow these recipients | Change the inbox's `send_rules`, or send from another address |
| 403 | `domain_managed` | `agents.delivrie.io` is managed by Delivrie and can't be changed, deleted or claimed | Use `POST /inboxes` to get addresses on it |
| 409 | `pod_not_empty` | The pod still has inboxes | Delete or move its inboxes first |
| 409 | `pod_exists` | A pod with that `client_id` already exists | Use the existing pod |
| 409 | `address_taken` | That `agents.delivrie.io` address is reserved or another team has it | Pick another `username`, or leave it out for a random one |
| 409 | `domain_in_use` | Another team owns the domain | Claim it from the Domains page if it's yours |
| 422 | `validation_error` | A field is missing or invalid, or the `from` domain isn't verified | Read `message`; it names the field |
| 429 | `daily_quota_exceeded` | Free sandbox: 133 emails today | Wait until midnight UTC, buy credits or upgrade |
| 429 | `monthly_quota_exceeded` | Free sandbox: 4,000 test emails this month | Buy credits or upgrade |
| 402 | `plan_required` | The free sandbox can't send from your own domain or to people outside your team | Choose a plan in Billing; Basic is $4 a month |
| 429 | `agent_address_limit_reached` | An `agents.delivrie.io` address reached its daily limit (100 to 10,000 depending on plan) | Wait, upgrade, or send from an address on your own domain |
| 503 | `agent_domain_unavailable` | Instant agent addresses are briefly unavailable | Retry later, or use your own receiving domain |
| 429 | `spending_cap_reached` | This send would take overage past your spending cap | Raise or remove the cap in [Billing](https://delivrie.io/billing) |
| 429 | `rate_limit_exceeded` | More than 20 requests a second for this key or connected app (50 for a dashboard user) | Slow down and retry after a moment |
| 429 | `too_many_failures` | Over 100 requests with invalid keys from your network in 15 minutes (20 for SMTP and IMAP logins) | Fix the key you're using, then wait up to 15 minutes |
| 429 | `key_limit_reached` | The API key reached its `daily_limit` or `monthly_limit` | Wait for the reset, or raise the key's limit in [API keys](https://delivrie.io/api-keys) |
| 500 | `application_error` | Something failed on our side | Retry with the same idempotency key |
| 503 | `temporarily_unavailable` | Delivrie couldn't check your rate limit just now | Retry after a few seconds |
| 503 | `sending_not_configured` | Sending is temporarily unavailable | Retry later; check [status](https://delivrie.io/status) |

## Common `validation_error` messages

| Message | What to do |
| --- | --- |
| Request body must be valid JSON | Send a JSON body with `Content-Type: application/json` |
| Missing from / to / subject field | Add the field |
| Provide html or text | Add a body, or send a `template` |
| The from domain X is not verified | Add and verify the domain in [Domains](https://delivrie.io/domains), or fix a typo in `from` |
| X can only send to members of your team | You're using `onboarding@delivrie.io`. Verify your own domain to email anyone |
| to can have at most 50 addresses | Split the send, or use [batch sending](/docs/send-email) |
| Attachments are limited to 40 MB per email | Send a link to the file instead |
| Attachment path isn't supported yet | Send base64 `content` |
| scheduled_at must be an ISO 8601 date or a phrase... | Use `2026-12-01T09:00:00Z` or a phrase like `in 1 hour` |
| Template X has no published version | Publish the template |
| Tag names and values can only contain... | Use letters, numbers, `_` and `-` only |

## Retrying

Retry `5xx` errors and network failures with the same `Idempotency-Key`. Don't retry other `4xx` errors; they won't succeed until something changes. See [Idempotency and retries](/docs/idempotency).

Every `429` (and `503`) has a `Retry-After` header: the number of seconds until retrying can work. It's `1` for `rate_limit_exceeded`, the seconds until midnight UTC for daily limits, and the seconds until the 1st of next month for monthly ones. Wait at least that long before you retry. `spending_cap_reached` has no `Retry-After`, because it only clears when someone raises the cap in Billing.

```js
const res = await fetch("https://delivrie.io/api/emails", { method: "POST", headers, body });
if (res.status === 429) {
  const wait = Number(res.headers.get("retry-after") || 1);
  if (wait < 60) await new Promise((r) => setTimeout(r, wait * 1000)); // short waits: retry; long ones: alert someone
}
```

## Errors in the SDK

The [Node.js SDK](/docs/sdks) returns errors instead of throwing: `const { data, error } = await delivrie.emails.send(...)`. `error` has the same `statusCode`, `name` and `message`. Problems that never reach the API have `statusCode: 0` and the name `network_error`, `timeout` or `aborted`.
