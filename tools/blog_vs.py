"""'X vs Y' comparison posts, built from the prices on each alternative page (tools/build_site.py, tools/alts_more.py).
Each post compares two providers and shows Delivrie as a third option. Cells we have no published figure for say so."""

D = "Dec 28, 2026"
NA = "Not on its pricing page"

P = {
  "Resend": {"slug": "resend", "alt": "/resend-alternative", "checked": "5 December 2026",
    "Free plan": "3,000 emails a month, 100 a day", "10,000 emails": "$20 (Pro, 50,000 included)", "20,000 emails": "$20 (Pro)",
    "50,000 emails": "$20 (Pro)", "100,000 emails": "$65 (Pro + 50,000 extra), or $90 (Scale)", "Extra emails, per 1,000": "$0.90",
    "Logs and content kept": "30 days", "Receiving email": "Yes, with a shared inbox", "Newsletters and broadcasts": "Yes, contacts price not listed",
    "SMTP relay": "Yes", "MCP server": "Yes",
    "is": "a developer-first email API known for its clean API and React Email.",
    "pros": ["A free plan that keeps sending 3,000 emails a month", "Sending regions in the US, Ireland, Brazil and Japan", "A large developer community and React Email"],
    "pick": "you want a well-known developer API, send under 3,000 emails a month for free, or need US, Brazil or Japan sending regions"},
  "SendGrid": {"slug": "sendgrid", "alt": "/sendgrid-alternative", "checked": "28 December 2026",
    "Free plan": "60-day trial, 100 a day, then sending stops", "10,000 emails": "$19.95 (Essentials, 50,000)", "20,000 emails": "$19.95 (Essentials)",
    "50,000 emails": "$19.95 (Essentials)", "100,000 emails": "$34.95 (Essentials), or $89.95 (Pro, with a dedicated IP)", "Extra emails, per 1,000": NA,
    "Logs and content kept": NA, "Receiving email": "Inbound Parse webhook", "Newsletters and broadcasts": "Marketing Campaigns, a separate plan",
    "SMTP relay": "Yes", "MCP server": NA,
    "is": "Twilio's email platform, one of the largest senders in the world.",
    "pros": ["Low prices at 50,000 to 100,000 emails a month", "A dedicated IP included on the $89.95 Pro plan", "Many years running very large senders"],
    "pick": "you send 50,000 to 100,000 emails a month, want a dedicated IP on a mid-priced plan, or your procurement team wants a long track record"},
  "Mailgun": {"slug": "mailgun", "alt": "/mailgun-alternative", "checked": "28 December 2026",
    "Free plan": "3,000 emails a month, 100 a day", "10,000 emails": "$15 (Basic)", "20,000 emails": NA, "50,000 emails": "$35 (Foundation)",
    "100,000 emails": "$90 (Scale)", "Extra emails, per 1,000": "$1.10 to $1.80", "Logs and content kept": "1 day on Free and Basic, 5 on Foundation, 30 on Scale",
    "Receiving email": "Inbound routes (1 on Free, 5 on Basic, all from Foundation)", "Newsletters and broadcasts": "Not part of Mailgun Send",
    "SMTP relay": "Yes", "MCP server": NA,
    "is": "a long-running email API from Sinch, popular with developers for its routing and validation tools.",
    "pros": ["Email address validation", "A dedicated IP from 100,000 emails a month", "Phone support and SSO on its Scale plan"],
    "pick": "you need address validation, a dedicated IP at 100,000 emails, or phone support and SSO"},
  "Postmark": {"slug": "postmark", "alt": "/postmark-alternative", "checked": "28 December 2026",
    "Free plan": "100 emails a month", "10,000 emails": "$15 (Basic), $16.50 (Pro), $18 (Platform)", "20,000 emails": NA, "50,000 emails": NA,
    "100,000 emails": NA, "Extra emails, per 1,000": "$1.20 to $1.80", "Logs and content kept": "45 days, up to 365 as an add-on",
    "Receiving email": "On Pro and Platform", "Newsletters and broadcasts": "Broadcast streams sent from your code",
    "SMTP relay": "Yes", "MCP server": NA,
    "is": "a transactional email service from ActiveCampaign, known for fast, reliable delivery.",
    "pros": ["A long reputation for fast transactional delivery", "45 days of message history, up to 365 as an add-on", "A free developer plan of 100 emails a month"],
    "pick": "delivery speed is your top concern, you need long message history, or you send fewer than 100 emails a month"},
  "Amazon SES": {"slug": "amazon-ses", "alt": "/amazon-ses-alternative", "checked": "28 December 2026",
    "Free plan": "Up to $200 of AWS Free Tier credits for new AWS customers", "10,000 emails": "$1 à la carte, $1.60 on Essentials",
    "20,000 emails": "$2 à la carte, $3.20 on Essentials", "50,000 emails": "$5 à la carte, $8 on Essentials", "100,000 emails": "$10 à la carte, $16 on Essentials",
    "Extra emails, per 1,000": "$0.10 à la carte, $0.16 on Essentials", "Logs and content kept": "Event logs need your own setup (SNS, S3 or CloudWatch)",
    "Receiving email": "Receiving rules that store mail in S3 or call Lambda", "Newsletters and broadcasts": "Not included",
    "SMTP relay": "Yes", "MCP server": NA,
    "is": "Amazon's raw email sending service, the lowest-cost option on AWS.",
    "pros": ["The lowest price per email", "Fits apps already running on AWS", "Scales to very high volume in many regions"],
    "pick": "you send very high volume, already run on AWS and have engineers to build logs, templates and event handling"},
  "Brevo": {"slug": "brevo", "alt": "/brevo-alternative", "checked": "13 November 2026",
    "Free plan": "300 emails a day, with a “Sent with Brevo” footer", "10,000 emails": NA, "20,000 emails": "$32 (Starter)", "50,000 emails": NA,
    "100,000 emails": "$82 (Starter)", "Extra emails, per 1,000": "Move up a plan", "Logs and content kept": NA,
    "Receiving email": NA, "Newsletters and broadcasts": "Yes, a full marketing suite", "SMTP relay": "Yes", "MCP server": "Yes",
    "is": "a marketing suite (formerly Sendinblue) with email, SMS, WhatsApp and a CRM.",
    "pros": ["SMS and WhatsApp in the same account", "A built-in CRM", "Landing pages, forms and a campaign builder for marketers"],
    "pick": "your marketing team wants one suite for email, SMS, WhatsApp and a CRM"},
  "Loops": {"slug": "loops", "alt": "/loops-alternative", "checked": "28 December 2026",
    "Free plan": "Up to 1,000 contacts and 4,000 sends a month, with a “Powered by Loops” footer", "10,000 emails": "Priced by contacts", "20,000 emails": "Priced by contacts",
    "50,000 emails": "Priced by contacts", "100,000 emails": "Priced by contacts", "Extra emails, per 1,000": "Unlimited sends on Growth, from $49 for 5,000 contacts",
    "Logs and content kept": NA, "Receiving email": NA, "Newsletters and broadcasts": "Yes, built around them", "SMTP relay": NA, "MCP server": "Claude, ChatGPT and Codex integrations",
    "is": "an email platform for SaaS companies, built around newsletters and lifecycle email, priced by contacts.",
    "pros": ["Unlimited sends on Growth, so small lists emailed often cost less", "A free plan for up to 1,000 contacts", "A visual editor made for marketers"],
    "pick": "you have a small list that you email very often, or your marketers want a visual editor first"},
  "Mailchimp": {"slug": "mailchimp", "alt": "/mailchimp-transactional-alternative", "checked": "28 December 2026",
    "Free plan": "Free under 250 contacts", "10,000 emails": "Priced by contacts", "20,000 emails": "Priced by contacts",
    "50,000 emails": "Priced by contacts", "100,000 emails": "Priced by contacts",
    "Extra emails, per 1,000": "Plans send 10 to 15 times your contact count a month; overages past that",
    "Logs and content kept": NA, "Receiving email": NA, "Newsletters and broadcasts": "Yes, its core product: Essentials from $13, Standard from $20, Premium from $350 a month",
    "SMTP relay": "Through Mailchimp Transactional, a paid add-on", "MCP server": NA,
    "is": "the best-known email marketing platform, from Intuit.",
    "pros": ["A mature campaign builder, templates and automations for marketers", "Over 300 integrations", "A large ecosystem of agencies and tutorials"],
    "pick": "your marketing team wants the most familiar email marketing tool with a large integration ecosystem"},
}

