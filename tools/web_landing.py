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
      <h1>Email API and skills<br>for your <span class="w-rot" data-words="agents,team,customers,business">agents</span>_</h1>
      <p class="lede">Send, receive and automate email with one API. Set it up from your coding agent in a minute.</p>
      <div class="btns"><a class="w-btn primary" href="/signup">Start for free</a><a class="w-btn secondary" href="/docs">Read the docs</a></div>
      <div class="avail"><span class="w-eyebrow w-d">Available in</span>{marks}<span class="also w-m">Also in Cursor and Codex</span></div>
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
# Third item: the shorter line the phone layout (8.1) uses; None = desktop only.
SKILLS = [("send", "send-email", "Send transactional email from templates, with retries and idempotency", "Templates, retries and idempotency"),
          ("inbox", "inbox-triage", "Read new threads, draft replies and flag what needs a human", "Drafts replies, flags what needs a human"),
          ("users", "broadcasts", "Write, segment and schedule a broadcast for review", None),
          ("globe", "domain-setup", "Add a domain and configure DNS at your provider", "Adds DNS at your provider"),
          ("check", "deliverability-check", "Find bounces, blocks and spam signals and explain why", "Explains bounces and spam"),
          ("zap", "automations", "Build an event-driven journey from plain words", None)]
PLUGIN_STEPS = {
    "Claude Code": ["/plugin marketplace add bysurce/delivrie", "/plugin install delivrie@delivrie"],
    "Cursor": ["Settings → Plugins → add marketplace bysurce/delivrie", "Install delivrie"],
    "Codex": ["codex plugin marketplace add bysurce/delivrie", "Enable Delivrie in /plugins"],
}

def skills():
    cards = "".join(f'<div class="w-skill{"" if m else " w-d"}"><div class="h">{icon(ic)}<span>{E(n)}</span></div><p><span class="w-d">{E(d)}</span><span class="w-m">{E(m or "")}</span></p></div>' for ic, n, d, m in SKILLS)
    steps = lambda agent: "".join(
        f'<div class="step"><p>Step {i + 1}</p><div class="row"><code>{E(c)}</code><span class="sp"></span><button type="button" class="w-copy" data-copy="{E(c)}" aria-label="Copy step {i + 1}">{icon("copy")}</button></div></div>'
        for i, c in enumerate(PLUGIN_STEPS[agent]))
    picker = "".join(f'<button type="button" role="menuitemradio" aria-checked="{"true" if a == "Claude Code" else "false"}" data-plugin="{E(a)}">{E(a)}</button>' for a in PLUGIN_STEPS)
    panes = "".join(f'<div class="steps" data-plugin-pane="{E(a)}"{"" if a == "Claude Code" else " hidden"}>{steps(a)}</div>' for a in PLUGIN_STEPS)
    return f"""<section class="w-sec w-skills" id="skills">
  <div class="top">
    <div class="l">
      <h2><span class="w-d">Built for your coding agent_</span><span class="w-m">Equip your agents with email skills</span></h2>
      <p class="p w-m">Install the plugin once. Your agent can send, read and fix email without leaving your editor.</p>
      <p class="p w-d">Drop the Delivrie Claude Code plugin into your coding agent: <code class="chip">/plugin install delivrie@delivrie</code> loads skills for sending, inbox triage and deliverability, so it can ship email without leaving your editor. Run <code class="chip">/delivrie-setup</code> to keep them current.</p>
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
    return f"""<section class="w-sec w-stack w-d" id="stack">
  <h2 class="w-h2">Everything you need to send email_</h2>
  <div class="grid">{c}</div>
