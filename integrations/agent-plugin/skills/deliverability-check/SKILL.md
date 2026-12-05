---
name: deliverability-check
description: Investigate why Delivrie emails bounce, get blocked or land in spam - read metrics, recent emails, suppressions and domain records, explain the cause in plain words and fix what can safely be fixed. Use when the user says emails aren't arriving, are bouncing, are going to spam, or sending was paused.
---
# Check deliverability

Needs the Delivrie MCP tools (`read`; `manage` for suppressions). Docs: https://delivrie.io/docs/deliverability.md

## 1. Is sending paused?

`get_sending_status`. If paused, say why it matters first: Delivrie pauses the whole account when, over 7 days, **bounces pass 4%** (after 100 sends) or **complaints pass 0.08%** (after 1,000). Sends fail with `403 sending_paused` until support@delivrie.io resumes it, after the cause is fixed. `list_held_emails` shows anything waiting for approval or for sending to resume.

## 2. The numbers

`get_metrics` (`days: 7`, then `30` for the trend; `domain_id` to narrow). Compare to the limits:

| Metric | Healthy | Act now |
| --- | --- | --- |
| Bounce rate | under 2% | over 4% |
| Complaint rate | under 0.08% | over 0.3% (Gmail and Yahoo start rejecting) |

## 3. The emails themselves

`list_emails` (up to 100 at a time) and `get_email` on the bounced, failed or complained ones. Group them:

- **By recipient domain** (`@outlook.com`, `@gmail.com`, a company domain): a problem at one provider points to reputation or a block there.
- **By reason** in the bounce event: `mailbox does not exist` (bad address: a list or sign-up-form problem), `blocked` / `policy` / `spam` (reputation or content), `mailbox full` (temporary).
- **By sender domain and template**: one template or one new domain often explains it.

`list_suppressions` shows addresses Delivrie now skips. Hard bounces and complaints are added automatically; **don't remove them** unless the user is sure the address is valid (`remove_suppression`, then only that address).

## 4. Authentication

`list_domains` / `get_domain` for the sending domain: every record should be `verified`. Check live DNS too: `dig TXT _dmarc.<domain> +short`, `dig TXT send.<domain> +short`. Missing DMARC, a second SPF record, or a DKIM record edited by the provider are common causes. Fix with the domain-setup skill.

## 5. Explain and fix

Tell the user, in plain words: what's happening, at which provider, since when, and the most likely cause, with the evidence (counts, a few example bounce reasons; never paste whole emails or personal data).

Then fix what's safe and in scope:

| Cause | Fix |
| --- | --- |
| Old, bought or imported list | Stop sending to it; segment to recently engaged contacts; suggest re-confirmation |
| Sign-up form letting in typos and bots | Add validation / double opt-in in the user's code |
| Sending tests to made-up addresses | Use `delivered@test.delivrie.io`, `bounced@…`, `complained@…` instead |
| New domain, sudden volume | Warm up: a few hundred a day, roughly doubling weekly while rates stay low |
| Content (image-only, shorteners, misleading subject, over 100 KB) | Suggest edits; use the email-content skill |
| No unsubscribe on marketing mail | Broadcasts add one; make sure there's a visible `{{{unsubscribe_url}}}` link |
| DNS/auth record wrong | domain-setup skill |

Never: bulk-remove suppressions, retry the same bounced addresses, switch to another domain to dodge a block, or email support on the user's behalf. Recommend Google Postmaster Tools (https://postmaster.google.com) for Gmail reputation.

## 6. Report

End with: the cause, what you changed, what the user needs to do (with links: https://delivrie.io/metrics, https://delivrie.io/emails), and when to check again.
