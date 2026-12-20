<!-- Generated from https://delivrie.io/docs/api/extract-email by tools/skills_publish.py. Edit the docs, not this file. -->
# Extract data

`POST https://delivrie.io/api/emails/:id/extract`

Structured data from one email. Pass fields (name → what it is) or a JSON Schema; values the email doesn't contain come back null. Counts toward the monthly AI allowance.

Access: Needs a full access key.. MCP tool: `extract_email_data`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | The email's id. |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `fields` | object \| array | No | { name: description }, or [{ name, type, description }] with type string, number, integer, boolean, date or array. |
| `schema` | object | No | A JSON Schema (type object) instead of fields. |
| `instructions` | string | No | Extra guidance. |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/emails/4ef9a417/extract' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "fields": {
      "order_id": "The order number",
      "total": "Order total with currency"
    }
  }'
```

## Response

```json
{
  "object": "extraction",
  "email_id": "4b1a…",
  "data": {
    "order_id": "KR-20931",
    "total": "$84.00"
  }
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 429 | `ai_limit_reached` | The plan's monthly allowance of AI extractions and label checks is used up. |
