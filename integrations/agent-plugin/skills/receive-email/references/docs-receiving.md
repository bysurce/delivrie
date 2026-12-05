<!-- Generated from https://delivrie.io/docs/receiving by tools/skills_publish.py. Edit the docs page, not this file. -->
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

Delivrie doesn't offer IMAP or POP3, so a mail app can't connect to it directly. Instead, turn on **Forward a copy** on the domain's Receiving page and every email the domain receives is also sent to the inboxes you choose, up to 5.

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
