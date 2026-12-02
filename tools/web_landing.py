"""Landing page (Figma 1.1 · Landing, 750:233)."""
from web import E, icon, install_pill, agents_row

# ---------------------------------------------------------------- hero (750:234)
RAIL = ["mail", "inbox", "send", "template", "workflow", "users", "chart", "globe", "code"]
PANEL = [
    ("Statuses", [("list", "All emails", "48k", True), ("check-circle", "Delivered", None, False), ("eye", "Opened", None, False),
                  ("pause", "Held for approval", "3", False), ("x-circle", "Bounced", "4", False), ("ban", "Suppressed", None, False)]),
    ("Quick Filters", [("key", "API keys", ">", False), ("globe", "Domains", ">", False), ("tag", "Tags", ">", False)]),
    ("More", [("sparkle", "AI Tools", ">", False), ("inbox", "Receiving", "12", False), ("chart", "Analytics", None, False)]),
]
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

def _rail(active):
    rail = "".join(f'<span class="ri{" on" if n == active else ""}">{icon(n)}{"<b class=badge>2</b>" if i == 1 else ""}</span>' for i, n in enumerate(RAIL))
    return (f'<div class="rail"><span class="ws">H</span><span class="gap"></span>{rail}<span class="grow"></span>'
            f'<span class="ri">{icon("bell")}</span><span class="ri">{icon("gear")}</span><span class="ri ai">{icon("sparkle")}<b class="badge">3</b></span><span class="me">AM</span></div>')


def _panel(title, groups, action="plus"):
    out = f'<div class="panel"><div class="ph"><span>{E(title)}</span><span class="sp"></span><span class="ib">{icon(action)}</span></div>'
    for label, items in groups:
        out += f'<p class="lbl">{label}</p>'
        for ic, text, extra, on in items:
            tail = f'<span class="chev">{icon("chevron-right")}</span>' if extra == ">" else (f'<span class="count">{extra}</span>' if extra else "")
            out += f'<span class="ni{" on" if on else ""}{" row" if extra == ">" else ""}"><span class="nl">{icon(ic)}<span>{E(text)}</span></span>{tail}</span>'
    return out + "</div>"


def _hd(title, count, buttons):
    return f'<div class="hd"><span class="t">{E(title)}</span>{f"<span class=n>({count})</span>" if count else ""}<span class="sp"></span>{buttons}</div>'


def _screen_emails():
    rows = "".join(
        f'<div class="r"><span class="to">{E(a)}</span><span class="subj">{E(s)}</span><span class="sp"></span>'
        f'<span class="tag"><i></i>{E(t)}</span><span class="when">{E(w)}</span><span class="st {c}">{E(st)}</span></div>' for a, s, t, w, st, c in ROWS)
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn">{icon("filter")}Filters</span><span class="btn sel">{icon("calendar")}Last 30 days<span class="gap15"></span>{icon("chevron-down")}</span><span class="btn y">{icon("plus")}Send email</span>'
    return "mail", _panel("Emails", PANEL, "send") + f'<div class="main">{_hd("Emails", "48,220", btns)}<div class="rows">{rows}</div></div>'


def _screen_inbox():
    panel = _panel("Inbox", [("Views", [("inbox", "Needs reply", "4", True), ("users", "Assigned to me", "2", False), ("template", "Drafts", "3", False), ("check-circle", "Done", None, False)]),
                             ("Inboxes", [("mail", "support@haven.app", "3", False), ("mail", "billing@haven.app", "1", False), ("mail", "hello@haven.app", None, False)]),
                             ("Labels", [("tag", "Refunds", None, False), ("tag", "Shipping", None, False)])], "send")
    threads = [("Ada Okafor", "Where is my order KR-20931?", "2 min", True, "Draft ready"), ("Tom Baker", "Refund for a damaged item", "18 min", False, "Needs approval"),
               ("Zoe Bellamy", "Can I change my delivery address?", "1 h", False, ""), ("Nina Park", "Invoice for November", "3 h", False, ""), ("Li Wei", "Thanks, all sorted!", "Yesterday", False, "")]
    tl = "".join(f'<div class="th{" on" if on else ""}"><span class="av">{n[0]}</span><span class="tx"><b>{E(n)}</b><span>{E(sj)}</span></span><span class="tm">{t}{f"<i>{E(b)}</i>" if b else ""}</span></div>' for n, sj, t, on, b in threads)
    conv = f"""<div class="conv"><p class="cs">Where is my order KR-20931?</p>
  <div class="msg"><span class="av">A</span><div><b>Ada Okafor <span>support@haven.app · 2 min ago</span></b><p>Hi, I ordered a week ago and haven’t had a shipping email yet. Can you check?</p></div></div>
  <div class="msg draft"><span class="av ai">{icon("sparkle")}</span><div><b>Inbox agent <span>Draft · checked order KR-20931</span></b><p>Hi Ada, your order left our warehouse this morning. Here’s your tracking link: it should arrive by Thursday. Sorry for the wait!</p>
    <div class="acts"><span class="btn y">{icon("send")}Approve and send</span><span class="btn">Edit</span></div></div></div></div>"""
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn sel">{icon("mail")}All inboxes<span class="gap15"></span>{icon("chevron-down")}</span>'
    return "inbox", panel + f'<div class="main">{_hd("Needs reply", "4", btns)}<div class="split"><div class="threads">{tl}</div>{conv}</div></div>'


