<!-- Generated from https://delivrie.io/docs/receiving by tools/skills_publish.py. Edit the docs, not this file. -->
# Receiving email

Receive email on your domain with Delivrie: set up the MX record, choose which addresses accept mail, get email.received webhooks, read messages with the API and forward them automatically to Gmail or any inbox.

Delivrie can receive email for your domain: replies to your app's emails, a `support@` address, inbound parsing for tickets or uploads. Every received message is stored, sent to your webhooks as `email.received`, and grouped into conversations in the [Inbox](/docs/inbox).

## Set it up

1. Open your domain in [Domains](https://delivrie.io/domains) and turn on **Receiving**.
2. Pick where mail arrives:
   - **A subdomain** such as `in.acme.com` (recommended). Your normal email at `acme.com`, like Google Workspace, keeps working.
   - **The domain itself.** Only do this if nothing else receives mail for it, because its MX record will point at Delivrie.
3. Choose which addresses accept mail: **all addresses** (`anything@in.acme.com`) or **only specific addresses** (mail to anything else is dropped).
4. Add the `MX` record Delivrie shows, priority `10`, and click **Verify DNS records**.

> **Warning:** Adding Delivrie's MX record to a domain that already receives mail elsewhere (Google Workspace, Microsoft 365, Zoho) sends that mail to Delivrie instead. Use a subdomain unless you mean to move your inbox.

## Already use Zoho, Google Workspace or Microsoft 365?

A domain's mail can only go to one place: whichever service its `MX` records point to. If `acme.com` gets its mail through Zoho, adding Delivrie's `MX` record there would stop Zoho receiving it. You don't need to choose. There are two ways to keep your current mail and use Delivrie too, and you can use both.

When you turn on receiving for a domain that already gets mail elsewhere, Delivrie notices, names the provider, and sets up receiving on the `in` subdomain (like `in.acme.com`) for you. If receiving was already set up on the domain itself, the Receiving page shows a button, **Use in.acme.com** with your domain name, that switches it in one click.

### 1. Receive on a subdomain

Put Delivrie's `MX` record on a subdomain such as `in.acme.com`. `MX` records only affect the name they're on, so mail to `you@acme.com` keeps going to Zoho, and mail to `support@in.acme.com` comes to Delivrie. Use these addresses for things people or apps write to directly: support, replies to your app's emails, [inboxes](/docs/inbox) for AI agents.

| Type | Name | Value | Priority |
|---|---|---|---|
| `MX` | `in` | `inbound-smtp.eu-west-1.amazonaws.com` | `10` |

The value depends on your domain's region. Copy the one shown on the domain's Receiving page.

### 2. Forward from your current provider

To get mail sent to your **existing** addresses (like `philemon@acme.com`) into Delivrie as well, keep them in Zoho and have Zoho forward a copy to a Delivrie address on your subdomain, such as `philemon@in.acme.com`. The original stays in Zoho.

1. Set up receiving on the subdomain (above) and wait until its `MX` record shows **Verified**. Mail forwarded to a subdomain that isn't verified yet is lost.
2. Optional: [create an inbox](/docs/inbox) for the address you'll forward to, so the mail gets its own tab and agent. Without one it still arrives, under **Other mail**.
3. Turn on forwarding in your current provider:
   - **Zoho Mail:** **Settings** → **Mail Accounts** → choose the address → under **Forwards**, add the Delivrie address. Leave **Delete original email copy after forwarding** unchecked so Zoho keeps its copy.
   - **Google Workspace (Gmail):** **Settings** → **See all settings** → **Forwarding and POP/IMAP** → **Add a forwarding address**, then choose **keep Gmail's copy in the Inbox**. Your Google admin may need to allow automatic forwarding.
   - **Microsoft 365 (Outlook):** **Settings** → **Mail** → **Forwarding** → turn on forwarding, enter the Delivrie address and tick **Keep a copy of forwarded messages**. Your Microsoft 365 admin may need to allow automatic forwarding to outside addresses.
4. Confirm the forwarding address. Zoho and Gmail send a confirmation email with a code or link to the address you added. It arrives in Delivrie: open it in the [Inbox](https://delivrie.io/inbox) (or **Emails** → **Received**) and enter the code or click the link.
5. Send a test email to your normal address. It should appear in Zoho and in Delivrie.

Forwarded mail arrives from the original sender, so replying from Delivrie answers them directly. Replies are sent from the address that received the copy (`philemon@in.acme.com`).

> **Note:** Mail forwarded by Zoho or Gmail can fail DMARC for some senders, because it now comes from Zoho's servers instead of the sender's own. Delivrie moves new conversations that fail DMARC to **Spam**, so check there if a forwarded email seems missing.

### Or move all mail to Delivrie

If you want Delivrie to receive everything for `acme.com` and no longer need Zoho for it, choose **Move all mail to Delivrie** on the domain's Receiving page. Delivrie can't change your DNS, so you make the change and Delivrie guides you through it:

1. Confirm the move. Delivrie switches receiving from `in.acme.com` to `acme.com` and shows the records to change.
2. At your DNS provider, delete the old provider's `MX` records and add Delivrie's `MX` record on `@`, priority `10`.
3. Delivrie checks your DNS every few minutes and emails your admins at each stage:
   - when Delivrie's record is in but the old provider's records are still there (while both exist, some mail still goes to the old provider);
   - when only Delivrie's record is left and all mail arrives in Delivrie;
   - if nothing has changed after two days.

Messages already in Zoho stay there. To undo it, choose **Go back** on the Receiving page: receiving returns to `in.acme.com`, and Delivrie lists the old provider's records to put back.

From the API: `POST /domains/:id/receiving/move` with `{ "action": "start" }`, `{ "action": "check" }` or `{ "action": "cancel" }`. The domain's `receiving_move` shows the status: `waiting`, `mixed`, `done` or `stalled`.

You can also configure receiving with [`PATCH /domains/:id`](/docs/api/update-domain):

```json
{
  "receiving_enabled": true,
  "receiving_subdomain": "in",
  "receiving_mode": "specific",
  "receiving_addresses": ["support@in.acme.com", "billing@in.acme.com"]
}
```

## Get received mail as a webhook

Add a [webhook](/docs/webhooks) subscribed to `email.received`:

```json
{
  "type": "email.received",
  "created_at": "2026-11-14T10:22:31.000Z",
  "data": {
    "email_id": "a5c3e1f0-...",
    "from": "Ada Lovelace <ada@example.com>",
    "to": ["support@in.acme.com"],
    "subject": "Re: Your order is confirmed",
    "created_at": "2026-11-14T10:22:30.000Z",
    "message_id": "<CAF=abc123@mail.gmail.com>",
    "attachments": [{ "filename": "photo.jpg", "content_type": "image/jpeg", "size": 248213 }]
  }
}
```

Fetch the full message, with its HTML and text, using `GET /emails/:email_id`.

## Read received mail with the API

```bash
# Newest first; filter by the address it was sent to
curl "https://delivrie.io/api/emails/received?to=support@in.acme.com&limit=20" \
  -H "Authorization: Bearer $DELIVRIE_API_KEY"
```

`GET /emails?direction=inbound` lists received mail too.

Download attachments with `GET /emails/received/:id/attachments`. Each file comes with a `download_url` that works for an hour:

```json
{ "object": "list", "data": [{ "object": "attachment", "id": "att_1", "filename": "photo.jpg", "content_type": "image/jpeg", "size": 248213, "download_url": "https://…", "expires_at": "2026-11-28T11:22:30Z" }] }
```

## Reply and forward

- **Reply** from the [Inbox](/docs/inbox), or with `POST /inbox/threads/:id/reply`. Delivrie sets `In-Reply-To` and `References`, so the reply lands in the same conversation in the sender's mail app.
- **Forward** a received email with `POST /emails/:id/forward` and `{ "to": "ops@acme.com", "from": "Acme <support@mail.acme.com>" }`.

## Forward received mail to Gmail or another inbox

This is the other direction from [forwarding from your current provider](#2-forward-from-your-current-provider): Delivrie sends a copy of what it receives on to your inboxes. To read an inbox in a mail app instead, connect over [IMAP](/docs/imap).

Turn on **Forward a copy** on the domain's Receiving page and every email the domain receives is also sent to the inboxes you choose, up to 5.

```json
{ "receiving_forward_to": ["you@gmail.com"] }
```

Send that to [`PATCH /domains/:id`](/docs/api/update-domain). An empty list turns forwarding off.

- The copy is sent **from the address that received it** (for example `support@in.acme.com`), shown as "Ada Lovelace via acme.com", so it passes SPF, DKIM and DMARC.
- **Reply-To is the original sender**, so replying from Gmail goes straight to them. To reply *as* your address from Gmail, add it under Gmail's "Send mail as" with Delivrie's [SMTP settings](/docs/smtp).
- Attachments are included, up to 10 MB in total.
- Each forward counts as one sent email and appears in **Emails** with the tag `auto_forward`.
- Messages flagged as spam or carrying a virus aren't forwarded, and the domain must be verified for sending.
- The email still arrives in Delivrie: the Inbox, the API and `email.received` webhooks work as before.

## Make your app's emails replyable

Set `reply_to` to a receiving address when you send, and customer replies come back to Delivrie:

```json
{ "from": "Acme <orders@mail.acme.com>", "reply_to": "support@in.acme.com", "to": "ada@example.com", "subject": "Your order is confirmed", "html": "..." }
```

## How long received mail is kept

Received email and Inbox replies are kept for 30 days on every plan. After that the message body and attachments are deleted; the sender, subject and thread stay. Save anything you need longer from the `email.received` webhook.

## Spam and security checks

Each received email's `received` event records the receiving server's spam, virus, SPF, DKIM and DMARC verdicts. Check them before acting on mail automatically, especially for messages that trigger actions in your app.