</section>"""


# Phone-only sections (Figma 8.1 · Landing, 838:7051).
# ---------------------------------------------------------------- guardrails (755:77)
def guardrails():
    steps = [("01", "Give a scoped key", "Make a key for one agent, one domain and a daily limit. Revoke it any time."),
             ("02", "Check and send", "Delivrie checks the rules, holds risky sends for approval, and sends the rest."),
             ("03", "Log every email", "Each email is tied to the agent that sent it, so you always know who did what.")]
    st = "".join(f'<div class="st"><p class="n">{n}</p><p class="t">{t}</p><p class="d w-d">{d}</p></div>' for n, t, d in steps)
    return f"""<section class="w-sec w-guard w-m" id="guardrails">
  <span class="w-badge-ic w-d">{icon("lock")}</span>
  <div class="head"><h2 class="w-h2">Safe by design<span class="w-d"> with Guardrails</span></h2>
    <p><span class="w-d">Agents send through Delivrie without ever holding your API key</span><span class="w-m">Agents never hold your API key</span>, and anything risky waits for a person.</p>
    <a class="w-link w-d" href="/docs/api-keys#guardrails">Learn about Guardrails <span>→</span></a></div>
  <div class="card">
    <div class="dg w-d" role="img" aria-label="An agent uses a scoped key reference; Delivrie checks its Guardrails and rules before the email reaches the inbox, and every email is logged against the agent.">
      <span class="node agent">{icon("sparkle")}Agent</span>
      <span class="ref"><i></i>key: haven-send</span>
      <span class="cap" style="left:322px;top:40px">Scoped key reference</span>
      <span class="num" style="left:290px;top:36px">01</span>
      <div class="box"><span class="cap" style="left:11px;top:7px">Delivrie</span>
        <span class="node gr">{icon("lock")}Guardrails</span><span class="ok">Checked</span>
        <div class="rules"><div class="rh">{icon("list")}Rules</div>
          <div class="rr"><span>daily limit</span><b>2,000</b></div><div class="rr"><span>broadcasts &gt;1k</span><b>needs approval</b></div><div class="rr"><span>from domains</span><b>mail.haven.app</b></div></div></div>
      <span class="node inbox">{icon("inbox")}Inbox</span>
      <i class="ln" style="left:234px;top:80px;width:56px;height:1px"></i><i class="ln" style="left:428px;top:80px;width:102px;height:1px"></i>
      <span class="num" style="left:470px;top:74px">02</span>
      <i class="ln" style="left:666px;top:84px;width:234px;height:1px"></i><i class="ln" style="left:665px;top:274px;width:1px;height:30px"></i>
      <i class="ln" style="left:190px;top:303px;width:476px;height:1px"></i><i class="ln" style="left:190px;top:104px;width:1px;height:200px"></i>
      <span class="num" style="left:380px;top:295px">03</span>
      <span class="cap" style="left:410px;top:314px">Logged against the agent</span>
    </div>
    <div class="steps">{st}</div>
  </div>