def _screen_broadcasts():
    panel = _panel("Broadcasts", [("Views", [("send", "All broadcasts", "24", True), ("template", "Drafts", "3", False), ("clock", "Scheduled", "2", False), ("check-circle", "Sent", "19", False)]),
                                  ("Audience", [("users", "Contacts", "12.4k", False), ("layers", "Segments", "8", False), ("list", "Topics", "4", False)])])
    rows = [("December product updates", "All customers", "Scheduled", "amber", "Dec 4, 09:00", "12,480", "—"), ("Holiday sale starts today", "Shoppers · EU", "Sending", "green", "Now", "6,210", "—"),
            ("November product updates", "All customers", "Sent", "green", "Nov 28", "11,932", "48.6%"), ("Your year with Haven", "Active this year", "Sent", "green", "Nov 21", "9,104", "61.2%"),
            ("Black Friday early access", "VIP", "Sent", "green", "Nov 20", "1,204", "72.4%"), ("Welcome to the beta", "Beta testers", "Draft", "", "—", "320", "—")]
    body = "".join(f'<div class="r b"><span class="nm">{E(n)}</span><span class="sg">{icon("users")}{E(sg)}</span><span class="sp"></span><span class="st {c or "grey"}">{E(st)}</span>'
                   f'<span class="when">{E(w)}</span><span class="num">{E(rc)}</span><span class="num">{E(op)}</span></div>' for n, sg, st, c, w, rc, op in rows)
    head = '<div class="r b h"><span class="nm">Name</span><span class="sg">Segment</span><span class="sp"></span><span>Status</span><span class="when">When</span><span class="num">Recipients</span><span class="num">Opened</span></div>'
    btns = f'<span class="btn ic">{icon("search")}</span><span class="btn">{icon("filter")}Filters</span><span class="btn y">{icon("plus")}New broadcast</span>'
    return "send", panel + f'<div class="main">{_hd("Broadcasts", "24", btns)}<div class="rows">{head}{body}</div></div>'


def _screen_automations():
    panel = _panel("Automations", [("Views", [("workflow", "All automations", "6", True), ("zap", "Live", "3", False), ("pause", "Paused", "1", False), ("template", "Drafts", "2", False)]),
                                   ("More", [("list", "Runs", "1,284", False), ("zap", "Events", "9", False), ("sparkle", "AI Tools", ">", False)])])
    node = lambda kind, ic, title, sub, cls="": f'<div class="nd {cls}"><span class="k"><i class="{kind}">{icon(ic)}</i>{kind.title()}</span><b>{E(title)}</b>{f"<small>{E(sub)}</small>" if sub else ""}</div>'
    canvas = f"""<div class="canvas">{node("trigger", "zap", "When user.created", "Event · from your app")}<i class="v"></i>
  {node("email", "mail", "Send “Welcome”", "welcome · published")}<i class="v"></i>{node("wait", "clock", "Wait 2 days", "")}<i class="v"></i>
  {node("condition", "info", "Opened “Welcome”?", "Yes / No", "sel")}<i class="v"></i>
  <div class="br"><div>{node("email", "mail", "Send “Getting started”", "getting-started")}</div><div>{node("email", "mail", "Send “Need a hand?”", "need-a-hand")}<i class="v"></i>{node("exit", "x", "End", "")}</div></div></div>"""
    btns = f'<span class="btn">{icon("send")}Test run</span><span class="btn y">Publish</span>'
    return "workflow", panel + f'<div class="main">{_hd("Welcome series", "", btns)}{canvas}</div>'


