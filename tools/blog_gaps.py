"""Guides for searches that Search Console showed people already find Delivrie for (sub-accounts, threading, inbox and SMTP APIs)."""

D = "Dec 28, 2026"

SUB_CREATE = """curl -X POST https://delivrie.io/api/sub-accounts \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "Acme Corp", "client_id": "cus_123", "metadata": { "plan": "pro" } }'"""

SUB_ACT = """# Add your customer's domain
curl -X POST https://delivrie.io/api/domains \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Delivrie-Account: cus_123" \\
  -H "Content-Type: application/json" -d '{ "name": "mail.acme.com" }'

# Send from it
curl -X POST https://delivrie.io/api/emails \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Delivrie-Account: cus_123" \\
  -H "Content-Type: application/json" \\
  -d '{ "from": "Acme <hello@mail.acme.com>", "to": "ada@example.com", "subject": "Hi", "text": "Hello" }'"""

THREADS = """# Conversations that need a reply
curl -G https://delivrie.io/api/inbox/threads \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  --data-urlencode "needs_reply=true"

# One conversation, every message as text, oldest first
curl https://delivrie.io/api/inbox/threads/$THREAD_ID \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY"

# Reply in the same thread
curl -X POST https://delivrie.io/api/inbox/threads/$THREAD_ID/reply \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "text": "Thanks, Ada. Your refund is on its way." }'"""

INBOX = """curl -X POST https://delivrie.io/api/inboxes \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "username": "support-acme", "name": "Support" }'
# → { "address": "support-acme@agents.delivrie.io", ... }"""

