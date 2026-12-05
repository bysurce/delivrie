<!-- Generated from https://delivrie.io/docs/api/list-topics by tools/skills_publish.py. Edit the docs, not this file. -->
# List topics

`GET https://delivrie.io/api/topics`

Topics people can opt out of on the unsubscribe page.

Access: Needs a full access key.. MCP tool: `list_topics`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/topics' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "id": "tp_1…",
      "name": "Product updates",
      "default_subscription": "opt_in"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