def _screen_agents():
    panel = _panel("AI Tools", [("Agents", [("sparkle", "Connected apps", "3", True), ("pause", "Held for approval", "2", False), ("list", "Agent activity", None, False)]),
                                ("Keys", [("key", "API keys", "5", False), ("lock", "Guardrails", None, False)])])
    apps = [("claude", "Claude Code", "send · read", "Sent 14 test emails today", "green", "Active"), ("cursor", "Cursor", "send · read · manage", "Edited template “Welcome”", "green", "Active"),
            ("codex", "Codex", "read", "Checked DNS for mail.haven.app", "grey", "Idle")]
    cards = "".join(f'<div class="ag"><img src="/assets/clients/{k}.svg" alt="" width="18" height="18"><span class="tx"><b>{E(n)}</b><span>{E(a)}</span></span><span class="scope">{E(sc)}</span><span class="st {c}">{E(st)}</span></div>' for k, n, sc, a, c, st in apps)
    held = f"""<div class="held"><p class="lbl2">Waiting for a person</p>
  <div class="hr"><span class="tx"><b>Broadcast to 12,480 contacts</b><span>Claude Code · “December product updates” · over the 1,000 limit</span></span><span class="btn">Review</span><span class="btn y">Approve</span></div>
  <div class="hr"><span class="tx"><b>New sending domain: offers.haven.app</b><span>Cursor · needs an admin</span></span><span class="btn">Review</span><span class="btn y">Approve</span></div></div>"""
    btns = f'<span class="btn">{icon("lock")}Guardrails</span><span class="btn y">{icon("plus")}Connect an agent</span>'
    return "sparkle", panel + f'<div class="main">{_hd("Connected apps", "3", btns)}<div class="agents">{cards}{held}</div></div>'


SCREENS = [_screen_emails, _screen_inbox, _screen_broadcasts, _screen_automations, _screen_agents]


def product_screen():
    panes = ""
    for i, fn in enumerate(SCREENS):
        active, inner = fn()
        panes += f'<div class="w-app" id="w-hero-pane-{i}" role="tabpanel"{"" if i == 0 else " hidden"}>{_rail(active)}<div class="app">{inner}</div></div>'
    return f'<div class="w-shot">{panes}</div>'

