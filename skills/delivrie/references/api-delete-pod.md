<!-- Generated from https://delivrie.io/docs/api/delete-pod by tools/skills_publish.py. Edit the docs, not this file. -->
# Delete pod

`DELETE https://delivrie.io/api/pods/:id`

Delete an empty pod. Delete or move its inboxes first.

Access: Needs a full access key.. MCP tool: `delete_pod`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The pod's id or client_id. |

## Example request

```bash
curl -X DELETE 'https://delivrie.io/api/pods/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "pod",
  "id": "a91c…",
  "deleted": true
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 409 | `pod_not_empty` | The pod still has inboxes. |
