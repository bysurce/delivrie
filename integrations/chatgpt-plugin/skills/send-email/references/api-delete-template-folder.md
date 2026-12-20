<!-- Generated from https://delivrie.io/docs/api/delete-template-folder by tools/skills_publish.py. Edit the docs, not this file. -->
# Delete template folder

`DELETE https://delivrie.io/api/template-folders/:id`

Delete a folder. Its templates aren't deleted: they move out of it.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The folder id. |

## Example request

```bash
curl -X DELETE 'https://delivrie.io/api/template-folders/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "template_folder",
  "id": "f_1…",
  "deleted": true
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
