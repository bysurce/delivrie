<!-- Generated from https://delivrie.io/docs/api/create-pod by tools/skills_publish.py. Edit the docs, not this file. -->
# Create pod

`POST https://delivrie.io/api/pods`

Create a pod. Put inboxes in it with Create inbox { pod }, and give its owner a key limited to it with Create API key { pod }. Creating again with the same client_id returns the same pod.

Access: Needs a full access key.. MCP tool: `create_pod`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | Name, e.g. the customer's name. |
| `client_id` | string | No | Your own id for it, e.g. the customer's id. |
| `metadata` | object | No | Your own keys and values. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/pods' \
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
  "object": "pod",
  "id": "a91c…",
  "name": "Acme Corp",
  "client_id": "cus_123",
  "metadata": {},
  "inbox_count": 0
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 403 | `plan_limit_reached` | Your plan's pod limit (1, 3, 25, 250 or 2,500). |
