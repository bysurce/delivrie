<!-- Generated from https://delivrie.io/docs/api/update-pod by tools/skills_publish.py. Edit the docs, not this file. -->
# Update pod

`PATCH https://delivrie.io/api/pods/:id`

Rename a pod or change its metadata.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The pod's id or client_id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | No | New name. |
| `metadata` | object \| null | No | Merged in; a key set to null is removed. |

## Example request

```bash
curl -X PATCH 'https://delivrie.io/api/pods/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Acme Corporation"
  }'
```

## Response

```json
{
  "object": "pod",
  "id": "a91c…",
  "name": "Acme Corporation"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
