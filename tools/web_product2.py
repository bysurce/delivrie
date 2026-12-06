"""Product pages for Templates, Broadcasts, Automations and Inbox, in the layout of Figma 3.2 · Product · Emails
(761:447): a hero, the code next to what it produces, six feature cards and four figures.

Everything said here is what the product does today (content/docs/templates.md, broadcasts.md, automations.md,
inbox.md); the previews are illustrations with example data.
"""
from web import E, icon
from web_product import phero, codebox, cards, screening_section

BTNS = lambda docs: f'<div class="cta"><a class="w-btn primary" href="/signup">Start for free</a><a class="w-btn secondary" href="{docs}">Read the docs</a></div>'
GLOW = (580, 450, 482)


def _page(eyebrow, h1, lede, docs, code_h2, tabs, preview, feat_h2, feats, stats, eyebrow_nums="On every plan"):
    st = "".join(f'<div class="s"><b>{a}</b><span>{b}</span></div>' for a, b in stats)
    return phero(eyebrow, h1, lede, BTNS(docs), GLOW) + f"""
<section class="w-sec w-send" id="how">
  <h2 class="w-h2">{code_h2}</h2>
  <div class="row">{codebox(tabs)}{preview}</div>
</section>
<section class="w-sec w-feat" id="features">
  <h2 class="w-h2">{feat_h2}</h2>
  {cards(feats)}
</section>
<section class="w-sec w-nums" id="numbers">
  <p class="w-eyebrow">{eyebrow_nums}</p>
  <div class="stats">{st}</div>
</section>"""


# ================================================================ Templates
def templates_body():
    tabs = [
        ("cURL", """# Create it once…
curl -X POST https://delivrie.io/api/templates \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"alias": "order-confirmation",
       "subject": "Order {{order_id}} confirmed",
       "html": "<p>Hi {{first_name|there}}, order {{order_id}} is on its way.</p>"}'

# …publish a version, then send it by alias
curl -X POST https://delivrie.io/api/templates/order-confirmation/publish \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY\"""", "sh"),
        ("Node.js", """await delivrie.emails.send({
  to: 'ada@northwind.io',
  template: {
    id: 'order-confirmation',
    variables: { first_name: 'Ada', order_id: 'KR-20931' },
  },
});""", "js"),
        ("Claude Code", """> Make an order confirmation template in our brand
  with the order number, total and a track button

● delivrie.create_template  alias: 'order-confirmation'
  Draft ready in the editor · 3 variables""", "text"),
    ]
    vars_ = lambda s: s.replace("{{", '<code>{{').replace("}}", "}}</code>")
    preview = f"""<div class="w-mailprev w-tplprev" aria-label="A template with its variables and published versions">
  <div class="h"><span class="av">H</span><b>order-confirmation</b><span class="w-badge green"><i></i>Published v3</span></div>
  <p class="t">{vars_("Thanks for your order, {{first_name}}!")}</p>
  <p class="d">{vars_("Order {{order_id}} is confirmed. Total: {{total}}.")}<br>Ships within 2 working days.</p>
  <span class="w-btn primary">Track your order</span>
  <div class="tl"><p class="x"><i>●</i><span>v3 · Added a returns line</span><span class="sp"></span><code>Published</code></p>
    <p class="x dim"><i>●</i><span>v2 · New logo</span><span class="sp"></span><code>2 days ago</code></p>
    <p class="x dim"><i>●</i><span>v1 · First version</span><span class="sp"></span><code>1 week ago</code></p></div></div>"""
    return _page("Templates", "Design once,<br class=w-d> send from anywhere",
                 "Build emails in the visual or HTML editor, publish a version, and send by alias from your code, the API or your coding agent.",
                 "/docs/templates", "Publish it. Send it by name", tabs, preview, "Templates your whole team can work on",
                 [("template", "Visual and HTML editor", "Design in the editor or paste your own HTML. Both send the same email."),
                  ("code", "Variables with fallbacks", "Fill in {{first_name|there}} and any data you pass when you send."),
                  ("layers", "Versions", "Edits don’t go out until you publish. Every version is kept, so you can roll back."),
                  ("sparkle", "Your brand kit", "Set your logo, colours and font once. New templates start in your brand."),
                  ("list", "22 ready-made templates", "Receipts, sign-in links, password resets, invoices and more to start from."),
                  ("edit", "Edited by agents", "Claude Code edits templates live in the editor through the email-content skill.")],
                 [("22", "ready-made templates"), ("1 alias", "to send from any language"), ("Every", "version kept for roll back"), ("Free", "on every plan")])


