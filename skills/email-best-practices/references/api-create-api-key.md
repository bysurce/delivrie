<!-- Generated from https://delivrie.io/docs/api/create-api-key by tools/skills_publish.py. Edit the docs, not this file. -->
# Create API key

`POST https://delivrie.io/api/api-keys`

Create a key. The token is returned once, so store it somewhere safe.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | A name to recognise the key. |
| `permission` | string | No | full_access or sending_access. Default: `full_access`. |
| `domain_id` | string | No | Limit a sending key to one domain. |
| `inbox` | string | No | Limit the key to one inbox (id or address): its conversations and drafts, sending from its address, IMAP and its live events. |
| `pod` | string | No | Limit the key to one pod (id or client_id): every inbox in it, and creating inboxes there. |
| `daily_limit` | number | No | Most emails a day (UTC). Past it: 429 key_limit_reached. |
| `monthly_limit` | number | No | Most emails a calendar month. |
| `recipient_rule` | string | No | any, contacts (your contacts and people who've emailed you) or domains. Default: `any`. |
| `recipient_domains` | string[] | No | For recipient_rule domains: the allowed domains. |
| `approval_over` | number | No | Sends to more recipients than this are held for a person to approve. |
| `expires_at` | string | No | ISO 8601 time the key stops working (401 api_key_expired). |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/api-keys' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Support agent",
    "permission": "sending_access",
    "daily_limit": 200,
    "recipient_rule": "contacts",
    "approval_over": 20
  }'
```

## Response

```json
{
  "id": "k_31…",
  "token": "dlv_••••••••"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
