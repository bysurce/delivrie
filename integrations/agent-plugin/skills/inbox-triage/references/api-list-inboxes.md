<!-- Generated from https://delivrie.io/docs/api/list-inboxes by tools/skills_publish.py. Edit the docs, not this file. -->
# List inboxes

`GET https://delivrie.io/api/inboxes`

Inboxes (on your receiving domains and on agents.delivrie.io), with open, unread and needs-reply counts, their settings and agent.

Access: Needs a full access key.. MCP tool: `list_inboxes`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `pod` | string | No | A pod's id or client_id, or none for inboxes outside any pod. |
| `client_id` | string | No | An inbox's client_id. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/inboxes' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "inbox",
      "id": "be19…",
      "name": "Support",
      "address": "support@in.acme.com",
      "agent": {
        "enabled": true,
        "tone": "friendly",
        "actions": [
          "draft_reply",
          "add_labels",
          "mark_spam"
        ],
        "forward_to": []
      },
      "counts": {
        "open": 12,
        "unread": 3,
        "needs_reply": 5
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
