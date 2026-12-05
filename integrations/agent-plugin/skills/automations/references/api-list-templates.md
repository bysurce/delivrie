<!-- Generated from https://delivrie.io/docs/api/list-templates by tools/skills_publish.py. Edit the docs, not this file. -->
# List templates

`GET https://delivrie.io/api/templates`

List templates.

Access: Needs a full access key.. MCP tool: `list_templates`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/templates' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "id": "t_2…",
      "name": "Order confirmation",
      "alias": "order-confirmation",
      "status": "published"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
