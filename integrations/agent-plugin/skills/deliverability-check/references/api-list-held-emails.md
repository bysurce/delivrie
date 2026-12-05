<!-- Generated from https://delivrie.io/docs/api/list-held-emails by tools/skills_publish.py. Edit the docs, not this file. -->
# List held emails

`GET https://delivrie.io/api/emails/held`

Emails waiting for approval (a key's approval_over) or for sending to resume. A person approves or discards them in the dashboard.

Access: Needs a full access key.. MCP tool: `list_held_emails`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Example request

```bash
curl -X GET 'https://delivrie.io/api/emails/held' \
  -H 'Authorization: Bearer dlv_live_••••'
```

## Response

```json
{
  "object": "list",
  "data": [
    {
      "object": "email",
      "id": "4ef3…",
      "to": [
        "ada@example.com"
      ],
      "subject": "Spring sale",
      "status": "held",
      "held_reason": "approval",
      "recipients": 240,
      "api_key": "Support agent (dlv_a1b2…)"
    }
  ]
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 401 | `missing_api_key` | No Authorization header was sent. |
| 404 | `not_found` | Nothing with that id on this team. |
