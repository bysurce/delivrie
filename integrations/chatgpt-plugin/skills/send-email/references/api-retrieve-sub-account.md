<!-- Generated from https://delivrie.io/docs/api/retrieve-sub-account by tools/skills_publish.py. Edit the docs, not this file. -->
# Retrieve sub-account

`GET https://delivrie.io/api/sub-accounts/:id`

One sub-account with this month's emails, and how many domains and inboxes it has.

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
curl -X GET 'https://delivrie.io/api/sub-accounts/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "sub_account",
  "id": "5f0c…",
  "name": "Acme Corp",
  "status": "active",
  "usage": {
    "emails_this_month": 1204,
    "domains": 1,
    "inboxes": 3
  }
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
