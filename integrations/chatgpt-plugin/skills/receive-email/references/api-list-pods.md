<!-- Generated from https://delivrie.io/docs/api/list-pods by tools/skills_publish.py. Edit the docs, not this file. -->
# List pods

`GET https://delivrie.io/api/pods`

Pods: groups of inboxes kept apart, e.g. one per customer of your product. A key limited to a pod sees only its own.

Access: Needs a full access key.. MCP tool: `list_pods`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `client_id` | string | No | Find a pod by your own id. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/pods' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "pod",
      "id": "a91c…",
      "name": "Acme Corp",
      "client_id": "cus_123",
      "metadata": {},
      "inbox_count": 3,
      "created_at": "2026-12-05T20:00:00Z"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
