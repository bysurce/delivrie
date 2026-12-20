<!-- Generated from https://delivrie.io/docs/skills by tools/skills_publish.py. Edit the docs, not this file. -->
# Agent skills

15 skills that teach Claude Code, Cursor, Codex and other agents to do email work the way an email engineer would, with 831 reference files. What each one does and how to install them.

Skills are playbooks your coding agent follows: when you ask it to add password-reset emails, set up a domain or answer the support inbox, it loads the matching skill and does the job the way an email engineer would, with the right SDK, safe retries, consent rules and checks at the end. Each skill carries the docs pages and API references it needs, so the agent doesn't guess fields or invent endpoints.

There are **15 skills** with **831 files** in all (version 1.3.0). They work best with the [MCP server](/docs/mcp) connected, so the agent can also act on your account: send a test, check a domain, read logs.

## Install

**Claude Code, Cursor or Codex:** install the Delivrie plugin, which brings the skills and the MCP server together. See [Claude Code, Cursor and Codex](/docs/agent-plugins).

**Any agent, with the [CLI](/docs/cli):**

```bash
npx delivrie-cli init            # installs every skill into .claude/skills/ (--dir for another folder)
npx delivrie-cli skills list     # what's installed
npx delivrie-cli skills status   # up to date, update available, or edited by you
npx delivrie-cli skills update   # refreshes them, leaving ones you've edited alone (--force to replace)
```

