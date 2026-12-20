<!-- Generated from https://delivrie.io/docs/api/list-calendar-events by tools/skills_publish.py. Edit the docs, not this file. -->
# List calendar invites

`GET https://delivrie.io/api/inbox/events`

Meeting invites received in the Inbox, upcoming first. Each is one event for one inbox address, updated when the organizer changes it.

Access: Needs a full access key.. MCP tool: `list_calendar_events`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `inbox` | string | No | Inbox id or address. |
| `thread` | string | No | Thread id. |
| `status` | string | No | needs_action, accepted, declined, tentative or cancelled. |
| `from` | string | No | ISO 8601 date. Default: yesterday. |
| `to` | string | No | ISO 8601 date. |
| `limit` | number | No | 1 to 200. Default: `50`. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/inbox/events' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "calendar_event",
      "id": "c4e1…",
      "address": "bot@agents.delivrie.io",
      "summary": "Demo call",
      "starts_at": "2026-12-10T14:00:00.000Z",
      "ends_at": "2026-12-10T14:30:00.000Z",
      "timezone": "Africa/Lagos",
      "location": "https://meet.google.com/abc-defg-hij",
      "organizer": "ada@example.com",
      "status": "needs_action"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
