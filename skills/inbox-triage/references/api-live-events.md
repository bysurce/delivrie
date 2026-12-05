<!-- Generated from https://delivrie.io/docs/api/live-events by tools/skills_publish.py. Edit the docs, not this file. -->
# Live events

`GET https://delivrie.io/api/events/live`

Every event Delivrie would send to a webhook (new mail in inboxes, deliveries, bounces…) after ?since=. Connect with a WebSocket (wss://hnjejflinvaoxbduxeiu.supabase.co/functions/v1/delivrie/events/live) for a live stream, or call it over HTTP to poll. See the Live events guide.

Access: Needs a full access key, or a key limited to an inbox or pod (then only its events).. MCP tool: `get_live_events`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `since` | number | No | The last event id you saw. Without it: the latest events. |
| `events` | string | No | Comma-separated event types, e.g. inbox.email.received. |
| `inboxes` | string | No | Comma-separated inbox ids. |
| `limit` | number | No | 1 to 500. Default: `100`. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/events/live' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "type": "event",
      "id": 124,
      "event": "inbox.email.received",
      "inbox_id": "632f…",
      "pod_id": null,
      "created_at": "2026-12-05T20:40:54Z",
      "data": {
        "email_id": "e791…",
        "thread_id": "4e1b…",
        "from": "ada@example.com",
        "subject": "Hello"
      }
    }
  ],
  "last_event_id": 124
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