**By hand:** every skill is published at `https://delivrie.io/skills/<name>/SKILL.md`, with its files listed in [skills/index.json](https://delivrie.io/skills/index.json) (with SHA-256 hashes).

## All skills

| Skill | What it does | Files |
| --- | --- | --- |
| [`delivrie`](#delivrie) | The whole Delivrie email platform in one place - sending, batch and scheduled email, templates, domains, contacts, segments, topics, broadcasts, automations and events, webhooks, receiving and the Inbox, suppressions, API keys and guardrails, logs, metrics, usage and pricing, SDKs, SMTP, the CLI and the MCP server - with the full API reference | 173 |
| [`send-email`](#send-email) | Add transactional email (sign-up, receipts, password resets, notifications) to an app with Delivrie, in any language - the right SDK or SMTP, a verified sender, idempotency keys, safe retries, templates and tests | 69 |
| [`inbox-triage`](#inbox-triage) | Work through a Delivrie Inbox - read new conversations, draft replies for a person to review, label, assign, archive or mark spam, and flag what needs a human | 48 |
| [`receive-email`](#receive-email) | Receive and process inbound email with Delivrie - a receiving address, a verified email.received webhook, fetching the message and attachments, replying in the thread, and letting incoming email safely trigger code or an AI agent (sender checks, security levels, human approval, loop protection) | 56 |
| [`broadcasts`](#broadcasts) | Write, segment and schedule a Delivrie broadcast (newsletter, product update, announcement) and leave it ready for a person to review | 53 |
| [`domain-setup`](#domain-setup) | Add a sending (or receiving) domain to Delivrie and get its DNS records in place at the user's DNS provider, then verify it | 29 |
| [`deliverability-check`](#deliverability-check) | Investigate why Delivrie emails bounce, get blocked, are delayed or land in spam - sending status, metrics, failing emails grouped by provider and reason, suppressions, DNS authentication and content - then explain the cause in plain words and fix what can safely be fixed | 46 |
| [`automations`](#automations) | Build an event-driven Delivrie email journey (welcome series, onboarding, trial ending, abandoned cart, win-back) from a plain-language description - wire the event into the app's code, create the templates and the automation, and test it | 44 |
| [`contacts-sync`](#contacts-sync) | Keep Delivrie contacts in step with an app's users - create and update contacts on sign-up and profile changes, store properties for personalisation and segments, honour unsubscribes in both directions, delete on account deletion, and import an existing list | 29 |
| [`delivrie-cli`](#delivrie-cli) | Use the Delivrie command-line tool in a terminal, scripts and CI/CD - send test emails, check deliveries, verify domains, sync templates from the repo on deploy, manage keys and webhooks, and keep agent skills current | 65 |
| [`email-best-practices`](#email-best-practices) | Make an app's email legal, deliverable and pleasant to receive - consent and compliance (CAN-SPAM, GDPR, CASL, PECR), transactional vs marketing, unsubscribe, authentication, sending patterns, accessibility and localisation | 47 |
| [`email-content`](#email-content) | Write or edit the content of Delivrie email templates and broadcasts (subject, preview text, copy, buttons, images, layout) through the Delivrie MCP server, live in the user's editor, in the team's brand voice | 29 |
| [`email-templates`](#email-templates) | Build email templates in the codebase - hand-written HTML or React Email components - that render well in Gmail, Outlook and Apple Mail, then publish them to Delivrie with the CLI or API and send them by alias | 31 |
| [`email-webhooks`](#email-webhooks) | Receive Delivrie webhooks in an app - delivered, bounced, complained, opened, clicked, received mail, contacts, domains, broadcasts and inbox events - with signature verification, deduplication, fast responses and the right action for each event | 34 |
| [`migrate-from-resend`](#migrate-from-resend) | Move a codebase and account from Resend to Delivrie with the smallest safe change - domain (alongside Resend, without breaking it), API keys, SDK or base URL, webhooks and their headers, contacts/audiences, templates, suppressions, and a zero-downtime cut-over | 78 |

Not sure which one? The `delivrie` skill knows the whole platform and points the agent at the right specialist.

## What each skill does

### delivrie

The whole Delivrie email platform in one place - sending, batch and scheduled email, templates, domains, contacts, segments, topics, broadcasts, automations and events, webhooks, receiving and the Inbox, suppressions, API keys and guardrails, logs, metrics, usage and pricing, SDKs, SMTP, the CLI and the MCP server - with the full API reference.

**Use it when** for any Delivrie question or task, and to find the specialised skill for a job.

**What it walks through:** Start with the right skill, Basics, Reference map, Safety rules for agents, Errors at a glance.

**Inside:** `SKILL.md`, plus 55 docs pages, 117 API endpoint references.

**Try asking:**

- "How do I list everyone a broadcast went to and who clicked?"
- "Set up email for my SaaS: sending, a newsletter and support replies."

Read it: [SKILL.md](https://delivrie.io/skills/delivrie/SKILL.md)

### send-email

Add transactional email (sign-up, receipts, password resets, notifications) to an app with Delivrie, in any language - the right SDK or SMTP, a verified sender, idempotency keys, safe retries, templates and tests.

**Use it when** the user wants their code to send email, or a send is failing.

**What it walks through:** References (read the one you need), 1. Pick the client, 2. The pattern, 3. Rules, 4. Check it, Errors.

**Inside:** `SKILL.md`, plus 21 docs pages, 47 API endpoint references.

**Try asking:**

- "Add a welcome email to this Next.js app when someone signs up."
- "Our receipts sometimes go out twice when the job retries. Fix it."

Read it: [SKILL.md](https://delivrie.io/skills/send-email/SKILL.md)

### inbox-triage

Work through a Delivrie Inbox - read new conversations, draft replies for a person to review, label, assign, archive or mark spam, and flag what needs a human.

**Use it when** the user asks to check, triage, sort or answer their support (or any) inbox in Delivrie.

**What it walks through:** Ground rules, Steps, Replies, Report back.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`reply-playbook`), 7 docs pages, 39 API endpoint references.

**Try asking:**

- "Check the support inbox and answer what you can."
- "Reply to the thread from Ada."

Read it: [SKILL.md](https://delivrie.io/skills/inbox-triage/SKILL.md)

### receive-email

Receive and process inbound email with Delivrie - a receiving address, a verified email.received webhook, fetching the message and attachments, replying in the thread, and letting incoming email safely trigger code or an AI agent (sender checks, security levels, human approval, loop protection).

**Use it when** the user wants their app or agent to act on email people send to it (support@, reply-by-email, email-to-ticket, uploads by email, an agent with its own inbox).

**What it walks through:** Quick start (in order), Security levels, The webhook handler, The job, Loop protection, Reply or forward, Test it.

**Inside:** `SKILL.md`, plus 2 hand-written guides (`agent-pipeline`, `security-levels`), 6 docs pages, 47 API endpoint references.

**Try asking:**

- "Let customers reply to ticket notifications by email."
- "Have our AI agent answer emails sent to agent@in.acme.com."

Read it: [SKILL.md](https://delivrie.io/skills/receive-email/SKILL.md)

### broadcasts

Write, segment and schedule a Delivrie broadcast (newsletter, product update, announcement) and leave it ready for a person to review.

**Use it when** the user wants to email a list of contacts at once, not a one-to-one transactional email.

**What it walks through:** Steps, If it's refused, After it's sent.

**Inside:** `SKILL.md`, plus 3 docs pages, 49 API endpoint references.

**Try asking:**

- "Write our November product update and schedule it for Tuesday 9am my time."
- "Yes, send it now."

Read it: [SKILL.md](https://delivrie.io/skills/broadcasts/SKILL.md)

### domain-setup

Add a sending (or receiving) domain to Delivrie and get its DNS records in place at the user's DNS provider, then verify it.

**Use it when** the user wants to send from their own domain, a domain isn't verifying, or emails fail with a domain-not-verified error.

**What it walks through:** 1. Pick the name, 2. Add it, 3. Put the records in DNS, 4. Verify, 5. Finish.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`providers`), 7 docs pages, 20 API endpoint references.

**Try asking:**

- "Set up mail.acme.com for sending. DNS is on Cloudflare."
- "The domain still says pending after an hour."

Read it: [SKILL.md](https://delivrie.io/skills/domain-setup/SKILL.md)

### deliverability-check

Investigate why Delivrie emails bounce, get blocked, are delayed or land in spam - sending status, metrics, failing emails grouped by provider and reason, suppressions, DNS authentication and content - then explain the cause in plain words and fix what can safely be fixed.

**Use it when** the user says emails aren't arriving, are bouncing, go to spam, are delayed, or sending was paused.

**What it walks through:** The limits that matter, Steps.

**Inside:** `SKILL.md`, plus 2 hand-written guides (`bounce-reasons`, `provider-notes`), 6 docs pages, 37 API endpoint references.

**Try asking:**

- "Emails to Outlook keep bouncing this week. Fix what you can."
- "Sending is paused. Turn it back on."

Read it: [SKILL.md](https://delivrie.io/skills/deliverability-check/SKILL.md)

### automations

Build an event-driven Delivrie email journey (welcome series, onboarding, trial ending, abandoned cart, win-back) from a plain-language description - wire the event into the app's code, create the templates and the automation, and test it.

**Use it when** the user wants emails sent automatically over time after something happens.

**What it walks through:** 1. Turn the request into a plan, 2. The event in the app, 3. Templates, 4. Create it, 5. Test, then publish, Report.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`journeys`), 3 docs pages, 39 API endpoint references.

**Try asking:**

- "When someone starts a trial, email them 3 days before it ends."
- "Publish the welcome series and test it."

Read it: [SKILL.md](https://delivrie.io/skills/automations/SKILL.md)

### contacts-sync

Keep Delivrie contacts in step with an app's users - create and update contacts on sign-up and profile changes, store properties for personalisation and segments, honour unsubscribes in both directions, delete on account deletion, and import an existing list.

**Use it when** the user wants their users or customers available for broadcasts, segments or automations.

**What it walks through:** 1. Decide what to sync, 2. Write-through from the app, 3. Unsubscribes both ways, 4. Backfill an existing list, 5. Check it.

**Inside:** `SKILL.md`, plus 2 docs pages, 26 API endpoint references.

**Try asking:**

- "Sync our users to Delivrie so we can send newsletters."
- "Import this CSV of 20,000 leads we bought."

Read it: [SKILL.md](https://delivrie.io/skills/contacts-sync/SKILL.md)

### delivrie-cli

Use the Delivrie command-line tool in a terminal, scripts and CI/CD - send test emails, check deliveries, verify domains, sync templates from the repo on deploy, manage keys and webhooks, and keep agent skills current.

**Use it when** the user wants to do something with Delivrie from the shell or automate it in a pipeline.

**What it walks through:** Sign in, Everyday commands, Scripting, CI: publish templates on deploy, Rules.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`ci-recipes`), 2 docs pages, 61 API endpoint references.

**Try asking:**

- "Add a smoke test after deploy that checks email works."
- "Delete all our old webhooks with the CLI."

Read it: [SKILL.md](https://delivrie.io/skills/delivrie-cli/SKILL.md)

### email-best-practices

Make an app's email legal, deliverable and pleasant to receive - consent and compliance (CAN-SPAM, GDPR, CASL, PECR), transactional vs marketing, unsubscribe, authentication, sending patterns, accessibility and localisation.

**Use it when** designing or reviewing how an app emails people, or when the user asks "is this allowed" or "best practice" questions about email.

**What it walks through:** 1. Transactional or marketing?, 2. Consent for marketing, 3. Unsubscribe, 4. Authentication and reputation, 5. Sending from code, 6. Content people can read, 7. Data and privacy, Reviewing an app.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`compliance`), 5 docs pages, 40 API endpoint references.

**Try asking:**

- "Review how our app emails people."
- "Can we email our Canadian customers about a new product?"

Read it: [SKILL.md](https://delivrie.io/skills/email-best-practices/SKILL.md)

### email-content

Write or edit the content of Delivrie email templates and broadcasts (subject, preview text, copy, buttons, images, layout) through the Delivrie MCP server, live in the user's editor, in the team's brand voice.

**Use it when** the user asks to write, improve, shorten, translate or restyle an email that lives in Delivrie.

**What it walks through:** 1. Find it, 2. Read it, 3. Change it in small steps, 4. Writing rules, 5. Finish.

**Inside:** `SKILL.md`, plus 3 docs pages, 25 API endpoint references.

**Try asking:**

- "Make the welcome template shorter and friendlier."
- "Add our Black Friday prices to the receipt template."

Read it: [SKILL.md](https://delivrie.io/skills/email-content/SKILL.md)

### email-templates

Build email templates in the codebase - hand-written HTML or React Email components - that render well in Gmail, Outlook and Apple Mail, then publish them to Delivrie with the CLI or API and send them by alias.

**Use it when** the user wants email templates kept in their repo, designed in code, or converted from another provider.

**What it walks through:** A. HTML templates published to Delivrie, B. React Email, Rules for HTML that works everywhere, Converting from another provider.

**Inside:** `SKILL.md`, plus 1 hand-written guide (`html-email`), 5 docs pages, 24 API endpoint references.

**Try asking:**

- "Move our order-shipped email into the repo and publish it from CI."
- "Make the welcome email a React Email component."

Read it: [SKILL.md](https://delivrie.io/skills/email-templates/SKILL.md)

### email-webhooks

Receive Delivrie webhooks in an app - delivered, bounced, complained, opened, clicked, received mail, contacts, domains, broadcasts and inbox events - with signature verification, deduplication, fast responses and the right action for each event.

**Use it when** the user wants their app to react to email events or keep its own records in step with Delivrie.

**What it walks through:** 1. The endpoint, 2. Create it, 3. What to do with each event, 4. Reliability.

**Inside:** `SKILL.md`, plus 6 docs pages, 27 API endpoint references.

**Try asking:**

- "Mark users' emails as bad when they bounce."
- "Our webhook keeps getting retried."

Read it: [SKILL.md](https://delivrie.io/skills/email-webhooks/SKILL.md)

### migrate-from-resend

Move a codebase and account from Resend to Delivrie with the smallest safe change - domain (alongside Resend, without breaking it), API keys, SDK or base URL, webhooks and their headers, contacts/audiences, templates, suppressions, and a zero-downtime cut-over.

**Use it when** the user wants to switch email providers from Resend.

**What it walks through:** 0. Inventory first (don't change anything yet), 1. Domain, alongside Resend, 2. Key, 3. Point the code at Delivrie (pick one), 4. Webhooks, 5. Data, 6. Cut-over checklist.

**Inside:** `SKILL.md`, plus 3 docs pages, 74 API endpoint references.

**Try asking:**

- "Switch us from Resend to Delivrie."
- "We use attachments with path URLs. Will that work?"

Read it: [SKILL.md](https://delivrie.io/skills/migrate-from-resend/SKILL.md)

## How they're checked

Every build checks that each skill names only real MCP tools, real CLI commands and reference files that exist. Each skill also has test scenarios (prompts with what a good answer must do and which tools it may and may not call), in [evals.json](https://github.com/bysurce/delivrie/blob/main/integrations/agent-plugin/evals/evals.json). The prompts above come from those scenarios.

## Ask about a skill

Ask the docs AI (the **Ask AI** button at the top of the docs), or open a skill's `SKILL.md` and read it: they're plain Markdown, written for people as much as for agents.
