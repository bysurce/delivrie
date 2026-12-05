<!-- Generated from https://delivrie.io/docs/audit-logs by tools/skills_publish.py. Edit the docs, not this file. -->
# Audit logs

See who changed what in your Delivrie team and when: sign-ins, members, API keys, domains, webhooks, single sign-on, connected apps, billing and content. Every plan; Enterprise keeps the full history.

The audit log records who changed what in your team, and when. Every plan includes it:

| Plan | History | CSV export |
| --- | --- | --- |
| Free, Starter, Pro, Scale | The last 30 days | No |
| Enterprise | Everything since the team was created | Yes, for security reviews |

Delivrie records activity for every team, so the full history is there as soon as you upgrade. Team admins open it from **Settings → Audit log**. Entries can't be edited or deleted, by you or by us through the dashboard.

## What's recorded

| Area | Examples |
| --- | --- |
| Sign-ins | Every sign-in to the dashboard, with the method (password, code, Google, GitHub, SSO) |
| Members and access | Members added or removed, role changes, invites sent or revoked, single sign-on changes, apps connected or disconnected |
| API keys | Keys created, renamed or deleted, and guardrail changes (never the key itself) |
| Sending | Sending paused or resumed, held emails approved or discarded |
| Domains | Domains added or removed, settings changed, DNS checks, Cloudflare setup |
| Webhooks | Endpoints added, changed or deleted, test events |
| Billing | Plan changes, cancellations, spending cap, auto top-up and billing details |
| Content and sending | Templates published or deleted, broadcasts sent or scheduled, automations published or paused, suppressions removed, contacts deleted |

Each entry shows:

- **Who** did it: a person, an API key, a connected app, or the system (for changes the payment provider confirmed). When an AI assistant made the change, it shows the assistant's name and logo, like Claude, ChatGPT or Cursor.
- **What** changed.
- The **target**, for example the domain name.
- The IP address, when the change came through the API.

Sending email isn't a change to your account, so individual sends aren't in the audit log; they're in [Logs](https://delivrie.io/logs) and on each email's page. Only the names of the fields that changed are recorded, never secrets or message content.

## AI activity

**AI activity**, in the sidebar under Insights, shows only changes made by AI assistants: apps connected over [MCP](/docs/mcp) (Claude, ChatGPT, Cursor and others), and API keys whose requests came from an AI client. Each entry names the assistant and how it connected. Emails an agent sent aren't account changes, so they're in [Logs](https://delivrie.io/logs), filtered by the agent's key.

## With the API

`GET /audit-logs` returns the newest entries first.

```bash
curl "https://delivrie.io/api/audit-logs?limit=50&action=api_key." \
  -H "Authorization: Bearer $DELIVRIE_API_KEY"
```

| Query | Description |
| --- | --- |
| `limit` | 1 to 200, default 50 |
| `before` | An entry `id`: returns older entries (for paging) |
| `action` | Only actions starting with this, e.g. `domain.` or `billing.plan_changed` |
| `actor` | Only entries by this user id or API key id |

Each entry has an `ai` field with the assistant's name (`"Claude"`, `"ChatGPT"`…) when an AI made the change, otherwise `null`. On plans other than Enterprise the response includes `"history_days": 30`, and only entries from the last 30 days are returned.

```json
{
  "object": "list",
  "has_more": true,
  "data": [
    {
      "object": "audit_log",
      "id": "1842",
      "created_at": "2026-11-23T14:02:11.000Z",
      "actor_type": "user",
      "actor_label": "ada@acme.com",
      "action": "api_key.created",
      "target_type": "api_key",
      "target_label": "Production",
      "metadata": { "permission": "sending", "prefix": "dlv_7Hk2" },
      "ip": "102.89.34.10",
      "user_agent": "Dashboard"
    }
  ]
}
```

Teams on other plans get `403 plan_required`. The endpoint needs a full-access API key.
