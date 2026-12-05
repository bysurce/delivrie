<!-- Generated from https://delivrie.io/docs/api/search-inbox by tools/skills_publish.py. Edit the docs, not this file. -->
# Search by meaning

`GET https://delivrie.io/api/inbox/search`

Conversations about what you describe, however they're worded: "customers asking for a refund" finds "can I get my money back?". Best match first, each with the email that matched and a score from 0 to 1. A key limited to an inbox or pod searches only its own mail.

Access: Needs a full access key.. MCP tool: `search_inbox`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `q` | string | Yes | What you're looking for, in plain words. |
| `inbox` | string | No | Inbox id or address to search in. |
| `limit` | number | No | 1 to 50. Default: `10`. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/inbox/search' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "inbox_thread",
      "id": "7d2e…",
      "subject": "Charged twice",
      "contact": "maria@example.com",
      "match": {
        "email_id": "4b1a…",
        "score": 0.84,
        "subject": "Charged twice",
        "snippet": "Hi, I see two charges of $29 on my card…"
      }
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
