<!-- Generated from https://delivrie.io/docs/api/delete-sub-account by tools/skills_publish.py. Edit the docs, not this file. -->
# Delete sub-account

`DELETE https://delivrie.io/api/sub-accounts/:id`

Delete it and everything in it. Remove its domains first.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | Its id or your client_id. |

## Example request

```bash
curl -X DELETE 'https://delivrie.io/api/sub-accounts/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "sub_account",
  "id": "5f0c…",
  "deleted": true
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 409 | `sub_account_not_empty` | It still has domains. |
