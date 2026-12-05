<!-- Generated from https://delivrie.io/docs/api/list-sub-accounts by tools/skills_publish.py. Edit the docs, not this file. -->
# List sub-accounts

`GET https://delivrie.io/api/sub-accounts`

Your customers' accounts. Send Delivrie-Account: <id or client_id> with your key to act inside one.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `client_id` | string | No | Find one by your own id. |
| `status` | string | No | active to leave out closed ones. |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/sub-accounts' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "sub_account",
      "id": "5f0c…",
      "name": "Acme Corp",
      "client_id": "cus_123",
      "metadata": {},
      "plan": "pro",
      "status": "active"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
