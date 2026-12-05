---
name: email-templates
description: Build email templates in the codebase - hand-written HTML or React Email components - that render well in Gmail, Outlook and Apple Mail, then publish them to Delivrie with the CLI or API and send them by alias. Use when the user wants email templates kept in their repo, designed in code, or converted from another provider.
license: MIT
version: 1.3.0
---
# Email templates in code

Docs: https://delivrie.io/docs/templates.md and https://delivrie.io/docs/cli.md

Two ways to keep templates in the repo. Pick by stack:

| | Delivrie template (HTML in the repo) | React Email (render in the app) |
| --- | --- | --- |
| Best for | Any language; editors who also use the Delivrie dashboard | React/Next.js apps that want components and type-checked props |
| Where it renders | Delivrie, with `{{variables}}` | The app, at send time |
| Send with | `template: { id: "welcome", variables: {...} }` | `react: <Welcome name={...} />` (Node SDK) |
| Change without a deploy | Yes: edit and publish in Delivrie | No |

## References

| File | When |
| --- | --- |
| `references/docs-templates.md` | Template API, variables, versions, the brand kit, sending by alias |
| `references/docs-ai-writing.md` | Writing templates with AI in the brand voice |
| `references/html-email.md` | Client support matrix, a tested base layout, dark mode, Outlook fixes |

## A. HTML templates published to Delivrie

1. Put each email in `emails/<alias>.html` with a `<title>` (the template name).
2. Use variables: `{{first_name|there}}` (escaped, with a fallback) for anything a user typed; `{{{reset_url}}}` (unescaped) only for URLs and HTML you build yourself. **Never put user input in triple braces.**
3. Publish with the CLI (`npm i -g delivrie-cli`, `DELIVRIE_API_KEY` set):

   ```bash
   delivrie templates import emails/welcome.html --subject "Welcome to Acme, {{first_name|there}}" --from "Acme <hello@mail.acme.com>" --publish
   delivrie templates update welcome --html-file emails/welcome.html && delivrie templates publish welcome   # later changes
   ```

   `import` keeps the HTML exactly as written, uses the file name as the alias and lists every variable it finds. Or with the MCP tools: `create_template` / `update_template`, then `publish_template`.
4. Send by alias from the app: `{ from, to, template: { id: "welcome", variables: { first_name } } }`. Only the **published** version is sent, so editing never breaks production until you publish.
5. Keep them in sync on every deploy with a CI step (see the delivrie-cli skill).

## B. React Email

```bash
npm install @react-email/components @react-email/render
```

```tsx
// emails/welcome.tsx
import { Html, Head, Preview, Body, Container, Heading, Text, Button } from "@react-email/components";

export default function Welcome({ name = "there", url }: { name?: string; url: string }) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Your Acme account is ready</Preview>
      <Body style={{ backgroundColor: "#f6f6f6", fontFamily: "Helvetica, Arial, sans-serif" }}>
        <Container style={{ backgroundColor: "#ffffff", padding: 32, maxWidth: 560 }}>
          <Heading style={{ fontSize: 22 }}>Welcome, {name}</Heading>
          <Text style={{ fontSize: 15, lineHeight: "24px" }}>Your account is ready.</Text>
          <Button href={url} style={{ backgroundColor: "#111", color: "#fff", padding: "12px 20px", borderRadius: 6 }}>Open Acme</Button>
        </Container>
      </Body>
    </Html>
  );
}
```

Send it with the Node SDK, which renders the HTML and text for you:

```ts
await delivrie.emails.send({ from: "Acme <hello@mail.acme.com>", to: user.email, subject: "Welcome to Acme", react: <Welcome name={user.firstName} url={appUrl} /> }, { idempotencyKey: `welcome-${user.id}` });
```

To manage it in Delivrie instead, render once to HTML (`await render(<Welcome name="{{first_name}}" url="{{{app_url}}}" />)`), save it to `emails/welcome.html` and use path A.

## Rules for HTML that works everywhere

- Tables for layout, inline styles (no `<style>`-only layouts, no external stylesheets: `import` warns about them), max width ~600px, web-safe font stacks.
- Real text, not one big image; every `<img>` has `alt`, `width` and an absolute `https` URL. Upload images in the Delivrie editor or host them on the user's domain.
- Buttons are links styled as buttons (`<a>` with padding), never `<button>` or JavaScript.
- No forms, video, iframes or scripts. Keep HTML under ~100 KB (Gmail clips above 102 KB).
- Plain-text version: Delivrie makes one from the HTML; pass `text` to control it.
- Check dark mode and mobile. Use the Delivrie editor's **Checks** pane, and send a test to `delivered@test.delivrie.io` or the user's own inbox.

## Converting from another provider

Copy each template's HTML into `emails/`, convert its variable syntax to `{{name}}` (Handlebars-style `{{name}}` usually works as-is; Resend/React Email props become variables), import, publish, and switch the send calls to `template: { id }`. The migrate-from-resend skill covers the code changes.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Flexbox/grid layouts or external CSS | Tables and inline styles |
| User input in `{{{triple}}}` braces | `{{double}}` |
| Relative image URLs (`/logo.png`) | Absolute `https://` URLs |
| Changing the template file and forgetting to publish | `templates publish` after `update` |
| Different alias in code and in Delivrie | Alias = file name; send by that alias |
| Rendering React Email without `@react-email/render` installed | Install it alongside `delivrie` |
| A 200 KB template full of base64 images | Hosted images; under ~100 KB |
| `<button>` or JavaScript in email | Styled `<a>` links |
| Testing only in a browser preview | Test send to real inboxes, including Outlook and mobile |