# ================================================================ Broadcasts
def broadcasts_body():
    tabs = [
        ("cURL", """# 1. Create a draft for a segment
curl -X POST https://delivrie.io/api/broadcasts \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"name": "November newsletter",
       "from": "Haven <news@haven.app>",
       "subject": "What we shipped in November",
       "segment_id": "SEGMENT_ID",
       "html": "<p>Hi {{first_name|there}}, …</p>"}'

# 2. Send it now, or schedule it
curl -X POST https://delivrie.io/api/broadcasts/BROADCAST_ID/send \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"scheduled_at": "2026-12-08T08:00:00Z"}'""", "sh"),
        ("Node.js", """const { id } = await delivrie.broadcasts.create({
  name: 'November newsletter',
  from: 'Haven <news@haven.app>',
  subject: 'What we shipped in November',
  segmentId: 'SEGMENT_ID',
  html: '<p>Hi {{first_name|there}}, …</p>',
});

await delivrie.broadcasts.send(id, { scheduledAt: '2026-12-08T08:00:00Z' });""", "js"),
    ]
    bar = lambda label, n, pct: f'<div class="bar"><span>{label}</span><span class="sp"></span><b>{n}</b><i style="--p:{pct}%"></i></div>'
    preview = f"""<div class="w-mailprev w-bcprev" aria-label="A sent broadcast with its results">
  <div class="h"><span class="av">H</span><b>November newsletter</b><span class="w-badge green"><i></i>Sent</span></div>
  <p class="d">To <b>Customers</b> · topic <b>Product updates</b> · 9,882 recipients</p>
  <div class="bars">{bar("Delivered", "9,804", 99)}{bar("Opened", "4,611", 47)}{bar("Clicked", "1,288", 13)}{bar("Unsubscribed", "21", 1)}</div>
  <div class="tl"><p class="x"><i>●</i><span>Most clicked: “See what’s new”</span><span class="sp"></span><code>842 clicks</code></p></div></div>"""
    return _page("Broadcasts", "Newsletters people<br class=w-d> actually open",
                 "Send announcements and newsletters to a segment, with each person’s name filled in and their own unsubscribe link. Schedule it, or send now.",
                 "/docs/broadcasts", "Write it once. Everyone gets their own", tabs, preview, "Everything a newsletter needs",
                 [("users", "Segments", "Send to the contacts that match, like customers on a plan or people in a city."),
                  ("tag", "Topics", "People opt out of one kind of email without leaving them all."),
                  ("mail", "One-click unsubscribe", "Every email gets its own unsubscribe link and the headers Gmail and Yahoo require."),
                  ("send", "Test sends", "Send a test to up to five inboxes and check it on your phone first."),
                  ("clock", "Scheduling", "Pick a time, or send now. Cancel a scheduled send and it goes back to a draft."),
                  ("chart", "Results per person", "Delivered, opened, clicked, bounced and unsubscribed, plus every clicked link.")],
                 [("2,500", "to 25,000 contacts included with your plan"), ("$20", "a month adds 5,000 contacts"), ("$40", "a month adds 10,000 contacts"), ("5", "test inboxes per send")],
                 eyebrow_nums="Broadcasts at a glance")


