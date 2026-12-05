<!-- Generated from https://delivrie.io/docs/api/pause-sending by tools/skills_publish.py. Edit the docs, not this file. -->
# Pause all sending

`POST https://delivrie.io/api/sending/pause`

Emergency stop. New sends fail with 403 sending_held and queued emails wait as held. Only a person in the dashboard can resume (POST /sending/resume).

Access: Needs a full access key.. MCP tool: `pause_sending`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/sending/pause' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "sending",
  "paused": true,
  "paused_by": "API key Support agent"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
