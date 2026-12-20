---
name: broadcasts
description: Write, segment and schedule a Delivrie broadcast (newsletter, product update, announcement) and leave it ready for a person to review. Use when the user wants to email a list of contacts at once, not a one-to-one transactional email.
license: MIT
version: 1.3.0
---
# Write and schedule a broadcast

Needs the Delivrie MCP tools (`read`, `send`; `manage` only to create segments). Docs: https://delivrie.io/docs/broadcasts.md

A broadcast is the same message to a segment of contacts. For emails triggered by something one user did (receipts, resets, alerts), use the send-email skill or an automation instead.

## References

| File | When |
| --- | --- |
| `references/docs-broadcasts.md` | Every broadcast field and endpoint, recipients, webhooks, personalisation, unsubscribing |
| `references/docs-contacts.md` | Contacts, properties, segments and topics |
| `references/docs-templates.md` | Variables and the brand kit |

## Steps

1. **Sender.** `list_domains` and pick a verified domain. Use a subdomain sender such as `Acme <news@mail.acme.com>`; ask if there's no obvious one.
2. **Audience.** `list_segments`, then `list_segment_contacts` to sanity-check who's in it.
   - If the user describes an audience that doesn't exist, propose a segment and create it with `create_segment` only after they agree.
   - `list_topics`: if the email is a kind people can opt out of (e.g. "Product updates"), pass its `topic_id`.
   - Contacts who unsubscribed, are suppressed or opted out of the topic are skipped automatically.
3. **Write it.** Prefer `ai_draft_email` with `kind: "broadcast"` and a clear brief (and a `url` if it's based on a page) so it's in the team's brand voice; or write the HTML yourself. Either way:
   - One idea per email, a subject under about 50 characters that says what's inside, and preview text that adds to it.
   - Personalise with `{{first_name|there}}` or other contact properties (`list_contact_properties`).
   - Include a visible unsubscribe link: `<a href="{{{unsubscribe_url}}}">Unsubscribe</a>` (three braces).
   - Real links on the user's own domain, no shorteners, no single-image emails, under ~100 KB of HTML.
4. **Create the draft** with `create_broadcast` (`name`, `from`, `subject`, `segment_id`, `preview_text`, `html`, optional `topic_id`, `reply_to`). To refine content in the visual editor, use the email-content skill on the broadcast.
5. **Stop for review.** Tell the user the subject, the segment and its size, and the link: `https://delivrie.io/broadcasts/<id>`. Suggest **Send test** to their own inbox first.
6. **Send or schedule only when the user explicitly says so** in this conversation: `send_broadcast` with `id`, and `scheduled_at` (ISO 8601, in UTC; convert from the user's time zone and say both). The response's `recipients` is how many it goes to: repeat that number back.

## If it's refused

- `approval_required`: the API key isn't allowed to send to that many people. A person sends it from the dashboard; give them the link. Don't try to split the segment to get around it.
- `sending_paused` / `sending_held`: the account is paused (high bounces or complaints, or someone paused sending). Use the deliverability-check skill; don't retry.
- Domain not verified: use the domain-setup skill.

From 1 January 2027 each email a broadcast sends counts toward the plan's monthly emails: mention the recipient count against the plan's allowance (`get_usage`) for big sends.

## After it's sent

`list_broadcast_recipients` (filter `status`) and `list_broadcast_links` show delivered, opened, clicked, bounced and unsubscribed. Summarise in a sentence or two, and flag a bounce rate over 4% or any complaints.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Sending or scheduling without the user's explicit go-ahead | Draft, report, wait |
| `{{unsubscribe_url}}` with two braces (gets escaped) | `{{{unsubscribe_url}}}` |
| Scheduling in the user's local time but passing it as UTC | Convert, and state both times |
| Using a transactional sender (`orders@`) for a newsletter | A separate marketing sender or subdomain |
| Emailing everyone instead of people who opted in | The opted-in segment, plus a topic |
| Splitting a segment to get under an API key's approval limit | A person sends it from the dashboard |
| Image-only email or a subject in all caps | Real text, honest subject |
| Editing a scheduled broadcast | `cancel_broadcast` (back to draft), edit, reschedule |
| Testing by sending to the real segment | Send test to the user's inbox |
