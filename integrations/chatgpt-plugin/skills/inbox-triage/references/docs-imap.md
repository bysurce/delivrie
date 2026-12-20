<!-- Generated from https://delivrie.io/docs/imap by tools/skills_publish.py. Edit the docs, not this file. -->
# IMAP

Read an inbox from any mail app or IMAP library at imap.delivrie.io:993, with the inbox's address as the username and an API key as the password.

Every inbox can be read over IMAP, so any mail app (Apple Mail, Thunderbird, Outlook) or IMAP library (Python's `imaplib`, `imapflow`, `go-imap`) can work with it, with no Delivrie code. Pair it with the [SMTP relay](/docs/smtp) to send.

## Settings

| | |
| --- | --- |
| Server | `imap.delivrie.io` |
| Port | `993` (TLS) |
| Username | The inbox's address, e.g. `research-bot@agents.delivrie.io` |
| Password | A Delivrie API key that can use that inbox: a key [limited to the inbox or its pod](/docs/inbox#one-key-per-inbox), or a full access key |
| Outgoing (SMTP) | `smtp.delivrie.io`, port `465` (TLS) or `587` (STARTTLS), the same key as the password |

Use a key limited to the inbox when you can: if it leaks, only that inbox is exposed. After 8 wrong logins from one address, logins are refused for 15 minutes.

## Folders

| Folder | What's in it |
| --- | --- |
| `INBOX` | Open conversations' incoming mail |
| `Archive` | Archived (closed) conversations |
| `Spam` | Spam, including mail the inbox's [receive list](/docs/inbox#allow-and-block-lists) doesn't allow |
| `Trash` | Deleted conversations |
| `Sent` | Mail sent from the inbox's address (by the API, replies, SMTP or the dashboard) |

The folders are fixed: you can't create or rename them. Mail apps that save a copy of what they send to Sent are told it worked, and the copy is dropped, since Delivrie already has the email in Sent.

## How it maps to the Inbox

- **Flags** are kept per message. Marking a message read (`\Seen`) marks its conversation read in the dashboard, and the other way round for new mail.
- **Moving** a message (`MOVE`, or `COPY` then delete) moves its whole conversation, as in the dashboard.
- **Deleting** (`\Deleted` then `EXPUNGE`) moves the conversation to Trash. Deleting from Trash or Sent removes the message from IMAP only; Delivrie keeps the email for its normal [retention](/docs/limits).
- **New mail** shows up on `NOOP` or within about 15 seconds while the app is in `IDLE`. For instant notice in your own code, use [live events](/docs/live-events) or [webhooks](/docs/webhooks).
- Messages are rebuilt from what Delivrie stored (headers, text, HTML and attachments kept for 30 days), so their bytes never change, but they aren't the exact original bytes.

## Python example

```python
import imaplib, email, os

m = imaplib.IMAP4_SSL("imap.delivrie.io", 993)
m.login("research-bot@agents.delivrie.io", os.environ["DELIVRIE_INBOX_KEY"])
m.select("INBOX")
_, data = m.uid("search", None, "UNSEEN")
for uid in data[0].split():
    _, msg = m.uid("fetch", uid, "(RFC822)")
    mail = email.message_from_bytes(msg[0][1])
    print(mail["From"], mail["Subject"])
m.logout()
```

## Supported

`CAPABILITY`, `LOGIN`, `AUTHENTICATE PLAIN`, `LIST`/`LSUB` (with special-use flags), `STATUS`, `SELECT`, `EXAMINE`, `FETCH` and `UID FETCH` (`FLAGS`, `UID`, `INTERNALDATE`, `RFC822.SIZE`, `ENVELOPE`, `BODYSTRUCTURE`, `BODY[...]` and `BODY.PEEK[...]` with sections and partial ranges, `RFC822`), `SEARCH` and `UID SEARCH` (flags, dates, `UID`, `FROM`, `TO`, `SUBJECT`, `TEXT`, `BODY`, `HEADER`, `OR`, `NOT`, sizes), `STORE`, `COPY`, `MOVE`, `EXPUNGE`, `UID EXPUNGE`, `CLOSE`, `UNSELECT`, `IDLE`, `NOOP`, `NAMESPACE`, `ID`, `LITERAL+`, `LOGOUT`.
