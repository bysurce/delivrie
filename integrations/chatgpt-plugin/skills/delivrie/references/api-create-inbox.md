<!-- Generated from https://delivrie.io/docs/api/create-inbox by tools/skills_publish.py. Edit the docs, not this file. -->
# Create inbox

`POST https://delivrie.io/api/inboxes`

Create an inbox. Leave out address and it gets an instant address on agents.delivrie.io, receiving straight away with no DNS: pass username for name@agents.delivrie.io, or nothing for a random one. Or pass an address on one of your receiving domains. Mail to the address lands in the inbox.

Access: Needs a full access key, or a key limited to a pod (the inbox goes in its pod).. MCP tool: `create_inbox`.

## Headers

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `Authorization` | string | Yes | Bearer dlv_your_key |

## Body

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `address` | string | No | An address on one of your receiving domains, e.g. support@in.acme.com. Leave out for an agents.delivrie.io address. |
| `username` | string | No | For agents.delivrie.io: the part before the @ (3 to 40 lowercase letters, numbers, . _ -). Leave out for a random one. |
| `name` | string | No | Name in Delivrie. Defaults to the address's local part. |
| `display_name` | string | No | Sender name on emails from the address when none is given. |
| `description` | string | No | What the inbox is for. |
| `signature` | object | No | { text, html }: added to every email and reply sent from the address. |
| `metadata` | object | No | Your own keys and values (up to 256). |
| `client_id` | string | No | Your own id. Creating again with it returns the same inbox. |
| `pod` | string | No | A pod's id or client_id to put the inbox in. |
| `send_rules` | object | No | { allow, block } (lists of addresses or domains): who it may email. Addresses or domains. |
| `receive_rules` | object | No | { allow, block } (lists of addresses or domains): whose mail it accepts; others go to Spam. |
| `deactivate_at` | string | No | ISO 8601: deactivate the inbox then. |
| `agent` | object | No | The inbox agent (see Update inbox). |

## Example request

```bash
curl -X POST 'https://delivrie.io/api/inboxes' \
  -H 'Authorization: Bearer dlv_live_••••' \
  -H 'Content-Type: application/json' \
  -d '{
    "username": "research-bot",
    "display_name": "Research bot",
    "pod": "cus_123",
    "client_id": "research-bot-cus_123"
  }'
```

## Response

```json
{
  "object": "inbox",
  "id": "632f…",
  "name": "Research bot",
  "address": "research-bot@agents.delivrie.io",
  "display_name": "Research bot",
  "pod_id": "a91c…",
  "status": "active",
  "signature": {
    "text": null,
    "html": null
  },
  "metadata": {},
  "send_rules": {
    "allow": [],
    "block": []
  },
  "receive_rules": {
    "allow": [],
    "block": []
  },
  "agent": {
    "enabled": false
  }
}
```

## Errors

| Status | Name | When |
| --- | --- | --- |
| 409 | `address_taken` | That agents.delivrie.io username is taken or reserved. |
| 403 | `plan_limit_reached` | Your plan's inbox limit. |
| 403 | `restricted_api_key` | A key limited to one inbox can't create inboxes. |
| 422 | `validation_error` | The address isn't on a domain with receiving turned on, or a field is invalid. |
| 503 | `agent_domain_unavailable` | Instant addresses are briefly unavailable. |
