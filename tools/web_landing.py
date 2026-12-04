"""Landing page (Figma 1.1 · Landing, 750:233)."""
from web import E, icon, install_pill, agents_row

# ---------------------------------------------------------------- hero (750:234)
ROWS = [
    ("ada@example.com", "Your order KR-20931 is confirmed", "order", "2 min ago", "Delivered", "green"),
    ("tom.baker@outlook.com", "Reset your password", "auth", "14 min ago", "Opened", "green"),
    ("zoe@bellamy.co", "Welcome to Haven", "onboarding", "1 hour ago", "Bounced", "red"),
    ("emma.n@yahoo.com", "Your Haven receipt #KR-20918", "order", "2 hours ago", "Clicked", "green"),
    ("240 recipients", "Spring sale starts today", "cursor-dev", "3 hours ago", "Held", "amber"),
    ("nina@northpay.com", "Invoice INV-0042 is ready", "billing", "5 hours ago", "Delivered", "green"),
    ("ethan@tidepay.io", "November product updates", "broadcast", "Yesterday", "Complained", "red"),
    ("hannah.y@gmail.com", "Your order has shipped", "order", "Yesterday", "Delayed", "amber"),
    ("li.wei@proton.me", "Your order has shipped", "order", "2 days ago", "Suppressed", "purple"),
]
TABS = [("mail", "Emails"), ("inbox", "Inbox"), ("send", "Broadcasts"), ("workflow", "Automations"), ("sparkle", "Agents")]

# The dashboard sidebar (Figma Delivrie/Sidebar, 995:44602), as in 766:652.
SIDEBAR = [(None, [("mail", "Emails", None), ("inbox", "Inbox", "2"), ("send", "Broadcasts", None), ("template", "Templates", None), ("workflow", "Automations", None)]),
           ("Audience", [("users", "Contacts", None), ("layers", "Segments", None)]),
           ("Insights", [("chart", "Metrics", None), ("sparkle", "AI activity", "3")]),
           ("Configure", [("globe", "Domains", None), ("code", "Developers", None), ("gear", "Settings", None)])]

def _sidebar(active):
    item = lambda ic, t, n: f'<span class="ni{" on" if t == active else ""}">{icon(ic)}<span class="tx">{E(t)}</span>{f"<span class=count>{n}</span>" if n else ""}</span>'
    out = f'<div class="side"><div class="ws"><span class="av">H</span><b>Haven</b>{icon("chevron-down")}<span class="sp"></span><span class="ib">{icon("search")}</span><span class="ib">{icon("edit")}</span></div><span class="gap"></span>'
    for label, items in SIDEBAR:
        if label: out += f'<p class="grp">{label}</p>'
        out += "".join(item(*i) for i in items)
    return out + (f'<span class="fill"></span>{item("bell", "Notifications", None)}{item("help", "Help", None)}'
                  '<div class="me"><span class="av">AM</span><span class="who"><b>Alex Morgan</b><span>alex@haven.app</span></span></div></div>')


def _hd(title, count, buttons):
    return f'<div class="hd"><span class="t">{E(title)}</span>{f"<span class=n>({count})</span>" if count else ""}<span class="sp"></span>{buttons}</div>'


def _screen_emails():
    rows = "".join(
        f'<div class="r"><span class="to">{E(a)}</span><span class="subj">{E(s)}</span><span class="sp"></span>'
        f'<span class="tag"><i></i>{E(t)}</span><span class="when">{E(w)}</span><span class="st {c}">{E(st)}</span></div>' for a, s, t, w, st, c in ROWS)
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn">{icon("filter")}Filters</span><span class="btn sel">{icon("calendar")}Last 30 days<span class="gap15"></span>{icon("chevron-down")}</span><span class="btn y">{icon("plus")}Send email</span>'
    tabs = '<div class="etabs"><span class="on">All emails<i>48k</i></span><span>Delivered</span><span>Opened</span><span>Held for approval<i>3</i></span><span>Bounced<i>4</i></span><span>Suppressed</span></div>'
    return "Emails", f'<div class="main">{_hd("Emails", "48,220", btns)}{tabs}<div class="rows">{rows}</div></div>'


