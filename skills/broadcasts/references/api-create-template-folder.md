<!-- Generated from https://delivrie.io/docs/api/create-template-folder by tools/skills_publish.py. Edit the docs, not this file. -->
# Create template folder

`POST https://delivrie.io/api/template-folders`

Make a folder. Names are unique in your account.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | Folder name, up to 60 characters. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/template-folders' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Onboarding"
  }'
```

## Response

```json
{
  "object": "template_folder",
  "id": "f_1…",
  "name": "Onboarding",
  "templates": 0
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
