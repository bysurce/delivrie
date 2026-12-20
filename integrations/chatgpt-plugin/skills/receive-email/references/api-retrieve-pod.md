<!-- Generated from https://delivrie.io/docs/api/retrieve-pod by tools/skills_publish.py. Edit the docs, not this file. -->
# Retrieve pod

`GET https://delivrie.io/api/pods/:id`

A pod by id or client_id, with how many inboxes it has.

Access: Needs a full access key..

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
curl -X GET 'https://delivrie.io/api/pods/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "pod",
  "id": "a91c…",
  "name": "Acme Corp",
  "client_id": "cus_123",
  "metadata": {},
  "inbox_count": 3
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