US = {"Free plan": "First month free: 4,000 emails to anyone, 500 a day", "10,000 emails": "$4.90 (Basic + 2,000 extra)", "20,000 emails": "$10 (Starter)",
      "50,000 emails": "$20 (Pro, 60,000)", "100,000 emails": "$38 (Pro + 40,000 extra)", "Extra emails, per 1,000": "$0.40 to $0.45",
      "Logs and content kept": "30 days on every plan", "Receiving email": "Inbox with threads, drafts and an inbox agent",
      "Newsletters and broadcasts": "Included, with 2,500 to 25,000 contacts", "SMTP relay": "Yes, ports 587 and 465", "MCP server": "Yes, 106 tools with OAuth"}
ROWS = list(US.keys())

PAIRS = [("Resend", "SendGrid"), ("Resend", "Postmark"), ("SendGrid", "Mailgun"), ("Postmark", "SendGrid"), ("Amazon SES", "SendGrid"),
         ("Resend", "Amazon SES"), ("Mailgun", "Postmark"), ("Resend", "Loops"), ("Resend", "Brevo"), ("Brevo", "Mailchimp")]


def _post(a, b):
    A, B = P[a], P[b]
    slug = f"{A['slug']}-vs-{B['slug']}"
    rows = [[r, A[r], B[r], US[r]] for r in ROWS if not (A[r] == NA and B[r] == NA)]
    body = [
      ("p", f"<b>{a}</b> is {A['is']} <b>{b}</b> is {B['is']} Both send transactional email through an API and SMTP, but they differ on price, free plans, logs and what comes beyond sending. Here's how they compare, with <a href=\"/\">Delivrie</a> as a third option."),
      ("h", f"{a} vs {b} at a glance"),
      ("table", (["", a, b, "Delivrie"], rows)),
      ("p", f"Prices in US dollars from each company's pricing page ({a}: {A['checked']}, {b}: {B['checked']}). They change, so check before you buy. “{NA}” means we couldn't find a published figure."),
      ("h", f"Where {a} is stronger"),
      ("ul", A["pros"]),
      ("h", f"Where {b} is stronger"),
      ("ul", B["pros"]),
      ("h", f"Choose {a} if…"),
      ("p", f"…{A['pick']}."),
      ("h", f"Choose {b} if…"),
      ("p", f"…{B['pick']}."),
      ("h", "A third option: Delivrie"),
      ("p", f"If neither fits, Delivrie costs less at most volumes ($4.90 for 10,000 emails, $38 for 100,000), keeps 30 days of logs on every plan, and includes an inbox, broadcasts and automations. It's also built for AI agents: an MCP server, a Claude Code plugin, and API keys with daily limits, recipient rules and approval for big sends. Its API matches Resend's request shape, so moving takes one line."),
      ("ul", [f"<a href=\"{A['alt']}\">Delivrie vs {a}</a>", f"<a href=\"{B['alt']}\">Delivrie vs {b}</a>", "<a href=\"/compare\">Compare all providers</a>", "<a href=\"/blog/what-is-an-email-api\">How to choose an email API</a>"]),
      ("faq", [(f"Is {a} or {b} better?", f"It depends on how you send. Choose {a} if {A['pick']}. Choose {b} if {B['pick']}."),
               (f"Is {a} cheaper than {b}?", (f"At 100,000 emails a month, {a} costs {A['100,000 emails']} and {b} costs {B['100,000 emails']}, from their pricing pages. Delivrie costs $38 at that volume."
                    if NA not in (A['100,000 emails'], B['100,000 emails']) and not B['100,000 emails'].startswith("Priced") else
                    f"They price differently: see the table above. {a}: {A['100,000 emails']} at 100,000 emails a month; {b}: {B['100,000 emails'].lower() if B['100,000 emails'].startswith('Priced') else B['100,000 emails']}. Delivrie costs $38 at that volume.")),
               (f"What is a good alternative to {a} and {b}?", "Delivrie: an email API and SMTP relay with 30 days of logs, an inbox, broadcasts and automations on every plan, and an MCP server and agent-safe API keys, from $4 a month.")]),
    ]
    return {"slug": slug, "cat": "Compare", "date": D, "mins": 6,
            "title": f"{a} vs {b}: pricing, features and which to choose",
            "seo_title": f"{a} vs {b} (2027): pricing, features and a cheaper option",
            "lede": f"{a} vs {b} compared on price at 10,000 to 100,000 emails, free plans, logs, inbound email and AI agent support, with a third option.",
            "body": body}


POSTS = [_post(a, b) for a, b in PAIRS]
