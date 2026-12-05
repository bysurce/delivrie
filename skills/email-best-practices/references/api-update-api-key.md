<!-- Generated from https://delivrie.io/docs/api/update-api-key by tools/skills_publish.py. Edit the docs, not this file. -->
# Update API key

`PATCH https://delivrie.io/api/api-keys/:id`

Rename a key, or change its guardrails. Its token, access and domain don't change. Changing guardrails needs a person signed in to the dashboard (403 approval_required for API keys and connected apps).

Access: Needs a full access key.. MCP tool: `update_api_key`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The API key id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | No | The new name, up to 100 characters. |
| `daily_limit` | number | No | Most emails a day, or null for no limit. |
| `monthly_limit` | number | No | Most emails a month, or null. |
| `recipient_rule` | string | No | any, contacts or domains. |
| `recipient_domains` | string[] | No | Allowed domains for recipient_rule domains. |
| `approval_over` | number | No | Hold sends to more recipients than this, or null. |
| `expires_at` | string | No | When the key stops working, or null. |

## Example request

```bash
curl -X PATCH 'https://delivrie.io/api/api-keys/4ef9a417' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Production (web)"
  }'
```

## Response

```json
{
  "object": "api_key",
  "id": "k_3…",
  "name": "Production (web)",
  "prefix": "dlv_8xQ2",
  "permission": "sending"
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
