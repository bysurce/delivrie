# HTML email that works everywhere

## What clients support

| Feature | Gmail (web/app) | Outlook (Windows desktop) | Outlook.com / new Outlook | Apple Mail / iOS | Notes |
| --- | --- | --- | --- | --- | --- |
| Tables for layout | Yes | Yes | Yes | Yes | The safe default |
| Inline styles | Yes | Yes | Yes | Yes | Always inline what matters |
| `<style>` in `<head>` | Yes (with limits) | Partly | Yes | Yes | Fine for media queries and dark mode; not for core layout |
| Flexbox / grid | No | No | Partly | Yes | Don't use |
| `max-width` on a centred container | Yes | No (use a fixed-width table + MSO conditional) | Yes | Yes | |
| Background images | Partly | Needs VML | Partly | Yes | Always set a background colour fallback |
| Web fonts | No (Gmail) | No | Partly | Yes | Always a web-safe fallback stack |
| SVG | No | No | No | Yes | Use PNG/JPG |
| `border-radius` | Yes | No | Yes | Yes | Square corners in Outlook are fine |
| Media queries | Yes | No | Yes | Yes | Mobile tweaks only |
| `prefers-color-scheme` | No (applies its own) | No | Partly | Yes | Design for both |

## A base layout

```html
<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
  <title>Welcome to Acme</title>
  <style>
    @media (max-width: 620px) { .container { width: 100% !important; } .px { padding-left: 20px !important; padding-right: 20px !important; } }
    @media (prefers-color-scheme: dark) { .bg { background: #111 !important; } .card { background: #1c1c1c !important; } .fg { color: #eee !important; } }
  </style>
</head>
<body style="margin:0;padding:0;background:#f4f4f5" class="bg">
  <div style="display:none;max-height:0;overflow:hidden">Your account is ready&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5" class="bg">
    <tr><td align="center" style="padding:24px 0">
      <!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
      <table role="presentation" class="container card" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:8px">
        <tr><td class="px" style="padding:32px 40px;font-family:Helvetica,Arial,sans-serif;color:#18181b" >
          <img src="https://acme.com/email/logo.png" width="120" height="32" alt="Acme" style="display:block;border:0">
          <h1 class="fg" style="margin:24px 0 12px;font-size:22px;line-height:30px">Welcome, {{first_name|there}}</h1>
          <p class="fg" style="margin:0 0 20px;font-size:15px;line-height:24px">Your account is ready.</p>
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="border-radius:6px;background:#18181b">
              <a href="{{{app_url}}}" style="display:inline-block;padding:12px 20px;font-size:15px;color:#ffffff;text-decoration:none;font-weight:bold">Open Acme</a>
            </td></tr></table>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>
```

The hidden `div` at the top is the preview text. `role="presentation"` keeps screen readers from announcing layout
tables.

## Dark mode

- Gmail and Outlook may invert colours themselves. Avoid pure black text on pure white images; give logos a transparent
  background with an outline or a light padding, or provide a version that works on both.
- Don't put essential text in images; inverted images can become unreadable.
- Test in Apple Mail dark mode (honours your `prefers-color-scheme` styles) and Gmail app dark mode (doesn't).

## Outlook (Windows) fixes

- Wrap the main container in the MSO conditional table above so it stays 600px wide.
- Use `padding` on `<td>`, not `margin` on `<div>`.
- Set `line-height` in px; Outlook adds spacing to unitless values.
- Bulletproof buttons: a `<td>` with a background colour and a padded `<a>` (as above); add VML only if rounded corners
  matter.

## Images

- Absolute `https://` URLs on the sender's domain (or uploaded in the Delivrie editor), explicit `width`/`height`,
  `alt` text, `display:block`.
- Retina: export at 2× and set the display width.
- Keep total HTML under ~100 KB; Gmail clips at 102 KB and hides the rest (including the unsubscribe link).

## Test

Delivrie's editor **Checks** pane flags common problems. Send tests to `delivered@test.delivrie.io` for delivery and to
real Gmail, Outlook and iPhone inboxes for rendering.
