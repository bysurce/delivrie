<!-- Generated from https://delivrie.io/docs/agent-plugins by tools/skills_publish.py. Edit the docs, not this file. -->
# Claude Code, Cursor and Codex

Install the Delivrie plugin in Claude Code, Cursor or Codex to add email to your app with the right SDK, and to send test emails, check domains and logs, and edit templates from your coding agent.

The Delivrie plugin gives your coding agent two things:

- **Skills**, playbooks it follows so it does the job the way an email engineer would (table below).
- **Delivrie's [MCP server](/docs/mcp)**, so it can work with your account: send a test email and confirm delivery, list domains and their DNS status, read logs, create webhooks, and edit templates and broadcasts live in the Delivrie editor.

| Skill | What it does |
| --- | --- |
| `delivrie` | The whole platform in one place, with every docs page and every endpoint as reference, and which skill to use for a job |
| `send-email` | Adds transactional email to your code: the right SDK, the key in `DELIVRIE_API_KEY`, a verified sender, idempotency keys and safe retries |
| `inbox-triage` | Reads new threads, drafts replies for you to review and flags what needs a human. It never sends without you |
| `broadcasts` | Writes, segments and schedules a broadcast, and leaves it for your review |
| `domain-setup` | Adds a domain and its DNS records at your provider, then verifies it |
| `deliverability-check` | Finds bounces, blocks and spam signals, explains why and fixes what's safe |
| `automations` | Builds an event-driven journey from plain words: the event in your code, the templates and the automation |
| `email-templates` | Keeps templates in your repo, as HTML or React Email, and publishes them with the CLI |
| `receive-email` | Sets up an inbound address and a webhook handler that treats incoming mail as untrusted, so email can safely trigger your code or agent |
| `contacts-sync` | Keeps contacts in step with your users: properties, segments, unsubscribes both ways, deletion and imports |
| `email-best-practices` | Consent and compliance (GDPR, CAN-SPAM, CASL), transactional vs marketing, unsubscribe, authentication, accessibility |
| `delivrie-cli` | Uses the CLI in your terminal, scripts and CI, including publishing templates on deploy |
| `email-content` | Edits templates and broadcasts live in the Delivrie editor |
| `email-webhooks` | Receives and verifies Delivrie webhooks |
| `migrate-from-resend` | Moves a codebase from Resend to Delivrie |

What each skill covers, what's inside it and prompts to try: [Agent skills](/docs/skills).

## Claude Code

```text
/plugin marketplace add bysurce/delivrie
/plugin install delivrie@delivrie
```

Then try `/delivrie-setup`, or ask "add a welcome email to this app with Delivrie".

## Cursor

Open **Settings → Plugins**, add the marketplace `bysurce/delivrie` and install **delivrie**. It also adds a `delivrie` rule that applies to your mail and webhook code.

## Codex

```bash
codex plugin marketplace add bysurce/delivrie
```

Then enable **Delivrie** in `/plugins`. In ChatGPT, use the [Delivrie app](/docs/mcp) instead.

Each skill is a playbook with requirements, steps, rules and a table of common mistakes, plus reference files the agent reads only when it needs them (24 to 146 per skill): the relevant Delivrie docs and API endpoint pages, SDK guides for every language, and guides such as security levels for inbound mail, bounce codes, DNS providers and compliance by region.

## Skills without the plugin

Install the skills into any project with the [CLI](/docs/cli):

```bash
npx delivrie-cli init            # installs them into .claude/skills/
npx delivrie-cli skills status   # up to date, update available, or edited by you
npx delivrie-cli skills update   # refreshes them, leaving ones you've edited alone (--force to replace)
```

Use `--dir` for another agent's skills folder. The skills are published at [delivrie.io/skills/index.json](https://delivrie.io/skills/index.json). Connect the [MCP server](/docs/mcp) too, so they can work with your account.

## Signing in

The first time the agent calls a Delivrie tool, your browser opens Delivrie's sign-in. Choose the team and what the agent may do: **send**, **read** and **manage**. Leave out **manage** if it should only send test emails and read logs. Revoke access any time in [Settings → Connected apps](https://delivrie.io/settings/connected-apps).

The plugin's source is in [integrations/agent-plugin](https://github.com/bysurce/delivrie/tree/main/integrations/agent-plugin).
