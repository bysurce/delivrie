<!-- Generated from https://delivrie.io/docs/api/list-template-folders by tools/skills_publish.py. Edit the docs, not this file. -->
# List template folders

`GET https://delivrie.io/api/template-folders`

Your template folders, by name, with how many templates each holds.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/template-folders' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "template_folder",
      "id": "f_1…",
      "name": "Onboarding",
      "templates": 4,
      "created_at": "2026-12-06T09:00:00Z"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
