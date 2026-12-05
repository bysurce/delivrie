<!-- Generated from https://delivrie.io/docs/api/delete-contact by tools/skills_publish.py. Edit the docs, not this file. -->
# Delete contact

`DELETE https://delivrie.io/api/contacts/:id`

Delete a contact.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | Contact id or email address. |

## Example request

```bash
curl -X DELETE 'https://delivrie.io/api/contacts/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "contact",
  "id": "c_12…",
  "deleted": true
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
