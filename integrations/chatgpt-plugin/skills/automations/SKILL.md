---
name: automations
description: Build an event-driven Delivrie email journey (welcome series, onboarding, trial ending, abandoned cart, win-back) from a plain-language description - wire the event into the app's code, create the templates and the automation, and test it. Use when the user wants emails sent automatically over time after something happens.
license: MIT
version: 1.3.0
---
# Build an automation

Needs the Delivrie MCP tools (`read`, `send`, `manage`). Docs: https://delivrie.io/docs/automations.md

An automation starts when the app sends an **event** (`user.signed_up`, `trial.ending`, `order.paid`) or when a contact joins a **segment**, then runs **send** and **wait** steps in order.

## References

| File | When |
| --- | --- |
| `references/docs-automations.md` | Events, triggers, steps, runs, the API, event data in templates |
| `references/docs-templates.md` | Template variables and publishing |
| `references/docs-contacts.md` | Contacts and segments for segment triggers |
| `references/journeys.md` | Ready-made plans for common journeys (welcome, onboarding, trial, abandoned cart, win-back, re-engagement) |

## 1. Turn the request into a plan

Write it back as a short list before building, e.g. "Welcome series":

| Step | What |
| --- | --- |
| Trigger | event `user.signed_up` |
| 1 | send `welcome` |
| 2 | wait 2 days |
| 3 | send `getting-started` |
| 4 | wait 5 days |
| 5 | send `pro-tips` |

Also decide `reentry`: `once` (welcome, onboarding) or `always` (receipts, alerts). Keep it under 30 steps. The API builds straight lines; if the user wants branches ("if they haven't activated…"), build the straight part and tell them to add the condition in the dashboard. Get a yes on the plan if it's anything beyond a simple series.

## 2. The event in the app

Event names: lowercase letters, numbers, dots, dashes and underscores, e.g. `user.signed_up`. Find where it happens in the code (after the database write succeeds, server-side) and send it:

```ts
await delivrie.events.send({ event: "user.signed_up", email: user.email, data: { first_name: user.firstName, plan: user.plan } });
```

Other languages: `POST https://delivrie.io/api/events` with `{ event, email, data }` and the `DELIVRIE_API_KEY` (see the send-email skill for clients). The contact is created if it doesn't exist. `data` (up to 32 KB) is available in the templates as `{{first_name}}` or `{{data.plan}}`, with fallbacks: `{{first_name|there}}`. Don't let a failed event break the user's request: log it and move on. Check for an existing event with `list_events` before inventing a new name.

## 3. Templates

`list_templates` first and reuse what fits. Otherwise create each email: `ai_draft_email` with `kind: "template"` and a brief (brand voice), or `create_template`; then `publish_template`. Each send step needs a **published** template whose sender is on a verified domain (`list_domains`). Keep each email to one purpose and one button.

## 4. Create it

`create_automation`:

```json
{
  "name": "Welcome series",
  "trigger": { "event": "user.signed_up" },
  "steps": [
    { "type": "send", "template_id": "welcome" },
    { "type": "wait", "amount": 2, "unit": "days" },
    { "type": "send", "template_id": "getting-started" }
  ],
  "reentry": "once"
}
```

Leave `publish` off so it starts as a draft. `template_id` takes an id or alias; a send step can override `from` and `subject`. For a segment trigger use `{ "segment_id": "…" }`.

## 5. Test, then publish

Only live automations start runs. While it's a draft, the user can try it on one address with **Test** in the dashboard.

1. `publish_automation` **only when the user agrees** it should go live.
2. `send_event` with the trigger event and `email: "delivered@test.delivrie.io"`, then `list_automation_runs` to see the run and `list_emails` / `get_email` to confirm the first email was delivered. The test address never reaches a real inbox.
3. Failed run? Usually an unpublished template or an unverified sender domain. Fix it and say so.

## Report

The plan as built, the event and where you added it in the code, the templates, the link (`https://delivrie.io/automations/<id>`), and whether it's live. Pause with `pause_automation` if anything looks wrong.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Inventing a new event name when the app already sends one | `list_events` first |
| `user.SignedUp` or spaces in event names | Lowercase letters, numbers, dots, dashes, underscores |
| Sending the event before the database write commits | Send after the write succeeds |
| Steps using unpublished templates | Publish every template the automation sends |
| `reentry: "always"` on a welcome series | `once` for one-time journeys |
| Publishing without the user's go-ahead | Leave it as a draft |
| Testing with a real customer's address | `delivered@test.delivrie.io` |
| Promotional steps sent to people who didn't opt in | Segment trigger on opted-in contacts, or a condition in the dashboard |
| Expecting branches from the API | Build the straight part; add conditions in the dashboard |
| Failing the user's request if the event call fails | Log and move on |
