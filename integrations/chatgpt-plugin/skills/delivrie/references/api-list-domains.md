<!-- Generated from https://delivrie.io/docs/api/list-domains by tools/skills_publish.py. Edit the docs, not this file. -->
# List domains

`GET https://delivrie.io/api/domains`

List the team's domains.

Access: Needs a full access key.. MCP tool: `list_domains`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/domains' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "id": "d91e…",
      "name": "mail.acme.com",
      "status": "verified"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
