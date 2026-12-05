<!-- Generated from https://delivrie.io/docs/sub-accounts by tools/skills_publish.py. Edit the docs, not this file. -->
# Sub-accounts

Give each customer of your product their own Delivrie account, with its own domains, inboxes, contacts and keys, managed from yours with one API key.

Building a product on Delivrie? Give each of your customers a **sub-account**: a separate account with its own domains, inboxes, contacts, templates, webhooks, API keys and logs, kept apart from every other customer. You create and manage them from your account with your own API key.

Sub-accounts have no members and no billing of their own. They're on your plan, their sending counts toward your monthly allowance and your invoice, and plan limits (domains, inboxes, pods, webhooks) apply to your account and its sub-accounts together.

| Plan | Sub-accounts |
| --- | --- |
| Free sandbox, Basic | None |
| Starter | 3 |
| Pro | 25 |
| Scale | 250 |
| Enterprise | Unlimited |

## Create one

```bash
curl -X POST https://delivrie.io/api/sub-accounts \
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Content-Type: application/json" \
  -d '{ "name": "Acme Corp", "client_id": "cus_123", "metadata": { "plan": "pro" } }'
```

`client_id` is your own reference (for example your customer's ID). Creating again with the same `client_id` returns the existing sub-account, so it's safe to retry. The response includes `api_key.token`: a full access key for that sub-account only, shown once. Keep it, hand it to your customer, or pass `"create_api_key": false` to skip it.

In the dashboard: **Settings → Sub-accounts**.

## Act inside one

Use your own key and name the sub-account in the `Delivrie-Account` header (its id or your `client_id`). Every endpoint then works inside that sub-account:

```bash
# Add your customer's domain
curl -X POST https://delivrie.io/api/domains \
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Delivrie-Account: cus_123" \
  -H "Content-Type: application/json" -d '{ "name": "mail.acme.com" }'

# Send from it
curl -X POST https://delivrie.io/api/emails \
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Delivrie-Account: cus_123" \
  -H "Content-Type: application/json" \
  -d '{ "from": "Acme <hello@mail.acme.com>", "to": "ada@example.com", "subject": "Hi", "text": "Hello" }'
```

Only a full access key that isn't limited to a domain, inbox or pod can use the header. Connected apps (OAuth) can't.

## Manage them

| Request | What it does |
| --- | --- |
| `GET /sub-accounts` | List them. Filters: `client_id`, `status=active` |
| `GET /sub-accounts/{id}` | One, with this month's emails, domains and inboxes |
| `PATCH /sub-accounts/{id}` | Change `name` or `metadata`, or `status`: `closed` (its keys stop working and it can't send; data stays) or `active` |
| `POST /sub-accounts/{id}/api-keys` | A new full access key for it |
| `DELETE /sub-accounts/{id}` | Delete it and everything in it. Remove its domains first |

`{id}` takes the sub-account's id or your `client_id`.
