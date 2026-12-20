<!-- Generated from https://delivrie.io/docs/api/update-sub-account by tools/skills_publish.py. Edit the docs, not this file. -->
# Update sub-account

`PATCH https://delivrie.io/api/sub-accounts/:id`

Rename it, change its metadata, or close it (its keys stop working and it can't send; data stays) and reopen it.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | Its id or your client_id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | No | New name. |
| `metadata` | object \| null | No | Merged in; a key set to null is removed. |
| `status` | string | No | closed or active. |

## Example request

```bash
curl -X PATCH 'https://delivrie.io/api/sub-accounts/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "status": "closed"
  }'
```

## Response

```json
{
  "object": "sub_account",
  "id": "5f0c…",
  "status": "closed"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