def _screen_inbox():
    threads = [("Ada Okafor", "Where is my order KR-20931?", "2 min", True, "Draft ready"), ("Tom Baker", "Refund for a damaged item", "18 min", False, "Needs approval"),
               ("Zoe Bellamy", "Can I change my delivery address?", "1 h", False, ""), ("Nina Park", "Invoice for November", "3 h", False, ""), ("Li Wei", "Thanks, all sorted!", "Yesterday", False, "")]
    tl = "".join(f'<div class="th{" on" if on else ""}"><span class="av">{n[0]}</span><span class="tx"><b>{E(n)}</b><span>{E(sj)}</span></span><span class="tm">{t}{f"<i>{E(b)}</i>" if b else ""}</span></div>' for n, sj, t, on, b in threads)
    conv = f"""<div class="conv"><p class="cs">Where is my order KR-20931?</p>
  <div class="msg"><span class="av">A</span><div><b>Ada Okafor <span>support@haven.app · 2 min ago</span></b><p>Hi, I ordered a week ago and haven’t had a shipping email yet. Can you check?</p></div></div>
  <div class="msg draft"><span class="av ai">{icon("sparkle")}</span><div><b>Inbox agent <span>Draft · checked order KR-20931</span></b><p>Hi Ada, your order left our warehouse this morning. Here’s your tracking link: it should arrive by Thursday. Sorry for the wait!</p>
    <div class="acts"><span class="btn y">{icon("send")}Approve and send</span><span class="btn">Edit</span></div></div></div></div>"""
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn sel">{icon("mail")}All inboxes<span class="gap15"></span>{icon("chevron-down")}</span>'
    return "Inbox", f'<div class="main">{_hd("Needs reply", "4", btns)}<div class="split"><div class="threads">{tl}</div>{conv}</div></div>'


def _screen_broadcasts():
    rows = [("December product updates", "All customers", "Scheduled", "amber", "Dec 4, 09:00", "12,480", "—"), ("Holiday sale starts today", "Shoppers · EU", "Sending", "green", "Now", "6,210", "—"),
            ("November product updates", "All customers", "Sent", "green", "Nov 28", "11,932", "48.6%"), ("Your year with Haven", "Active this year", "Sent", "green", "Nov 21", "9,104", "61.2%"),
            ("Black Friday early access", "VIP", "Sent", "green", "Nov 20", "1,204", "72.4%"), ("Welcome to the beta", "Beta testers", "Draft", "", "—", "320", "—")]
    body = "".join(f'<div class="r b"><span class="nm">{E(n)}</span><span class="sg">{icon("users")}{E(sg)}</span><span class="sp"></span><span class="st {c or "grey"}">{E(st)}</span>'
                   f'<span class="when">{E(w)}</span><span class="num">{E(rc)}</span><span class="num">{E(op)}</span></div>' for n, sg, st, c, w, rc, op in rows)
    head = '<div class="r b h"><span class="nm">Name</span><span class="sg">Segment</span><span class="sp"></span><span>Status</span><span class="when">When</span><span class="num">Recipients</span><span class="num">Opened</span></div>'
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn">{icon("filter")}Filters</span><span class="btn y">{icon("plus")}New broadcast</span>'
    return "Broadcasts", f'<div class="main">{_hd("Broadcasts", "24", btns)}<div class="rows">{head}{body}</div></div>'


def _screen_automations():
    node = lambda kind, ic, title, sub, cls="": f'<div class="nd {cls}"><span class="k"><i class="{kind}">{icon(ic)}</i>{kind.title()}</span><b>{E(title)}</b>{f"<small>{E(sub)}</small>" if sub else ""}</div>'
    canvas = f"""<div class="canvas">{node("trigger", "zap", "When user.created", "Event · from your app")}<i class="v"></i>
  {node("email", "mail", "Send “Welcome”", "welcome · published")}<i class="v"></i>{node("wait", "clock", "Wait 2 days", "")}<i class="v"></i>
  {node("condition", "info", "Opened “Welcome”?", "Yes / No", "sel")}<i class="v"></i>
  <div class="br"><div>{node("email", "mail", "Send “Getting started”", "getting-started")}</div><div>{node("email", "mail", "Send “Need a hand?”", "need-a-hand")}<i class="v"></i>{node("exit", "x", "End", "")}</div></div></div>"""
    btns = f'<span class="btn">{icon("send")}Test run</span><span class="btn y">Publish</span>'
    return "Automations", f'<div class="main">{_hd("Welcome series", "", btns)}{canvas}</div>'