def hero():
    tabs = "".join(f'<button type="button" role="tab" class="tab{" on" if i == 0 else ""}{" w-d" if t == "Automations" else ""}" aria-selected="{"true" if i == 0 else "false"}" aria-controls="w-hero-pane-{i}">{icon(ic)}<span>{t}</span></button>' for i, (ic, t) in enumerate(TABS))
    return f"""<section class="w-hero">
  <div class="w-glow"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="w-hero-in">
    <div class="copy">
      <h1>Email API and skills<br>for your agents_</h1>
      <p class="lede"><span class="w-d">Send transactional email, broadcasts and automations from your app or your coding agent, with one API.</span><span class="w-m">Send email from your app or your coding agent, with one API.</span></p>
      {install_pill()}
      {agents_row()}
      <a class="w-btn primary w-m wide" href="/signup">Start for free</a><a class="w-btn secondary w-m wide" href="/docs">Read the docs</a>
    </div>
    <div class="mcp w-d"><div class="btns"><a class="w-round" href="/docs/mcp" aria-label="Connect Claude over MCP">{icon("sparkle")}</a><a class="w-round" href="/docs/mcp" aria-label="Connect your editor over MCP">{icon("code")}</a><a class="w-round" href="/docs/mcp" aria-label="Connect your mail client over MCP">{icon("mail")}</a></div>
      <a class="w-eyebrow" href="/docs/mcp">Or connect over MCP</a></div>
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
SKILLS = [("send", "send-email", "Add sending to any app with the right SDK, a verified sender, idempotency keys and test addresses", "SDKs, idempotency and test sends"),
          ("template", "email-content", "Write and edit templates and broadcasts live in the Delivrie editor", "Writes and edits your emails"),
          ("code", "email-webhooks", "React to deliveries, bounces and received mail, with signed webhooks", "Signed webhooks for every event"),
          ("refresh", "migrate-from-resend", "Move a codebase from Resend to Delivrie with the smallest change", "Switches from Resend in minutes")]
PROMPTS = ["Send a welcome email when someone signs up, using my brand colors, and test it.",
           "Why are emails to Outlook bouncing this week? Fix what you can.",
           "Reply to every inbox thread about refunds, but let me approve before sending."]
PLUGIN_STEPS = {
    "Claude Code": ["/plugin marketplace add bysurce/delivrie", "/plugin install delivrie@delivrie"],
    "Cursor": ["Settings → Plugins → add marketplace bysurce/delivrie", "Install delivrie"],
    "Codex": ["codex plugin marketplace add bysurce/delivrie", "Enable Delivrie in /plugins"],
}

def skills():
    cards = "".join(f'<div class="w-skill{"" if m else " w-d"}"><div class="h">{icon(ic)}<span>{E(n)}</span></div><p><span class="w-d">{E(d)}</span><span class="w-m">{E(m or "")}</span></p></div>' for ic, n, d, m in SKILLS)
    prompts = "".join(f'<div class="q"><span>{E(p)}</span><span class="sp"></span><button type="button" class="w-copy txt" data-copy="{E(p)}">Copy{icon("copy")}</button></div>' for p in PROMPTS)
    steps = lambda agent: "".join(
        f'<div class="step"><p>Step {i + 1}</p><div class="row"><code>{E(c)}</code><span class="sp"></span><button type="button" class="w-copy" data-copy="{E(c)}" aria-label="Copy step {i + 1}">{icon("copy")}</button></div></div>'
        for i, c in enumerate(PLUGIN_STEPS[agent]))
    picker = "".join(f'<button type="button" role="menuitemradio" aria-checked="{"true" if a == "Claude Code" else "false"}" data-plugin="{E(a)}">{E(a)}</button>' for a in PLUGIN_STEPS)
    panes = "".join(f'<div class="steps" data-plugin-pane="{E(a)}"{"" if a == "Claude Code" else " hidden"}>{steps(a)}</div>' for a in PLUGIN_STEPS)
    return f"""<section class="w-sec w-skills" id="skills">
  <div class="top">
    <div class="l">
      <h2>Equip your agents with email skills</h2>
      <p class="p w-m">Install the plugin once. Your agent can send, read and fix email without leaving your editor.</p>
      <p class="p w-d">Drop the Delivrie plugin into your coding agent: <code class="chip">/plugin install delivrie@delivrie</code> loads skills for sending, email content and webhooks, so it can ship email without leaving your editor. Run <code class="chip">/delivrie-setup</code> to connect your workspace.</p>
      <p class="w-eyebrow w-d">Marketplace</p>
      <div class="m w-d"><a class="w-round sm" href="/docs/agent-plugins" aria-label="Claude Code plugin">{icon("sparkle")}</a><a class="w-round sm" href="/docs/agent-plugins#cursor" aria-label="Cursor plugin">{icon("code")}</a><a class="w-round sm" href="/docs/agent-plugins#codex" aria-label="Codex plugin">{icon("layers")}</a>
        <a class="link" href="/docs/agent-plugins">Read the docs <span>→</span></a></div>
    </div>
    <div class="r w-d" data-plugin-picker>
      <p class="w-eyebrow">Get the Delivrie plugin</p>
      <div class="selwrap"><button type="button" class="sel" aria-haspopup="menu" aria-expanded="false"><span data-plugin-name>Claude Code</span>{icon("chevron-down")}</button>
        <div class="w-install-menu" role="menu" hidden>{picker}</div></div>
      {panes}
    </div>
  </div>
  <div class="grid">{cards}</div>
  <a class="more w-d" href="/docs/agent-plugins">More skills</a>
  <div class="prompts w-d"><p class="w-eyebrow">Try these prompts</p>{prompts}</div>
