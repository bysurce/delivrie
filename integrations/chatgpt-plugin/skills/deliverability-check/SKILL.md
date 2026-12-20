---
name: deliverability-check
description: Investigate why Delivrie emails bounce, get blocked, are delayed or land in spam - sending status, metrics, failing emails grouped by provider and reason, suppressions, DNS authentication and content - then explain the cause in plain words and fix what can safely be fixed. Use when the user says emails aren't arriving, are bouncing, go to spam, are delayed, or sending was paused.
license: MIT
version: 1.3.0
---
# Check deliverability

## Requirements

| Need | Notes |
| --- | --- |
| Delivrie MCP tools, `read` scope | `manage` only if you'll change suppressions or domain settings |
| `dig` or `nslookup` (optional) | To check live DNS; otherwise use `get_domain` |

## References

| File | When |
| --- | --- |
| `references/bounce-reasons.md` | Reading bounce and block messages: what each SMTP code and phrase means and what to do |
| `references/provider-notes.md` | Gmail, Outlook/Microsoft, Yahoo/AOL, Apple and corporate filters: what each looks at, and their tools |
| `references/docs-deliverability.md` | Limits, automatic pause, warm-up, list hygiene, content |
| `references/docs-email-status.md` | Every status and event, and what `delivered` does and doesn't mean |
| `references/docs-suppressions.md` | How the suppression list works |
| `references/docs-dmarc.md`, `docs-domain-not-verifying.md` | Authentication and DNS fixes |

## The limits that matter

| Metric (last 7 days) | Healthy | Delivrie pauses the whole account above | Mailbox providers |
| --- | --- | --- | --- |
| Bounce rate | under 2% | 4% (once 100+ sent) | Over ~5% gets you blocked |
| Complaint rate | under 0.05% | 0.08% (once 1,000+ sent) | Gmail and Yahoo filter above 0.1% and reject above 0.3% |

Emails to the test addresses don't count.

## Steps

### 1. Is anything stopped?

`get_sending_status`. If paused (`sending_paused`: rates over the limits; `sending_held`: a person paused it), lead with that: every send fails with 403 until it's resolved. `list_held_emails` shows emails waiting for approval (an API key's `approval_over`) or for sending to resume. You can't approve or resume; a person does, in the dashboard, and for `sending_paused` support resumes it after the cause is fixed.

### 2. The numbers and the trend

`get_metrics` with `days: 7`, then `days: 30` (and `domain_id` per sending domain if there are several). Note sent, delivered, bounced, complained, opened, and the rates against the table above. A sudden change points to a recent cause: a new list, a new domain, a new template, a volume jump.

### 3. The failing emails

`list_emails` (up to 100 per call; page with `offset`) and `get_email` on the bounced, failed, delayed and complained ones, with their events. Group them three ways:

| Group by | What it tells you |
| --- | --- |
| Recipient domain (`@gmail.com`, `@outlook.com`, a company) | One provider only → reputation or a block there. Everywhere → list or authentication |
| Bounce type and message | Hard (address doesn't exist) → list quality. Block/policy/spam → reputation or content. Soft (mailbox full, delayed) → usually temporary. See `references/bounce-reasons.md` |
| Sender domain, template, tag, API key | One template, one domain or one integration often explains everything |

`email.delivery_delayed` means the receiving server is deferring: Delivrie keeps retrying automatically; many deferrals at one provider are an early reputation warning.

`delivered` means the provider accepted the email, not that it reached the inbox. For "it went to spam", go to step 5.

### 4. Suppressions

`list_suppressions`. Hard bounces and complaints are added automatically, and Delivrie skips those addresses. **Don't remove suppressions** to "fix" missing email: remove one only when the user confirms that specific address is valid now (`remove_suppression`), and never in bulk.

### 5. Authentication and DNS

`list_domains` / `get_domain` for the sending domain: every record should be `verified`. Then check live DNS:

```bash
dig TXT _dmarc.mail.acme.com +short        # one record, starting v=DMARC1
dig TXT send.mail.acme.com +short          # exactly one v=spf1 … include:_spf.delivrie.io
dig TXT <selector>._domainkey.mail.acme.com +short   # the DKIM key from get_domain
dig MX send.mail.acme.com +short           # feedback-smtp.<region>.amazonses.com
```

For "goes to spam", ask the user to open the email in Gmail, **Show original**, and read the SPF, DKIM and DMARC lines: all three should say PASS. Common failures: no DMARC record, two SPF records on one name, a DKIM value the provider wrapped or truncated, the app sending from a different domain than the verified one. Fix with the domain-setup skill.

### 6. Content and sending pattern (for spam placement)

With `get_email_content` (or the template), check: a plain-text part, real text rather than one big image, link domains matching the sender, no URL shorteners, HTML under ~100 KB, an honest subject, a visible unsubscribe on marketing mail, and no sudden volume spike on a young domain. `references/provider-notes.md` has what each provider weighs.

### 7. Explain, then fix what's safe

Tell the user, plainly: **what** is happening, **where** (which providers), **since when**, the **most likely cause**, and the evidence (counts and two or three example bounce messages; never paste whole emails or other people's personal data).

| Cause | Fix |
| --- | --- |
| Old, bought, scraped or imported list | Stop sending to it. Segment to people who engaged in the last 90 days; re-confirm the rest |
| Sign-up form letting in typos and bots | Validate addresses, add a CAPTCHA or double opt-in in the user's code |
| Tests sent to made-up addresses | Use `delivered@test.delivrie.io`, `bounced@…`, `complained@…` |
| New domain or a sudden volume jump | Warm up: a few hundred a day, roughly doubling weekly while rates stay low |
| Marketing with no easy unsubscribe | Visible `{{{unsubscribe_url}}}` link; broadcasts add the one-click headers |
| Content (image-only, shorteners, misleading subject, over 100 KB) | Edit with the email-content skill |
| Authentication | domain-setup skill |
| One provider blocking | Their tools: Google Postmaster Tools, Microsoft SNDS / JMRP; see `references/provider-notes.md` |
| Transactional and marketing on one domain | Separate subdomains (e.g. `mail.` for app email, `news.` for broadcasts) |

**Never:** bulk-remove suppressions, retry bounced addresses, move to a new domain to dodge a block, turn on a new domain at full volume, or contact support or a provider on the user's behalf.

### 8. Report

End with: the cause, what you changed, what the user must do (with links: https://delivrie.io/metrics, https://delivrie.io/emails, https://delivrie.io/domains), and when to check again (bounce and complaint rates over the next 3–7 days).

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Treating `delivered` as "in the inbox" | It means accepted; placement is the provider's choice. Check authentication and content |
| Judging from one bounced email | Group by provider and reason over at least a few days |
| Removing suppressions so emails "go through" | They bounce again and the rate climbs; only remove confirmed-valid addresses one at a time |
| Blaming content when bounces are "user unknown" | That's list quality, not content |
| Adding a second SPF record | Merge into one record per name |
| Turning on open tracking to "fix" spam | Tracking doesn't help placement; leave it as the user had it |
| Retrying sends that failed with `sending_paused` | Fix the cause; support resumes sending |
| Sharing raw bounce messages with personal data in reports | Summarise and redact |
| Switching sending domains to escape a block | Fix the cause; a new domain inherits the problem and starts with no reputation |