def _screen_agents():
    apps = [("claude", "Claude Code", "send · read", "Sent 14 test emails today", "green", "Active"), ("cursor", "Cursor", "send · read · manage", "Edited template “Welcome”", "green", "Active"),
            ("codex", "Codex", "read", "Checked DNS for mail.haven.app", "grey", "Idle")]
    cards = "".join(f'<div class="ag"><img src="/assets/clients/{k}.svg" alt="" width="18" height="18"><span class="tx"><b>{E(n)}</b><span>{E(a)}</span></span><span class="scope">{E(sc)}</span><span class="st {c}">{E(st)}</span></div>' for k, n, sc, a, c, st in apps)
    held = f"""<div class="held"><p class="lbl2">Waiting for a person</p>
  <div class="hr"><span class="tx"><b>Broadcast to 12,480 contacts</b><span>Claude Code · “December product updates” · over the 1,000 limit</span></span><span class="btn">Review</span><span class="btn y">Approve</span></div>
  <div class="hr"><span class="tx"><b>New sending domain: offers.haven.app</b><span>Cursor · needs an admin</span></span><span class="btn">Review</span><span class="btn y">Approve</span></div></div>"""
    btns = f'<span class="btn">{icon("lock")}Guardrails</span><span class="btn y">{icon("plus")}Connect an agent</span>'
    return "AI activity", f'<div class="main">{_hd("Connected apps", "3", btns)}<div class="agents">{cards}{held}</div></div>'


SCREENS = [_screen_emails, _screen_inbox, _screen_broadcasts, _screen_automations, _screen_agents]


def product_screen():
    panes = ""
    for i, fn in enumerate(SCREENS):
        active, inner = fn()
        panes += f'<div class="w-app" id="w-hero-pane-{i}" role="tabpanel"{"" if i == 0 else " hidden"}>{_sidebar(active)}<div class="app">{inner}</div></div>'
    return f'<div class="w-shot">{panes}</div>'

def hero():
    from web import AGENT_MARKS
    size = {"claude": (18.75, 20), "cursor": (17.557, 20), "codex": (20, 20), "v0": (28, 14)}
    marks = "".join(f'<img class="{k}" src="{src}" alt="{n}" width="{size[k][0]}" height="{size[k][1]}">' for k, n, src in AGENT_MARKS)
    tabs = "".join(f'<button type="button" role="tab" class="tab{" on" if i == 0 else ""}{" w-d" if t == "Automations" else ""}" aria-selected="{"true" if i == 0 else "false"}" aria-controls="w-hero-pane-{i}">{icon(ic)}<span>{t}</span></button>' for i, (ic, t) in enumerate(TABS))
    return f"""<section class="w-hero">
  <div class="w-glow"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="w-hero-in">
    <div class="copy">
      <h1>Email API and skills<br>for your agents_</h1>
      <p class="lede">Send, receive and automate email with one API. Set it up from your coding agent in a minute.</p>
      <div class="w-m">{install_pill()}</div>
      <div class="btns"><a class="w-btn primary" href="/signup">Start for free</a><a class="w-btn secondary" href="/docs">Read the docs</a></div>
      <div class="avail"><span class="w-eyebrow">Available in</span>{marks}</div>
    </div>
    <div class="tabs" role="tablist" aria-label="Product">{tabs}</div>
    {product_screen()}
  </div>
</section>"""

# ---------------------------------------------------------------- works with (750:357)
def works():
    return f"""<section class="w-works" aria-label="Works with">
  <p class="w-eyebrow"><span class="w-d">Works with the agents you already use</span><span class="w-m">Works with the agents you use</span></p>
  <div class="row">
    <img src="/assets/web/partners/claude-wordmark.png" alt="Claude" width="121" height="28">
    <img src="/assets/web/partners/cursor-wordmark.svg" alt="Cursor" width="110" height="26">
    <span class="pt"><img src="/assets/web/partners/codex.png" alt="" width="26" height="26"><b class="codex">Codex</b></span>
    <img src="/assets/web/partners/v0.png" alt="v0" width="48" height="24">
    <span class="pt w-d"><img src="/assets/web/partners/vscode.png" alt="" width="24.5" height="24"><b class="vsc">Visual Studio Code</b></span>
    <img src="/assets/web/partners/zapier.png" alt="Zapier" width="111" height="30">
    <img src="/assets/web/partners/n8n.png" alt="n8n" width="111" height="30">
  </div>
</section>"""