</section>"""

# ---------------------------------------------------------------- deliverability (752:171)
def deliverability():
    from web_map_dots import svg as dots
    legend = [("A", "#f2f2f4", "hard bounces caught before resend", "180"), ("B", "#7fa8f5", "blocklist and IP reputation issues", "520"),
              ("C", "#d68cf0", "DNS records that drifted", "402"), ("D", "#5ed08f", "spam-trigger content", "88")]
    sig = [("#5ed08f", "Delivered"), ("#f2777b", "Bounced"), ("#7fa8f5", "Blocked"), ("#d68cf0", "Spam folder"), ("#fde050", "Opened")]
    rows = "".join(f'<div class="lr"><span style="color:{c}">{k}</span><span class="d">{E(t)}</span><span class="sp"></span><span class="d">{n}</span></div>' for k, c, t, n in legend)
    signals = "".join(f'<div class="s"><i style="background:{c}"></i>{t}</div>' for c, t in sig)
    return f"""<section class="w-sec w-deliv w-d" id="deliverability">
  <div class="head"><h2 class="w-h2">Stop guessing where your email lands</h2>
    <p>Delivrie watches every message from send to inbox, so you and your agents see why an email bounced, was blocked or went to spam, and what to change.</p>
    <a class="w-link" href="/docs/deliverability">Explore deliverability <span>→</span></a></div>
  <div class="card">
    <div class="l">
      <p class="lead">Most teams find out about a delivery problem from a customer. The report shows what Delivrie catches before that happens.</p>
      <p class="strong">An example sending week with 1,204 emails at risk:<br>Delivrie flags 1,190 of them before they fail.</p>
      <div class="bars">
        <div class="br"><span class="bl">without delivrie</span><span class="track"><i style="width:44px;background:#fde050"></i></span><span class="n">180</span></div>
        <div class="br"><span class="bl">+ delivrie watch</span><span class="track"><i style="width:44px;background:#fde050"></i><i style="width:120px;background:#7fa8f5"></i><i style="width:92px;background:#d68cf0"></i><i style="width:30px;background:#5ed08f"></i></span><span class="n">1190</span></div>
      </div>
      <div class="legend">{rows}</div>
      <a class="pdf" href="/docs/deliverability">Read the deliverability guide</a>
    </div>
    <div class="map">{dots()}<div class="sig"><p>Signals</p>{signals}</div></div>
  </div>
</section>"""

# ---------------------------------------------------------------- guardrails (755:77)
def guardrails():
    steps = [("01", "Give a scoped key", "Make a key for one agent, one domain and a daily limit. Revoke it any time."),
             ("02", "Check and send", "Delivrie checks the rules, holds risky sends for approval, and sends the rest."),
             ("03", "Log every email", "Each email is tied to the agent that sent it, so you always know who did what.")]
    st = "".join(f'<div class="st"><p class="n">{n}</p><p class="t">{t}</p><p class="d w-d">{d}</p></div>' for n, t, d in steps)
    return f"""<section class="w-sec w-guard" id="guardrails">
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

# ---------------------------------------------------------------- stack (755:158)
def stack():
    cards = [("send", "#f2f2f4", "Emails", "The transactional API, SMTP relay and templates your app and agents send through.", "/product/emails"),
             ("inbox", "#7fa8f5", "Inbox", "Receive email into threads. An agent drafts replies; you approve.", "/docs/inbox"),
             ("users", "#d68cf0", "Broadcasts", "Newsletters and announcements with segments, topics and one-click unsubscribe.", "/docs/broadcasts"),
             ("zap", "#5ed08f", "Automations", "Journeys that start on an event and run steps, waits and branches.", "/docs/automations")]
    c = "".join(f'<a class="c" href="{u}"><span style="color:{col}">{icon(ic)}</span><p class="t">{t}</p><p class="d">{E(d)}</p><span class="x">Explore {t}  →</span></a>' for ic, col, t, d, u in cards)
    return f"""<section class="w-sec w-stack w-d" id="stack">
  <h2 class="w-h2" style="width:620px">The Delivrie stack: ship email with AI and stay in control</h2>
  <div class="grid">{c}</div>
  <a class="w-link" href="/product/agents">delivrie.io/agents <span>→</span></a>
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
    return f"""<section class="w-sec w-teams" id="teams">
  <h2 class="w-h2">Delivrie for teams<span class="w-d">: email your whole company trusts</span></h2>
  <p class="w-sub">Roles, SSO, audit logs and approvals.<span class="w-d"> Built for developers, run by everyone.</span></p>
  <a class="w-link w-d" href="/contact-sales" data-sales>Talk to sales <span>→</span></a>
  <div class="frame">{insights_screen()}</div>
</section>"""
