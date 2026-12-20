<!-- Generated from https://delivrie.io/docs/api/get-sending by tools/skills_publish.py. Edit the docs, not this file. -->
# Get sending status

`GET https://delivrie.io/api/sending`

Whether your team paused all sending, and how many emails are held.

Access: Any. MCP tool: `get_sending_status`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/sending' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "sending",
  "paused": false,
  "paused_at": null,
  "paused_by": null,
  "held": 3,
  "paused_by_delivrie": null
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
