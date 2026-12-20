<!-- Generated from https://delivrie.io/docs/api/respond-to-invite by tools/skills_publish.py. Edit the docs, not this file. -->
# Respond to an invite

`POST https://delivrie.io/api/inbox/events/:id/respond`

Accept, decline or tentatively accept. Sends a standard calendar reply (iTIP REPLY) to the organizer from the inbox's address.

Access: Needs a full access key.. MCP tool: `respond_to_invite`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The calendar event's id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `response` | string | Yes | accepted, declined or tentative. |
| `comment` | string | No | A note to the organizer. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/inbox/events/4ef9a417/respond' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "response": "accepted",
    "comment": "See you then"
  }'
```

## Response

```json
{
  "object": "calendar_event",
  "id": "c4e1…",
  "status": "accepted",
  "responded_at": "2026-12-06T09:00:00Z"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 409 | `event_cancelled` | The organizer cancelled it. |
