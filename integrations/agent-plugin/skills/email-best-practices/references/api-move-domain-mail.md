<!-- Generated from https://delivrie.io/docs/api/move-domain-mail by tools/skills_publish.py. Edit the docs, not this file. -->
# Move all mail to Delivrie

`POST https://delivrie.io/api/domains/:id/receiving/move`

For a domain whose mail goes to another provider (Zoho, Google Workspace…): start moving all of its mail to Delivrie, check the DNS now, or go back to receiving on in.<domain>. Delivrie checks DNS on its own every few minutes and emails your admins at each stage.

Access: Needs a full access key..

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The domain id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `action` | string | Yes | start, check or cancel. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/domains/4ef9a417/receiving/move' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "action": "start"
  }'
```

## Response

```json
{
  "object": "domain",
  "id": "d_1…",
  "name": "acme.com",
  "receiving_subdomain": null,
  "receiving_move": {
    "status": "waiting",
    "provider": "Zoho Mail",
    "servers": [
      "mx.zoho.com",
      "mx2.zoho.com"
    ],
    "started_at": "2026-12-06T12:00:00Z"
  }
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