</section>"""


# ---------------------------------------------------------------- teams (755:195): the Insights overview, drawn at the
# hero screenshot's scale and shrunk to 90.33% (the Figma frame is 1084 × 677.5).
def insights_screen():
    rail = "".join(f'<span class="ri{" on" if n == "chart" else ""}">{icon(n)}{"<b class=badge>2</b>" if i == 1 else ""}</span>' for i, n in enumerate(["mail", "inbox", "send", "template", "workflow", "users", "chart", "globe", "code"]))
    nav = [("Reports", [("chart", "Overview", True), ("check", "Deliverability", False), ("mail", "Engagement", False), ("send", "Broadcasts", False), ("zap", "Automations", False)]),
           ("Saved", [("inbox", "Weekly digest", False), ("alert", "Bounce watch", False)]), ("More", [("sparkle", "AI Tools", None)])]
    panel = ""
    for label, items in nav:
        panel += f'<p class="lbl">{label}</p>'
        for ic, t, on in items:
            panel += (f'<span class="ni row"><span class="nl">{icon(ic)}<span>{t}</span></span><span class="chev">{icon("chevron-right")}</span></span>' if on is None
                      else f'<span class="ni{" on" if on else ""}"><span class="nl">{icon(ic)}<span>{t}</span></span></span>')
    stats = [("Sent", "184,210", "+12% vs Oct", ""), ("Delivered", "99.2%", "182,736", ""), ("Opened", "48.6%", "−3.1 pts", ""), ("Clicked", "9.4%", "+0.6 pts", ""), ("Bounced", "1.8%", "+1.1 pts", "red")]
    st = "".join(f'<div class="stat"><span class="k">{k}</span><span class="v {c}">{v}</span><span class="s">{s}</span></div>' for k, v, s, c in stats)
    bars = ""
    for i in range(30):
        x = (3.01 + i * 11.785) / 0.90333
        tall = i in (21, 22, 23)
        y1, h1, y2, h2 = (32.37, 57.964, 7.53, 24.842) if tall else (82.05, 8.281, 77.54, 4.517)
        bars += f'<i style="left:{x:.2f}px;top:{y1 / .90333:.2f}px;height:{h1 / .90333:.2f}px;background:#fde050"></i><i style="left:{x:.2f}px;top:{y2 / .90333:.2f}px;height:{h2 / .90333:.2f}px;background:#a5aaf9"></i>'
    tops = [("Sign-in code", "61,204", "72%"), ("Order confirmation", "38,880", "64%"), ("November newsletter", "24,112", "41%"), ("Invoice", "12,006", "58%")]
    top = "".join(f'<div class="x"><span>{a}</span><span class="sp"></span><span class="m">{b}</span><span class="m p">{c}</span></div>' for a, b, c in tops)
    return f"""<div class="w-shot2" aria-hidden="true"><div class="w-app insights">
  <div class="rail"><span class="ws">H</span><span class="gap"></span>{rail}<span class="grow"></span>
    <span class="ri">{icon("bell")}</span><span class="ri">{icon("gear")}</span><span class="ri ai">{icon("sparkle")}<b class="badge">3</b></span><span class="me">AM</span></div>
  <div class="app">
    <div class="panel"><div class="ph"><span>Insights</span></div>{panel}</div>
    <div class="main">
      <div class="hd"><span class="t">Overview</span><span class="sp"></span>
        <span class="btn sel">{icon("calendar")}Last 30 days<span class="gap15"></span>{icon("chevron-down")}</span><span class="btn sel">{icon("globe")}All domains<span class="gap15"></span>{icon("chevron-down")}</span>
        <span class="btn">{icon("sparkle")}Ask AI</span><span class="btn">{icon("download")}Export</span></div>
      <div class="body">
        <div class="stats">{st}</div>
        <div class="cc"><div class="ch"><b>Sent and opened</b><span class="sp"></span><span class="lg"><i style="background:#fde050"></i>Sent</span><span class="lg"><i style="background:#7fa8f5"></i>Opened</span></div>
          <img src="/assets/web/insights-line.svg" width="833.33" height="166.67" alt="">
          <div class="axis"><span>Nov 1</span><span>Nov 8</span><span>Nov 15</span><span>Nov 22</span><span>Nov 30</span></div></div>
        <div class="two"><div class="cc"><div class="ch"><b>Bounces by day</b></div><div class="bars"><s style="top:0"></s><s style="top:33.33px"></s><s style="top:65.83px"></s><s class="base" style="top:99.17px"></s>{bars}</div></div>
          <div class="cc top"><b>Top emails</b>{top}</div></div>
      </div>
    </div>
  </div>
</div></div>"""

def teams():
    return f"""<section class="w-sec w-teams w-m" id="teams">
  <h2 class="w-h2">Delivrie for teams<span class="w-d">: email your whole company trusts</span></h2>
  <p class="w-sub">Roles, SSO, audit logs and approvals.<span class="w-d"> Built for developers, run by everyone.</span></p>
  <a class="w-link w-d" href="/contact-sales" data-sales>Talk to sales <span>→</span></a>
  <div class="frame">{insights_screen()}</div>
</section>"""