# ================================================================ Automations
def automations_body():
    tabs = [
        ("cURL", """# Your app sends an event…
curl -X POST https://delivrie.io/api/events \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"event": "user.signed_up", "email": "ada@northwind.io",
       "data": {"plan": "free", "first_name": "Ada"}}'

# …and a live automation starts a run for Ada
curl -X POST https://delivrie.io/api/automations \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"name": "Welcome series",
       "trigger": {"event": "user.signed_up"},
       "steps": [{"type": "send", "template_id": "welcome"},
                 {"type": "wait", "amount": 2, "unit": "days"},
                 {"type": "send", "template_id": "getting-started-tips"}],
       "publish": true}'""", "sh"),
        ("Node.js", """await delivrie.events.send({
  event: 'user.signed_up',
  email: 'ada@northwind.io',
  data: { plan: 'free', first_name: 'Ada' },
});""", "js"),
    ]
    node = lambda ic, kind, title, sub="", cls="": f'<div class="nd {cls}"><span class="hd"><i>{icon(ic)}</i>{kind}</span><b>{title}</b>{f"<small>{sub}</small>" if sub else ""}</div>'
    preview = f"""<div class="w-flow" aria-label="A welcome automation: an event, an email, a wait, a condition and two branches">
  {node("zap", "Trigger", "user.signed_up", "Each contact once", "y")}<span class="ln"></span>
  {node("mail", "Email", "Send “Welcome”", "welcome · published")}<span class="ln"></span>
  {node("clock", "Wait", "Wait 2 days")}<span class="ln"></span>
  {node("split", "Condition", "plan is free")}
  <div class="br"><div><span class="lbl">Yes</span>{node("mail", "Email", "Send “Upgrade tips”")}</div><div><span class="lbl">No</span>{node("mail", "Email", "Send “Getting started”")}</div></div>
  <p class="runs"><i></i>1,240 contacts in this automation</p></div>"""
    return _page("Automations", "Emails that send<br class=w-d> themselves",
                 "Your app sends an event like user.signed_up, and a welcome series, a trial nudge or a receipt goes out on its own, with waits and branches in between.",
                 "/docs/automations", "One event starts the journey", tabs, preview, "Journeys without a marketing suite",
                 [("zap", "Event triggers", "Start on any event from your app, or when someone joins a segment."),
                  ("clock", "Waits", "Pause for minutes, hours, days or weeks between steps."),
                  ("split", "Conditions and branches", "Branch on event data or contact properties, like their plan."),
                  ("template", "Your templates", "Each email step sends a published template with the event’s data."),
                  ("refresh", "Once or every time", "Choose whether a contact goes through once or each time it happens."),
                  ("play", "Test runs", "Run it for one address first, without touching your stats.")],
                 [("30", "steps per automation"), ("32 KB", "of data on each event"), ("1 call", "to start a run"), ("Every", "plan, Free included")])


# ================================================================ Inbox
def inbox_body():
    tabs = [
        ("cURL", """# Conversations waiting on you
curl "https://delivrie.io/api/inbox/threads?needs_reply=true" \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY"

# Reply in the thread (it lands in the customer’s conversation)
curl -X POST https://delivrie.io/api/inbox/threads/THREAD_ID/reply \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -d '{"text": "Hi Maya, your refund went out today."}'""", "sh"),
        ("Claude Code", """> Answer the support threads about refunds

● delivrie.list_inbox_threads  needs_reply: true
● delivrie.create_draft  3 replies waiting for your review""", "text"),
    ]
    preview = f"""<div class="w-mailprev w-inprev" aria-label="A conversation with a reply drafted by the inbox agent">
  <div class="h"><span class="av">M</span><b>Maya Chen</b><span class="w-badge">Refunds</span><span class="sp"></span><span class="tm">support@in.haven.app</span></div>
  <p class="t">Where’s my refund?</p><p class="d">I returned order KR-20871 last week and haven’t seen the money yet.</p>
  <div class="draft"><span class="who">{icon("sparkle")}Drafted by the agent · check the date before sending</span>
    <p>Hi Maya, we received your return on Monday. Refunds reach your card within 5 working days, so you’ll see it by Friday.</p>
    <span class="acts"><span class="w-btn primary">Send</span><span class="w-btn secondary">Edit</span></span></div></div>"""
    return _page("Inbox", "An inbox your team<br class=w-d> and agents share",
                 "Every address gets its own inbox. An agent reads each new email, sorts it and drafts a reply, and a person on your team decides what to send.",
                 "/docs/inbox", "Read, sort and reply from anywhere", tabs, preview, "Built for answering customers",
                 [("inbox", "An inbox per address", "support@, sales@ or billing@ on your domain, each with its own settings."),
                  ("sparkle", "An agent that drafts", "It drafts replies for review and never sends on its own."),
                  ("tag", "Labels and spam", "The agent sorts with your labels and moves scams to Spam."),
                  ("users", "Assign and share", "Hand a conversation to a teammate. Drafts save as you type."),
                  ("edit", "Internal notes", "Comment on a conversation. Notes are never emailed."),
                  ("search", "Gmail-style search", "Search by sender, label, date and more, from the dashboard or the API.")],
                 [("100", "agent runs a month on Free"), ("5", "forward addresses per agent"), ("30 days", "to keep a thread together"), ("0", "replies sent without a person")],
                 eyebrow_nums="Inbox at a glance").replace('<section class="w-sec w-nums"', screening_section().lstrip() + '\n<section class="w-sec w-nums"', 1)
