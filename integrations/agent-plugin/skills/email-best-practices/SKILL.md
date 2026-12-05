---
name: email-best-practices
description: Make an app's email legal, deliverable and pleasant to receive - consent and compliance (CAN-SPAM, GDPR, CASL, PECR), transactional vs marketing, unsubscribe, authentication, sending patterns, accessibility and localisation. Use when designing or reviewing how an app emails people, or when the user asks "is this allowed" or "best practice" questions about email.
license: MIT
version: 1.3.0
---
# Email best practices

Docs: https://delivrie.io/docs/deliverability.md, https://delivrie.io/docs/dmarc.md, https://delivrie.io/docs/contacts.md

This is guidance, not legal advice: when a rule depends on the user's country or audience, say so and suggest they confirm with their own counsel.

## References

| File | When |
| --- | --- |
| `references/docs-deliverability.md` | Limits, automatic pause, warm-up, list hygiene, content |
| `references/docs-dmarc.md` | DMARC from `p=none` to `p=reject` |
| `references/docs-contacts.md` | Topics, segments, unsubscribed contacts |
| `references/docs-api-keys.md` | Guardrails for agent keys: limits, recipient rules, approvals, expiry |
| `references/docs-suppressions.md` | Bounces, complaints and manual suppressions |
| `references/compliance.md` | Country-by-country consent and content rules, with a review checklist |

## 1. Transactional or marketing?

Decide for every email the app sends. It changes the rules.

| | Transactional | Marketing |
| --- | --- | --- |
| Examples | Sign-in links, password resets, receipts, shipping updates, security alerts, invoices, replies to the user | Newsletters, promotions, product announcements, "we miss you", upsells |
| Consent | Not needed: the user's own action triggers it | Needed (see below) |
| Unsubscribe | Not required, but never sneak promotions into it | Required, one click |
| Send with | `POST /emails` or a template (send-email skill), or an automation | Broadcasts (broadcasts skill) or automations, to contacts who agreed |
| Sender | e.g. `Acme <orders@mail.acme.com>` | A separate address or subdomain, e.g. `Acme <news@news.acme.com>` |

A "transactional" email with a big promotional section is a marketing email in the eyes of the law and of Gmail. Keep them apart.

## 2. Consent for marketing

- **GDPR / UK PECR (EU, UK):** opt-in that's freely given, specific and unticked by default. Record when and how each person agreed (store it as contact properties, e.g. `consent_source`, `consent_at`). Existing customers may get emails about similar products ("soft opt-in") if they could opt out when they bought and in every email since.
- **CASL (Canada):** express consent, or implied consent that expires (two years after a purchase, six months after an enquiry). Every email identifies the sender with a mailing address and an unsubscribe.
- **CAN-SPAM (US):** opt-out is enough, but every email needs an honest From and subject, a physical postal address, an unsubscribe that works within 10 business days, and you must honour it.
- Safest default for an app with a global audience: opt-in with a clear checkbox, double opt-in for newsletters, and a postal address in the footer.

In Delivrie: put people who agreed into a segment, use **topics** so they can opt out of one kind of email without leaving everything, and never add people to a marketing segment from a sign-up that didn't ask (contacts-sync skill).

## 3. Unsubscribe

- Broadcasts get `List-Unsubscribe` and one-click unsubscribe headers automatically (Gmail and Yahoo require them for bulk senders). Also include a visible link: `{{{unsubscribe_url}}}`.
- Never require a login, a reason or more than one click to unsubscribe.
- Unsubscribing from marketing must never stop transactional email (password resets still arrive).
- Respect it everywhere: if the app keeps its own preference, sync it with the contact's `unsubscribed` field.

## 4. Authentication and reputation

- Send from a **verified subdomain** with DKIM, SPF and **DMARC** (domain-setup skill). Gmail and Yahoo require DMARC for anyone sending 5,000+ a day; start at `p=none` and tighten later.
- Keep bounces under 4% and complaints under 0.08% (Delivrie pauses sending above those).
- Warm up new domains gradually; don't buy or scrape lists; remove people who haven't engaged in six months.
- Use test addresses (`delivered@test.delivrie.io`, `bounced@…`, `complained@…`) in development and CI, never made-up addresses at real domains.

## 5. Sending from code

- Idempotency key per business event, so retries never double-send. Retry only 429 and 5xx, with backoff.
- Send after the database write succeeds; never block the user's request on email.
- Never send from the browser or embed the API key in a mobile app; use a server route or function.
- Don't let users choose arbitrary recipients and content (that's an open relay for spam): rate-limit invite and share features, and give agent API keys recipient rules and approval limits (https://delivrie.io/docs/api-keys.md).

## 6. Content people can read

- A plain-text part (Delivrie makes one), real text rather than one big image, alt text on every image, at least 14px body text, 4.5:1 contrast, and buttons that are real links.
- One purpose and one main call to action per email; say what it is in the subject (under ~50 characters) and preview text.
- Links on the user's own domain; no URL shorteners. Under ~100 KB of HTML so Gmail doesn't clip it.
- Write in the recipient's language when the app knows it; format dates, times and money for their locale and time zone.
- Test dark mode: avoid transparent logos on dark text, and don't rely on background colours alone.

## 7. Data and privacy

- Only send personal data the email needs; never put passwords, full card numbers or sensitive health or financial details in email.
- Sign-in links and codes should expire quickly and work once.
- Delete contacts the app deletes (`DELETE /contacts/:email`), and honour data-export and erasure requests.

## Reviewing an app

Walk its email code and list, per email: type (transactional/marketing), consent basis, sender, unsubscribe, idempotency, and anything to fix, most important first.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Pre-ticked "send me news" boxes | Unticked, specific opt-in |
| A promo block inside receipts or resets | Keep transactional email transactional |
| Unsubscribe that needs a login or a reason | One click, no login |
| Unsubscribing from news also stops password resets | Separate transactional from marketing |
| No postal address in marketing email | Add one (CAN-SPAM, CASL) |
| No record of when and how someone consented | Store `consent_source` and `consent_at` |
| Importing an old or bought list | Only people who opted in; re-confirm old lists |
| Sending marketing from the transactional domain | A separate subdomain |
| An invite feature that emails any address with user-written text | Rate-limit, fixed template, no free text |
| Personal or sensitive data in email bodies | Only what the email needs |
