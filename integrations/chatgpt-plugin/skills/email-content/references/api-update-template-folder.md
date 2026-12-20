<!-- Generated from https://delivrie.io/docs/api/update-template-folder by tools/skills_publish.py. Edit the docs, not this file. -->
# Rename template folder

`PATCH https://delivrie.io/api/template-folders/:id`

Rename a folder. :id can be its current name.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The folder id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | New name. |

## Example request

```bash
curl -X PATCH 'https://delivrie.io/api/template-folders/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Welcome series"
  }'
```

## Response

```json
{
  "object": "template_folder",
  "id": "f_1…",
  "name": "Welcome series"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