# ---------------------------------------------------------------- skills (752:27)
# The plugin's real skills (integrations/agent-plugin/skills); the design's placeholder names don't exist.
# Figma 752:27. The plugin's skills plus its MCP server cover each of these.
SKILLS = [("send", "send-email", "Send transactional email from templates, with retries and idempotency"),
          ("inbox", "inbox-triage", "Read new threads, draft replies and flag what needs a human"),
          ("users", "broadcasts", "Write, segment and schedule a broadcast for review"),
          ("globe", "domain-setup", "Add a domain and configure DNS at your provider"),
          ("check", "deliverability-check", "Find bounces, blocks and spam signals and explain why"),
          ("zap", "automations", "Build an event-driven journey from plain words")]
PLUGIN_STEPS = {
    "Claude Code": ["/plugin marketplace add bysurce/delivrie", "/plugin install delivrie@delivrie"],
    "Cursor": ["Settings → Plugins → add marketplace bysurce/delivrie", "Install delivrie"],
    "Codex": ["codex plugin marketplace add bysurce/delivrie", "Enable Delivrie in /plugins"],
}

def skills():
    cards = "".join(f'<div class="w-skill"><div class="h">{icon(ic)}<span>{E(n)}</span></div><p>{E(d)}</p></div>' for ic, n, d in SKILLS)
    steps = lambda agent: "".join(
        f'<div class="step"><p>Step {i + 1}</p><div class="row"><code>{E(c)}</code><span class="sp"></span><button type="button" class="w-copy" data-copy="{E(c)}" aria-label="Copy step {i + 1}">{icon("copy")}</button></div></div>'
        for i, c in enumerate(PLUGIN_STEPS[agent]))
    picker = "".join(f'<button type="button" role="menuitemradio" aria-checked="{"true" if a == "Claude Code" else "false"}" data-plugin="{E(a)}">{E(a)}</button>' for a in PLUGIN_STEPS)
    panes = "".join(f'<div class="steps" data-plugin-pane="{E(a)}"{"" if a == "Claude Code" else " hidden"}>{steps(a)}</div>' for a in PLUGIN_STEPS)
    return f"""<section class="w-sec w-skills" id="skills">
  <div class="top">
    <div class="l">
      <h2>Built for your coding agent_</h2>
      <p class="p">Drop the Delivrie Claude Code plugin into your coding agent: <code class="chip">/plugin install delivrie@delivrie</code> loads skills for sending, inbox triage and deliverability, so it can ship email without leaving your editor. Run <code class="chip">/delivrie-setup</code> to keep them current.</p>
    </div>
    <div class="r" data-plugin-picker>
      <p class="w-eyebrow">Get the Delivrie plugin</p>
      <div class="selwrap"><button type="button" class="sel" aria-haspopup="menu" aria-expanded="false"><span data-plugin-name>Claude Code</span>{icon("chevron-down")}</button>
        <div class="w-install-menu" role="menu" hidden>{picker}</div></div>
      {panes}
    </div>
  </div>
  <div class="grid">{cards}</div>
</section>"""

# ---------------------------------------------------------------- stack (755:158)
def stack():
    cards = [("send", "#f2f2f4", "Emails", "The transactional API, SMTP relay and templates your app and agents send through.", "/product/emails"),
             ("inbox", "#7fa8f5", "Inbox", "Receive email into threads. An agent drafts replies; you approve.", "/product/inbox"),
             ("users", "#d68cf0", "Broadcasts", "Newsletters and announcements with segments, topics and one-click unsubscribe.", "/product/broadcasts"),
             ("zap", "#5ed08f", "Automations", "Journeys that start on an event and run steps, waits and branches.", "/product/automations")]
    c = "".join(f'<a class="c" href="{u}">{icon(ic)}<p class="t">{t}</p><p class="d">{E(d)}</p><span class="x">Explore {t}  →</span></a>' for ic, col, t, d, u in cards)
    return f"""<section class="w-sec w-stack" id="stack">
  <h2 class="w-h2">Everything you need to send email_</h2>
  <div class="grid">{c}</div>
</section>"""
