---
name: email-content
description: Write or edit the content of Delivrie email templates and broadcasts (subject, preview text, copy, buttons, images, layout) through the Delivrie MCP server, live in the user's editor, in the team's brand voice. Use when the user asks to write, improve, shorten, translate or restyle an email that lives in Delivrie.
license: MIT
version: 1.3.0
---
# Edit email content in Delivrie

Needs the Delivrie MCP tools (`read`, and `send` or `manage` to write). Anyone with the email open in the Delivrie
editor sees your changes appear within seconds and can undo them.

## References

| File | When |
| --- | --- |
| `references/docs-templates.md` | Variables, publishing, versions, the brand kit |
| `references/docs-ai-writing.md` | Brand voice and AI writing allowances per plan |

For templates kept in the code repo, use the email-templates skill instead.

## 1. Find it

`list_templates` or `list_broadcasts`. Only **draft** broadcasts can be edited. If it doesn't exist yet, write a new one
with `ai_draft_email` (a `brief`, and/or a `url` to write from; `kind`; `length`; `tone`; and `target` to write straight
into a template or draft broadcast). It uses the team's saved brand voice and counts toward the plan's monthly AI
writing allowance (Basic 100, Starter 300, Pro 1,000, Scale 3,000). If it returns `ai_unavailable` or
`ai_limit_reached`, write the content yourself with the operations below.

## 2. Read it

`get_email_content` with `type` (`template` or `broadcast`) and `id`. The content is a list of blocks, each with an `id`:

| Block | Fields |
| --- | --- |
| `eyebrow`, `title`, `heading`, `text` | `html` (inline `<b>`, `<i>`, `<a href>`, `<br>`) |
| `bulleted`, `numbered` | `items` |
| `callout` | `html`, tone |
| `button` | `text`, `href`, `fill`, `color`, `radius`, `width`, `align` |
| `image` | `src`, `alt`, `width`, `href` |
| `rows` | `rows: [{ label, value }]`, `total` |
| `divider`, `spacer`, `otp`, `footer`, header blocks | layout |

Templates imported as raw HTML have no blocks; edit them with `update_template` (`html`) instead, keeping the markup.

## 3. Change it in small steps

`edit_email_content` with operations and a one-line `summary`:

```json
{ "type": "template", "id": "welcome", "summary": "Shorter intro, clearer button",
  "ops": [
    { "op": "update", "id": "b2", "set": { "html": "Your account is ready. Here's how to send your first email." } },
    { "op": "update", "id": "b4", "set": { "text": "Send your first email" } },
    { "op": "insert", "after": "b4", "block": { "type": "text", "html": "Questions? Just reply." } }
  ] }
```

Other operations: `{ "op": "replace", "id": "b3", "block": {…} }`, `{ "op": "delete", "id": "b5" }`,
`{ "op": "move", "id": "b6", "before": "b1" }`. Change the `subject` (and `preview_text` for broadcasts) in the same
call.

## 4. Writing rules

- **Keep** `{{variables}}`, `{{{unsubscribe_url}}}`, links and the footer unless asked. Never invent facts, prices,
  dates, URLs or promises: ask, or leave a clear `[placeholder]` the user will see.
- **Subject** under ~50 characters, says what's inside; **preview text** adds to it, doesn't repeat it.
- One purpose, one main button; the button says what happens (`Reset password`, not `Click here`).
- Short paragraphs, plain words, the reader's language and the team's voice (match the existing emails if unsure). Alt text on every image.
- Transactional emails stay transactional: no promotions in a receipt or password reset.

## 5. Finish

- **Templates:** changes are a draft until published. Tell the user, or `publish_template` if they asked you to.
  Published versions are kept, so they can roll back.
- **Broadcasts:** remain drafts; sending is the broadcasts skill, and only when the user says so.
- Suggest a test send to the user's own inbox.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Replacing the whole email to change one line | `update` that block |
| Breaking `{{first_name|there}}` while editing text | Keep variables exactly |
| Removing the unsubscribe link from a broadcast | Keep it; it's required |
| Editing a broadcast that's scheduled or sent | Only drafts can change; `duplicate_broadcast` for a new one |
| Publishing without being asked | Leave it as a draft and say so |
| Made-up stats or prices to make copy "punchier" | Ask, or placeholder |
| Image-only emails or images without alt text | Real text, alt on every image |
