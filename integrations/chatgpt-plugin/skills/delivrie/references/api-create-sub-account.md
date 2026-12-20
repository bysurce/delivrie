<!-- Generated from https://delivrie.io/docs/api/create-sub-account by tools/skills_publish.py. Edit the docs, not this file. -->
# Create sub-account

`POST https://delivrie.io/api/sub-accounts`

A separate account for one of your customers, on your plan. Creating again with the same client_id returns the same one. The response includes a full access key for it, shown once.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | Name, e.g. your customer's name. |
| `client_id` | string | No | Your own id for it. |
| `metadata` | object | No | Your own keys and values. |
| `create_api_key` | boolean | No | Set false to skip creating its key. Default: `true`. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/sub-accounts' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Acme Corp",
    "client_id": "cus_123"
  }'
```

## Response

```json
{
  "object": "sub_account",
  "id": "5f0c…",
  "name": "Acme Corp",
  "client_id": "cus_123",
  "status": "active",
  "api_key": {
    "id": "9b1e…",
    "token": "dlv_…"
  }
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 403 | `plan_limit_reached` | Sub-accounts are on Starter (3), Pro (25), Scale (250) and Enterprise (unlimited). |
