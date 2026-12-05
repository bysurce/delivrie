# Delivrie plugin for Claude Code, Cursor and Codex

Adds Delivrie to your coding agent:

- **MCP server** (`https://delivrie.io/api/mcp`, OAuth): send test emails, check domains and delivery logs, manage contacts and webhooks, and edit templates and broadcasts live in the Delivrie editor.
- **Skills** (playbooks your agent follows):
  - `send-email`: transactional email from templates, with retries and idempotency
  - `inbox-triage`: read new threads, draft replies and flag what needs a human
  - `broadcasts`: write, segment and schedule a broadcast for review
  - `domain-setup`: add a domain and configure DNS at your provider
  - `deliverability-check`: find bounces, blocks and spam signals and explain why
  - `automations`: build an event-driven journey from plain words
  - `email-templates`: templates in your repo (HTML or React Email), published with the CLI
  - `receive-email`: inbound email that safely triggers your code or agent
  - `contacts-sync`: keep contacts in step with your users, unsubscribes both ways
  - `email-best-practices`: consent and compliance (GDPR, CAN-SPAM, CASL), unsubscribe, authentication, accessibility
  - `delivrie-cli`: the CLI in your terminal, scripts and CI
  - also `email-content` (live template edits), `email-webhooks` and `migrate-from-resend`
- **Cursor rule** `delivrie` and the **`/delivrie-setup`** command.

## Install

**Claude Code**

```text
/plugin marketplace add bysurce/delivrie
/plugin install delivrie@delivrie
```

**Cursor**: Settings → Plugins → Add marketplace → `bysurce/delivrie`, then install **delivrie**.

**Codex**: add the marketplace with `codex plugin marketplace add bysurce/delivrie`, then enable `delivrie` in `/plugins`.

The first time the agent uses a Delivrie tool, you sign in to Delivrie and choose the team and what it may do (read, send, manage).

The same folder carries each tool's manifest: `.claude-plugin/plugin.json` (Claude Code), `.cursor-plugin/plugin.json` (Cursor) and `plugin.json` (Codex and other Agent Plugins hosts). The marketplaces are at the repository root.

## Without the plugin

Any agent that reads skills from your project can use them: `npx delivrie-cli init` installs them into `.claude/skills/`, and `delivrie skills status` tells you when they're out of date (`delivrie skills update` refreshes them). They're also published at https://delivrie.io/skills/index.json.