POSTS = [
  {"slug": "sub-accounts-api", "cat": "Guides", "date": D, "mins": 6,
   "title": "Sub-accounts API: give every customer their own email account",
   "seo_title": "Sub-accounts API for email: one account per customer",
   "lede": "Build email into your product with sub-accounts: each customer gets their own domains, inboxes, contacts, keys and logs, managed from your account with one API key.",
   "body": [
     ("p", "If your product sends email for your customers (a CRM, a booking tool, an AI agent platform), each customer needs their own domain, reputation, contacts and logs, kept apart from everyone else's. A <b>sub-accounts API</b> gives you that without opening a new email provider account per customer."),
     ("h", "What a sub-account is"),
     ("p", "In Delivrie, a sub-account is a separate account with its own domains, inboxes, contacts, templates, webhooks, API keys and logs. You create and manage it from your account with your own key. Sub-accounts have no members or billing of their own: their sending counts toward your plan and your invoice."),
     ("table", (["Plan", "Sub-accounts"], [["Basic", "None"], ["Starter", "3"], ["Pro", "25"], ["Scale", "250"], ["Enterprise", "Unlimited"]])),
     ("h", "Create one per customer"),
     ("code", [("cURL", SUB_CREATE, "sh")]),
     ("p", "<code>client_id</code> is your own reference, such as your customer's id. Creating again with the same <code>client_id</code> returns the existing sub-account, so it's safe to retry. The response includes a full access key for that sub-account only, shown once; pass <code>\"create_api_key\": false</code> to skip it."),
     ("h", "Act inside a sub-account"),
     ("p", "Use your own key and name the sub-account in the <code>Delivrie-Account</code> header, by its id or your <code>client_id</code>. Every endpoint then works inside it:"),
     ("code", [("cURL", SUB_ACT, "sh")]),
     ("h", "Manage them"),
     ("table", (["Request", "What it does"],
                [["<code>GET /sub-accounts</code>", "List them, filtered by <code>client_id</code> or <code>status</code>"],
                 ["<code>GET /sub-accounts/{id}</code>", "One, with this month's emails, domains and inboxes"],
                 ["<code>PATCH /sub-accounts/{id}</code>", "Rename it, change metadata, or close it (its keys stop working; data stays)"],
                 ["<code>POST /sub-accounts/{id}/api-keys</code>", "A new full access key for it"],
                 ["<code>DELETE /sub-accounts/{id}</code>", "Delete it and everything in it"]])),
     ("h", "Sub-accounts or pods?"),
     ("p", "Use a <b>sub-account</b> when each customer needs their own domains, contacts and sending reputation. Use a <b>pod</b> (a group of inboxes) when you only need to keep inboxes apart, for example one pod of agent inboxes per customer, with a key that reaches only that pod."),
     ("p", "Full details are in the <a href=\"/docs/sub-accounts\">sub-accounts docs</a>."),
     ("faq", [("What is a sub-account in an email API?", "A separate account inside your provider account, with its own domains, contacts, keys and logs, that you create and manage through the API for one of your customers."),
              ("How many sub-accounts can I create on Delivrie?", "3 on Starter, 25 on Pro, 250 on Scale and unlimited on Enterprise. Basic has none."),
              ("Who pays for a sub-account's emails?", "You do. Sub-accounts are on your plan, and their sending counts toward your monthly allowance."),
              ("Can I act inside a sub-account with my own key?", "Yes. Send your full access key with the Delivrie-Account header set to the sub-account's id or your client_id.")])]},

  {"slug": "email-threading-api", "cat": "Guides", "date": D, "mins": 6,
   "title": "Email threading API: build a unified inbox in your product",
   "seo_title": "Email threading API: build a unified inbox inside your SaaS",
   "lede": "How email threading works (Message-ID, In-Reply-To and References), and how to build a unified inbox inside your product with a threads API instead of parsing raw mail.",
   "body": [
     ("p", "Support tools, CRMs and AI agents all need the same thing: incoming email grouped into conversations, with replies that land in the same thread in the customer's mail app. Building that from raw inbound email is harder than it looks. An <b>email threading API</b> does it for you."),
     ("h", "How email threading works"),
     ("p", "Every email has a <code>Message-ID</code> header. A reply carries <code>In-Reply-To</code> (the message it answers) and <code>References</code> (the chain before it). Mail apps use these headers to group messages, and fall back to the subject line when they're missing."),
     ("p", "In Delivrie, a received message joins an existing thread when it's a reply to an earlier message (its <code>In-Reply-To</code> or <code>References</code> header points at one), or when the same person writes to the same address with the same subject within 30 days. Replies you send through the API carry the right headers, so they stay in the same conversation for your customer."),
     ("h", "The API"),
     ("code", [("cURL", THREADS, "sh")]),
     ("p", "Each thread has an inbox, a contact, a subject, a snippet, unread status, labels, an assignee and a folder (<code>open</code>, <code>archived</code>, <code>spam</code> or <code>trash</code>). <code>needs_reply</code> is true when the latest message is from the contact."),
     ("h", "Build a unified inbox"),
     ("ol", ["Add a receiving domain (an MX record on a subdomain such as <code>in.yourapp.com</code>), or use instant addresses on agents.delivrie.io.",
             "Create an inbox per address: <code>support@</code>, <code>sales@</code>, or one per customer or agent.",
             "List threads in your UI with <code>GET /inbox/threads</code>, filtered by inbox, label, assignee or <code>needs_reply</code>.",
             "Show a conversation with <code>GET /inbox/threads/:id</code> and reply with <code>POST /inbox/threads/:id/reply</code>.",
             "Stay live with webhooks such as <code>inbox.email.received</code> and <code>inbox.thread.updated</code>, or a WebSocket."]),
     ("h", "Let an agent draft replies"),
     ("p", "Each inbox can have an agent that labels conversations, filters spam and drafts replies for a person to approve. If you run your own agent, read threads as data and save drafts with <code>POST /inbox/drafts</code> so a person reviews before anything goes out. Delivrie screens every received email for prompt injection and marks risky ones."),
     ("p", "More in the <a href=\"/docs/inbox\">Inbox docs</a>."),
     ("faq", [("How does email threading work?", "Replies carry In-Reply-To and References headers that point at earlier messages' Message-ID. Mail apps and threading APIs use them to group messages, falling back to the subject line."),
              ("How do I build a unified inbox inside a SaaS product?", "Receive email on your domain, create an inbox per address, and use a threads API to list conversations, show messages and reply in the same thread, with webhooks to stay up to date."),
              ("Will my replies stay in the same thread for the customer?", "Yes. Replies sent through Delivrie's reply endpoint carry the right threading headers.")])]},

  {"slug": "inbox-api", "cat": "Guides", "date": D, "mins": 5,
   "title": "Inbox API: create inboxes and receive email programmatically",
   "seo_title": "Inbox API: create email inboxes and receive email with code",
   "lede": "Create email inboxes with one API call, receive and read email programmatically, and reply from code or an AI agent, with keys that reach only one inbox.",
   "body": [
     ("p", "An <b>inbox API</b> lets your code create email addresses and read what arrives, without running a mail server. It's what you need for support inboxes in your product, AI agents with their own address, test accounts that must receive a code, or bulk inbox creation for many customers."),
     ("h", "Create an inbox"),
     ("code", [("cURL", INBOX, "sh")]),
     ("p", "With no domain, the inbox gets an address on agents.delivrie.io straight away. To use your own domain, add a receiving domain and pass <code>address</code>, such as <code>support@in.acme.com</code>. Creating many inboxes is a loop over the same call; group them into pods to keep each customer's inboxes apart."),
     ("h", "Receive and read email"),
     ("ul", ["<b>Webhooks:</b> subscribe to <code>email.received</code> or <code>inbox.email.received</code> and your code runs on every new message.",
             "<b>Live events:</b> a WebSocket that streams new mail as it arrives.",
             "<b>Polling:</b> <code>GET /inbox/threads</code> and <code>GET /inbox/threads/:id</code> return conversations with messages as plain text.",
             "<b>IMAP:</b> every inbox can be read by any mail client or library that speaks IMAP."]),
     ("h", "Reply from code"),
     ("p", "Reply in the same thread with <code>POST /inbox/threads/:id/reply</code>, or save a draft for a person to approve. Each inbox can send from its own address, up to a daily limit per agents.delivrie.io address that depends on your plan; your own domains have no daily limit."),
     ("h", "Keep each inbox separate"),
     ("p", "Create API keys with <code>inbox</code> set to one address (or <code>pod</code> for a group). That key can read and answer only that inbox and send only from its address. It's the safe way to hand an inbox to an AI agent. See <a href=\"/blog/give-ai-agent-email-address\">How to give an AI agent its own email address</a>."),
     ("faq", [("How do I create an email inbox with an API?", "Call POST /inboxes with a username and name. Without a domain you get an address on agents.delivrie.io; with a receiving domain you choose the address."),
              ("How do I receive emails programmatically?", "Subscribe a webhook to email.received, stream live events over a WebSocket, poll the threads API, or read the inbox over IMAP."),
              ("Can I create inboxes in bulk?", "Yes. Call the create inbox endpoint in a loop, and group inboxes into pods so each customer's are kept apart. Plans include 10 to 5,000 inboxes.")])]},

  {"slug": "smtp-api", "cat": "Guides", "date": D, "mins": 5,
   "title": "SMTP vs API: when to use an SMTP relay and when to use an email API",
   "seo_title": "SMTP API and SMTP relay: settings, ports and when to use each",
   "lede": "Send email over SMTP or an HTTP API with the same account: SMTP settings and ports, when each is the better choice, and how logs and limits work for both.",
   "body": [
     ("p", "“SMTP API” usually means one of two things: an SMTP relay you point your app at, or an email API that also accepts SMTP. Delivrie has both, on every plan, sharing the same logs, webhooks, suppressions and limits."),
     ("h", "SMTP settings"),
     ("table", (["Setting", "Value"],
                [["Host", "<code>smtp.delivrie.io</code>"], ["Port", "<code>587</code> with STARTTLS, or <code>465</code> with SSL/TLS"],
                 ["Alternative ports", "<code>2587</code> and <code>2465</code>, for hosts that block the usual ones"],
                 ["Username", "<code>delivrie</code>"], ["Password", "A Delivrie API key (a sending access key is enough)"]])),
     ("h", "When to use SMTP"),
     ("ul", ["The app only has an SMTP setting: WordPress, Ghost, Supabase Auth, Keycloak, printers and legacy apps.",
             "Your framework already sends through SMTP (Django's send_mail, Rails Action Mailer, Laravel Mail) and you don't want to change code.",
             "You need standard mail headers passed through untouched."]),
     ("h", "When to use the API"),
     ("ul", ["New code: one HTTPS request, clear JSON errors and an email id back.",
             "You want templates, scheduling, tags, batch sends and idempotency keys.",
             "You send from serverless functions, where SMTP connections are slow or blocked."]),
     ("h", "What's the same for both"),
     ("p", "SMTP mail gets the same limits, logs, webhooks and suppressions as the API. Tag SMTP messages with an <code>X-Delivrie-Tags</code> header to filter them later, and each message is sent once even if your app retries, based on its <code>Message-ID</code>. See <a href=\"/docs/smtp\">SMTP</a> and <a href=\"/blog/what-is-an-email-api\">What is an email API</a>."),
     ("faq", [("What is an SMTP relay?", "A mail server that accepts email from your app over SMTP and delivers it for you, handling authentication, retries and reputation."),
              ("Which SMTP port should I use?", "587 with STARTTLS, or 465 with SSL/TLS. If your host blocks both, use 2587 or 2465."),
              ("Is an API or SMTP better for sending email?", "For new code, an API is usually faster and gives clearer errors. SMTP is best for apps that only offer an SMTP setting. Delivrie supports both.")])]},
]
