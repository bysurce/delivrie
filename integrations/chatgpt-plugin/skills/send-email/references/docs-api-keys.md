<!-- Generated from https://delivrie.io/docs/api-keys by tools/skills_publish.py. Edit the docs, not this file. -->
# API keys

Create, scope, store and rotate Delivrie API keys: full access vs sending access, domain-restricted keys, guardrails for AI agents (send limits, allowed recipients, approval, expiry), and what to do if a key leaks.

Every API request needs a key in the `Authorization` header:

```http
Authorization: Bearer dlv_your_key
```

## Create a key

In the dashboard, open [API keys](https://delivrie.io/api-keys) and click **Create API key**, or call [`POST /api-keys`](/docs/api/create-api-key) with a full access key:

```bash
curl -X POST https://delivrie.io/api/api-keys \
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "name": "Production web app", "permission": "sending_access" }'
```

The response contains the key in `token`. It's shown once: Delivrie stores only a hash, so copy it straight into your secret store.

## Permissions

| Permission | Can do | Use for |
| --- | --- | --- |
| `full_access` | Every endpoint: domains, contacts, webhooks, keys, logs and sending | Scripts, back-office tools, CI |
| `sending_access` | Only sending: `POST /emails`, `POST /emails/batch`, rescheduling, canceling and forwarding emails, `POST /events` and inbox replies | Production apps |

Add `domain_id` to a sending key to limit it to one domain. Sending from any other domain then fails with `403 restricted_api_key`. Calling an endpoint a sending key can't use also returns `403 restricted_api_key`.

Add `inbox` (an inbox's id or address) to limit a key to one inbox, which suits a key per agent. It can read and answer that inbox's conversations, save and send its drafts, send from its address and read emails to or from it, and nothing else. See [instant addresses for agents](/docs/inbox).

## Guardrails for AI agents

Before you give a key to an AI agent, or to any code you don't fully trust, add guardrails. Each one is optional, and you set them when you create the key or later from its menu in [API keys](https://delivrie.io/api-keys).

| Guardrail | Field | What happens |
| --- | --- | --- |
| Emails per day | `daily_limit` | Past it, sends fail with `429 key_limit_reached` until midnight UTC |
| Emails per month | `monthly_limit` | Past it, sends fail with `429 key_limit_reached` until the 1st |
| Who it can email | `recipient_rule` | `any` (default); `contacts`: only your contacts and people who've emailed you; `domains`: only addresses at `recipient_domains` (subdomains included). Others fail with `403 restricted_api_key` |
| Allowed domains | `recipient_domains` | The domains for `recipient_rule: "domains"`, like `["example.com"]` |
| Hold big sends | `approval_over` | A send to more recipients than this (to, cc and bcc, across a whole batch) is saved as `held` and waits in Emails until a person approves it. A broadcast to more people than this fails with `403 approval_required`; a person sends it from the dashboard |
| Expiry | `expires_at` | After this time the key stops working: `401 api_key_expired` |

The [test addresses](/docs/test-mode) always work, so you can try an agent out without emailing anyone.

```bash
curl -X POST https://delivrie.io/api/api-keys \
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Support agent",
    "permission": "sending_access",
    "daily_limit": 200,
    "recipient_rule": "contacts",
    "approval_over": 20,
    "expires_at": "2027-03-01T00:00:00Z"
  }'
```

A held send answers `{ "id": "…", "status": "held" }` instead of `{ "id": "…" }`, so the agent can tell its user that a person needs to approve it.

Guardrails are there so an agent can't lift them:

- Only a person signed in to the dashboard can loosen or remove a key's guardrails, approve held emails, or resume sending. An API key or a connected app can't do any of these, not even with full access.
- A key with guardrails can't create new keys.
- Every change to keys, approvals and pauses is in the [audit log](/docs/audit-logs), on every plan.

For a bill that can't run away either, set a [spending cap](/docs/limits) in Billing. New paid plans start with one.

## Pause all sending

If a key or an agent is sending what it shouldn't, pause everything at once. Use **Settings → Team → Pause sending** in the dashboard, or `POST /sending/pause` with any full access key. While it's paused:

- new sends fail with `403 sending_held`;
- queued emails, scheduled emails, automations and broadcasts wait as `held` instead of going out.

`GET /sending` shows whether sending is paused and how many emails are held. Only a person in the dashboard can resume; the held emails then go out.

## Store keys safely

- Keep keys in environment variables or your platform's secret store (Vercel, Netlify, Fly, Supabase, Cloudflare and GitHub Actions all have one). Name it `DELIVRIE_API_KEY`; the Node.js SDK reads it automatically.
- Never put a key in browser or mobile app code, a public repo, or a URL.
- Use a separate key per app and environment, so you can revoke one without breaking the others.

## Rename a key

Rename a key in [API keys](https://delivrie.io/api-keys), or with `PATCH /api-keys/:id` and `{ "name": "Production (web)" }`. The token and its access don't change.

## Rotate or revoke

Create the new key, deploy it, then delete the old one in [API keys](https://delivrie.io/api-keys) (or with `DELETE /api-keys/:id`). Deletion takes effect immediately; requests with the old key get `401 invalid_api_key`.

> **Warning:** If a key leaks, delete it straight away, then check [Logs](https://delivrie.io/logs) for requests you don't recognise. Every API request is logged, along with the key that made it.

## Keys for AI assistants

There are two ways to connect an assistant to the [MCP server](/docs/mcp):

- **Sign in with OAuth.** You approve the team and scopes in your browser, and can revoke access under Settings → Connected apps. Good for an assistant you're working with.
- **An API key with guardrails.** Send it as `Authorization: Bearer dlv_…` in the MCP client's headers. Use this for an agent that runs on its own: the limits, recipient rule and approval above apply to everything it sends.

Pausing all sending stops both.
