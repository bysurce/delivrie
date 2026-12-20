---
name: migrate-from-resend
description: Move a codebase and account from Resend to Delivrie with the smallest safe change - domain (alongside Resend, without breaking it), API keys, SDK or base URL, webhooks and their headers, contacts/audiences, templates, suppressions, and a zero-downtime cut-over. Use when the user wants to switch email providers from Resend.
license: MIT
version: 1.3.0
---
# Migrate from Resend

Delivrie's API uses the same endpoints, field names and `{ data, error }` responses as Resend's. Most apps switch by
changing two environment variables. Plan for about 30 minutes, most of it waiting for DNS.

## References

| File | When |
| --- | --- |
| `references/docs-migrate-from-resend.md` | The full guide, every SDK's variables, what's different |
| `references/docs-webhooks.md` | Event payloads and signature verification |
| `references/docs-errors.md` | Error names, if code branches on them |

## 0. Inventory first (don't change anything yet)

Search the codebase and list, for the user:

```bash
grep -rnE "from ['\"]resend['\"]|require\(['\"]resend['\"]\)|resend\.(emails|batch|contacts|audiences|broadcasts|domains|apiKeys|webhooks)|api\.resend\.com|RESEND_|svix-|onboarding@resend\.dev|re_[A-Za-z0-9]" --include=*.{ts,tsx,js,mjs,py,php,go,rb,java,cs,rs,env,example,yml,yaml,json} .
```

| Found | Delivrie equivalent |
| --- | --- |
| `resend.emails.send/get`, `resend.batch.send`, scheduling, tags, idempotency keys | Same (Option A or B below) |
| `react: <Component />` | Same (Node SDK renders it; keep `@react-email/render`) |
| `attachments: [{ path: url }]` | Not supported yet: fetch the file and send base64 `content` |
| Audiences (`/audiences/:id/contacts`) | `/contacts`, grouped with segments (contacts-sync skill) |
| Broadcasts to an `audience_id` | Broadcasts to a `segment_id` |
| `svix-id` / `svix-timestamp` / `svix-signature` headers | `webhook-id` / `webhook-timestamp` / `webhook-signature`, same HMAC |
| `onboarding@resend.dev` | Your verified domain, or the test addresses `delivered@test.delivrie.io` |
| Multiple regions | `eu-west-1` today |

## 1. Domain, alongside Resend

Add the same sending domain in Delivrie (`create_domain` or the dashboard). Delivrie's DKIM uses its own selector, so it
sits next to Resend's. **Bounce subdomain:** both default to `send`, and a name can only have one SPF record, so while
Resend is still live set Delivrie's return path to another label, e.g. `dlv` (dashboard: **Advanced options** when adding the domain; API: `return_path` on `POST /domains`).
Add the records (domain-setup skill) and verify. Resend keeps working throughout.

## 2. Key

Create a Delivrie key (`dlv_…`, https://delivrie.io/api-keys). `full_access` / `sending_access` behave like Resend's.
Store it in the host's environment for each environment (dev, preview, production). Never commit it.

## 3. Point the code at Delivrie (pick one)

**A. Keep the Resend SDK (no code changes):**

| SDK | Set |
| --- | --- |
| Node `resend` | `RESEND_BASE_URL=https://delivrie.io/api`, `RESEND_API_KEY=dlv_…` |
| Python `resend` | `RESEND_API_URL=https://delivrie.io/api`, `RESEND_API_KEY=dlv_…` |
| PHP `resend/resend-php`, Laravel | `RESEND_BASE_URL=https://delivrie.io/api`, `RESEND_API_KEY=dlv_…` |
| Go `resend-go` | `RESEND_BASE_URL=https://delivrie.io/api/` (keep the trailing slash) |

**B. Switch to the Delivrie SDK (Node):** `npm uninstall resend && npm install delivrie`, then
`new Resend(process.env.RESEND_API_KEY)` → `new Delivrie(process.env.DELIVRIE_API_KEY)` and `resend.` → `delivrie.`.
Same field names and `{ data, error }`. Rename the env var everywhere it's set.

**C. Plain HTTP:** `https://api.resend.com` → `https://delivrie.io/api`, `re_…` → `dlv_…`. Paths and bodies stay.

Prefer A for the first deploy (smallest change, easy rollback: unset the variables), and B later if the user wants
Delivrie-only features in code (inbox, automations, events).

## 4. Webhooks

Create a Delivrie endpoint with the same events (`create_webhook`). Event names and payload shape match. Change
verification: the Svix library looks for `svix-*` headers, so use Delivrie's `verifyWebhook` (or Standard Webhooks with
the `webhook-*` headers) and the new endpoint's `whsec_` secret. During the switch, the handler can accept both: verify
with Delivrie's secret when `webhook-id` is present, otherwise Resend's.

## 5. Data

- **Contacts:** export from Resend, then `import_contacts` (CSV with an `email` column, into segments).
- **Templates:** copy the HTML into Delivrie templates; variables keep the `{{{name}}}` syntax; publish; send with
  `template: { id, variables }`. In broadcasts `{{{RESEND_UNSUBSCRIBE_URL}}}` keeps working.
- **Suppressions:** add Resend's bounced and complained addresses with `add_suppression` so they're never emailed again.

## 6. Cut-over checklist

1. Domain verified in Delivrie (non-`send` return path if Resend is live).
2. `dlv_` key set in production.
3. Test to `delivered@test.delivrie.io` from the production sender; confirm in https://delivrie.io/emails.
4. Webhook updated (headers + secret); **Send test event** returns 200.
5. Deploy; watch Emails and Logs for an hour.
6. Only then remove Resend's DNS records and revoke its keys (ask the user first; it's irreversible for them).

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Adding Delivrie's SPF at `send.` while Resend's is still there (two SPF records) | Use a different return path label until Resend is gone |
| Go: `RESEND_BASE_URL=https://delivrie.io/api` without the trailing slash | Add the slash |
| Python: setting `RESEND_BASE_URL` | Python's variable is `RESEND_API_URL` |
| Webhook verification still using `svix-*` headers | `webhook-*` headers, Delivrie secret |
| Attachments by `path` URL | Base64 `content` |
| Removing Resend's DNS before Delivrie is verified and tested | Remove last |
| Forgetting preview/staging environments | Set the variables in every environment |
| Importing contacts without suppressions | Import suppressions first |
