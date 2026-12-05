<!-- Generated from https://delivrie.io/docs/api/create-sub-account-key by tools/skills_publish.py. Edit the docs, not this file. -->
# Create sub-account key

`POST https://delivrie.io/api/sub-accounts/:id/api-keys`

A new full access key for a sub-account, shown once.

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
| `name` | string | No | A name for the key. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/sub-accounts/4ef9a417/api-keys' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "api_key",
  "id": "9b1e…",
  "token": "dlv_…",
  "sub_account_id": "5f0c…"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
