# Delivrie pricing

Prices in US dollars, before tax. Updated 2026-12-05. Machine-readable: https://delivrie.io/pricing.json

## Plans

| | Basic | Starter | Pro | Scale |
| --- | --- | --- | --- | --- |
| Price | $4 a month ($40 a year) | $10 a month ($100 a year) | $20 a month ($200 a year) | $80 a month ($800 a year) |
| Emails a month | 8,000 | 20,000 | 60,000 | 100,000 |
| Daily limit | None | None | None | None |
| Extra emails, per 1,000 | $0.45 | $0.45 | $0.45 | $0.40 |
| Custom domains | 1 | 12 | 250 | 1,000 |
| Team members | 1 | 5 | 5 | Unlimited |
| Webhook endpoints | 1 | 10 | 10 | Unlimited |
| Contacts included | 2,500 | 5,000 | 10,000 | 25,000 |
| Inboxes | 10 | 50 | 500 | 5,000 |
| Pods (groups of inboxes) | 3 | 25 | 250 | 2,500 |
| Emails a day per agents.delivrie.io address | 500 | 1,000 | 2,500 | 10,000 |
| AI writing requests a month | 100 | 300 | 1,000 | 3,000 |
| Brand kit | No | Yes | Yes | Yes |
| Dedicated IP | No | No | No | On request |
| Support | Email | Email | Email | Priority |

**Enterprise:** Over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact. Talk to sales: https://delivrie.io/contact-sales

Yearly billing gives 2 months free.

## Your first month is free

New workspaces get their first month free, with no card: up to 4,000 emails to anyone from your own domain, 500 a day. After that, test free with up to 4,000 test emails a month (133 a day) to your own team and the test addresses, and choose a plan when you send to real users.

## Pay as you go

- Extra emails: emails keep sending past your plan, billed per 1,000 at the end of the month ($0.45, or $0.40 on Scale). Set a spending cap any time.
- Credits: top up without changing plans, from $5 for 8,300 emails. Credits never expire.
- Agent sends: emails your agents send count like any other email. Big sends wait for a person to approve.

## Broadcasts and contacts

Every plan includes contacts for newsletters and announcements: Basic 2,500, Starter 5,000, Pro 10,000 and Scale 25,000. Need more? Add-ons add contacts on top of your plan. From 1 January 2027, each email a broadcast sends counts toward your monthly emails. When a team reaches its contact limit, new contacts and imports are refused until it adds contacts or upgrades; existing contacts and broadcasts keep working. Sending from your code needs no contacts.

- **Growth**: $20 a month ($200 a year), adds 5,000 contacts
- **Pro marketing**: $40 a month ($400 a year), adds 10,000 contacts, then $3.50 per extra 1,000, with no cap

Example: Pro with 30,000 contacts is $20 + Pro marketing $40 (20,000 contacts in all) + 10 × $3.50 = $95 a month.

## Every plan includes

- REST API, SMTP relay and SDKs
- Batch and scheduled sends
- Spending cap
- Claude Code plugin and skills
- MCP server
- Per-key limits, expiry and recipient rules
- Approvals for big sends
- AI activity with Undo
- Inbox with agent-drafted replies
- Instant agent addresses on agents.delivrie.io
- Inbox- and pod-scoped API keys
- Allow and block lists per inbox
- IMAP and SMTP access to inboxes
- Live events over WebSocket
- Templates and visual editor
- AI writing in your brand voice
- HTML import with checks
- Header blocks and designed templates
- Automations
- Unlimited broadcasts
- Audit log (30 days)
- Two-factor sign-in

## For agents

Every plan can give each agent its own address in one call (`create_inbox` with no address gives name@agents.delivrie.io, no DNS), plus a key that only reaches that inbox or a pod of inboxes, allow and block lists, IMAP and SMTP access, and live events over a WebSocket. Inboxes: Basic 10, Starter 50, Pro 500, Scale 5,000 (free sandbox 3). Each agents.delivrie.io address sends up to 500 (Basic), 1,000 (Starter), 2,500 (Pro) or 10,000 (Scale) emails a day; your own domains have no daily limit.

The Delivrie MCP server has `get_pricing` (this data) and `recommend_plan` (compares plans against your last 30 days of sending). Upgrades always wait for a person to confirm.
