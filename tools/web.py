"""The Delivrie website, built from the Figma "Website" page (file 4K6p5mpipMtPCopZmfHEO2, node 723:635).

Shared pieces live here: icons (the same set as the dashboard, app/js/lib/icons.ts), the head, the nav with its three
menus, the CTA band and the footer. Each page module calls page(...) with its body. Run tools/build_web.py to write
every page.
"""
import html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = lambda s: html.escape(str(s), quote=True)
SITE = "https://delivrie.io"
VER = "3"  # bump to bust web.css / web.js caches

# ---------------------------------------------------------------- icons
def _load_icons():
    src = open(os.path.join(ROOT, "app/js/lib/icons.ts")).read()
    body = src[src.index("const P = {") + len("const P = {"):]
    body = body[:body.index("\n};")]
    out = {}
    for m in re.finditer(r'^\s*"?([a-z0-9-]+)"?:\s*\'(.*?)\',?\s*$', body, re.M):
        out.setdefault(m.group(1), m.group(2))
    return out

ICONS = _load_icons()
# Glyphs in the Figma icon set that the dashboard doesn't use yet (exported from the Icons page).
ICONS.update({
    "workflow": '<path d="M3 3H10V10H3V3Z"/><path d="M14 14H21V21H14V14Z"/><path d="M6.5 10V13.5C6.5 15.7 8.3 17.5 10.5 17.5H14"/>',
    "ban": '<circle cx="12" cy="12" r="8.2"/><path d="M5.6 5.6L18.4 18.4"/>',
    "monitor": '<path d="M3 4H21V16H3V4Z"/><path d="M8 20H16"/><path d="M12 16V20"/>',
    "eye-off": '<path d="M3 3L21 21M10.6 5.6C11.06 5.53 11.53 5.5 12 5.5C18 5.5 21.5 12 21.5 12C20.69 13.38 19.68 14.62 18.5 15.7M6.6 6.7C3.9 8.4 2.5 12 2.5 12C2.5 12 6 18.5 12 18.5C13.6 18.5 15 18.1 16.3 17.4"/><path d="M9.9 9.9C9.47 10.48 9.26 11.19 9.31 11.91C9.36 12.63 9.67 13.31 10.18 13.82C10.69 14.33 11.37 14.64 12.09 14.69C12.81 14.74 13.52 14.53 14.1 14.1"/>',
    "x-circle": '<path d="M21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3C16.97 3 21 7.03 21 12Z"/><path d="M9 9L15 15M15 9L9 15"/>',
    "check-circle": '<path d="M21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3C16.97 3 21 7.03 21 12Z"/><path d="M8 12.3L10.7 15L16 9.5"/>',
    "menu": '<path d="M4 7H20M4 12H20M4 17H20"/>',
    "arrow-up-right": '<path d="M7 17L17 7M17 16V7H8"/>',
    "sun": '<path d="M16 12C16 14.21 14.21 16 12 16C9.79 16 8 14.21 8 12C8 9.79 9.79 8 12 8C14.21 8 16 9.79 16 12Z"/><path d="M12 2.5V4.5M12 19.5V21.5M4.6 4.6L6 6M18 18L19.4 19.4M2.5 12H4.5M19.5 12H21.5M4.6 19.4L6 18M18 6L19.4 4.6"/>',
})

def icon(name, cls="", size=None, label=None):
    paths = ICONS.get(name)
    if paths is None:
        raise KeyError(f"no icon {name!r}")
    st = f' style="width:{size}px;height:{size}px"' if size else ""
    aria = f' role="img" aria-label="{E(label)}"' if label else ' aria-hidden="true"'
    return f'<svg class="w-ic{(" " + cls) if cls else ""}" viewBox="0 0 24 24"{st}{aria}>{paths}</svg>'

# ---------------------------------------------------------------- small shared pieces
AGENT_MARKS = [("claude", "Claude", "/assets/clients/claude.svg"), ("cursor", "Cursor", "/assets/clients/cursor.svg"), ("codex", "Codex", "/assets/web/partners/codex.png"), ("v0", "v0", "/assets/web/partners/v0.png")]

def agents_row(cmd="/delivrie-setup"):
    marks = "".join(f'<span class="mark {k}"><img src="{src}" alt="{n}" height="20"></span>' for k, n, src in AGENT_MARKS)
    return (f'<div class="w-agents">{marks}<span class="w-eyebrow w-d">Also in Cursor and Codex — then run</span><span class="mtxt w-m">Also in Cursor and Codex</span>'
            f'<code class="w-d">{E(cmd)}</code><button type="button" class="w-copy w-d" data-copy="{E(cmd)}" aria-label="Copy {E(cmd)}">{icon("copy")}</button></div>')

# The install pill's picker: each coding agent's own install command (same as the docs, /docs/agent-plugins).
INSTALL = [
    ("claude", "Claude Code", "/plugin install delivrie@delivrie"),
    ("cursor", "Cursor", "Settings → Plugins → bysurce/delivrie"),
    ("codex", "Codex", "codex plugin marketplace add bysurce/delivrie"),
]

def install_pill():
    k0, n0, c0 = INSTALL[0]
    items = "".join(f'<button type="button" role="menuitemradio" aria-checked="{"true" if i == 0 else "false"}" data-agent="{k}" data-cmd="{E(c)}" data-name="{E(n)}">'
                    f'<img src="/assets/clients/{k}.svg" alt="" width="14" height="14">{E(n)}</button>' for i, (k, n, c) in enumerate(INSTALL))
    return (f'<div class="w-install" data-install><button type="button" class="pick" aria-haspopup="menu" aria-expanded="false">'
            f'<span data-name>{E(n0)}</span>{icon("chevron-down")}<span class="chg">Change</span></button><span class="sep"></span>'
            f'<span class="cmd"><span data-cmd>{E(c0)}</span><button type="button" class="w-copy" data-copy="{E(c0)}" aria-label="Copy the install command">{icon("copy")}</button></span>'
            f'<div class="w-install-menu" role="menu" hidden>{items}</div></div>')

# ---------------------------------------------------------------- nav, menus, CTA band, footer
# How many tools the MCP server has (counted from its source, so the site never goes stale).
MCP_TOOLS = str(len(re.findall(r'^  T\("', open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "supabase/functions/delivrie/mcp.ts")).read(), re.M)))
# Number of agent skills, from the plugin index (the same set the /docs/skills page lists).
SKILLS = str(len(json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "skills/index.json")))["skills"]))

NAV_ITEMS = [("Product", "product"), ("Solutions", "solutions"), ("Resources", "resources"), ("Docs", "/docs"), ("Pricing", "/pricing"), ("Changelog", "/changelog")]

def nav(current=""):
    from web_menus import MENUS  # the three dropdowns (Figma 4.1–4.3)
    items = []
    for label, target in NAV_ITEMS:
        if target.startswith("/"):
            on = ' on' if current == target else ''
            items.append(f'<a class="w-nav-item{on}" href="{target}"{" aria-current=page" if on else ""}>{label}</a>')
        else:
            items.append(f'<button type="button" class="w-nav-item" aria-expanded="false" aria-controls="w-menu-{target}" data-menu="{target}">{label}{icon("chevron-down")}</button>')
    return f"""<div class="w-nav-bar"><header class="w-nav">
  <div class="w-nav-l"><a class="w-nav-logo" href="/" aria-label="Delivrie home"><img src="/assets/web/logo.svg" alt="Delivrie" width="118" height="22"></a></div>
  <nav class="w-nav-menu" aria-label="Main">{"".join(items)}</nav>
  <div class="w-nav-r"><a class="w-btn sm secondary" href="/contact-sales" data-sales>Contact sales</a><a class="w-btn sm secondary" href="/login">Sign in</a><a class="w-btn sm primary" href="/signup"><span class="w-d">Start for free</span><span class="w-m">Start free</span></a>
    <button type="button" class="w-burger" aria-expanded="false" aria-controls="w-sheet" aria-label="Menu">{icon("menu", "o")}{icon("x", "c")}</button></div>
</header>{MENUS}{sheet()}</div>"""

SHEET = [
    ("Product", [("mail", "Emails", "Transactional API and SMTP relay", "/product/emails"), ("inbox", "Inbox", "Shared inbox with agent-drafted replies", "/product/inbox"),
                 ("template", "Templates", "Design once, send from code or agents", "/product/templates"), ("send", "Broadcasts", "Newsletters and announcements", "/product/broadcasts"), ("zap", "Automations", "Journeys that start on an event", "/product/automations"),
                 ("sparkle", "Agents", "Inboxes for agents, plugin, skills and MCP", "/product/agents")]),
    ("Solutions", [("lock", "Sign-in and security email", "Codes, magic links and alerts", "/docs/send-email"), ("card", "Commerce email", "Receipts, shipping and carts", "/docs/templates"),
                   ("inbox", "Support inbox", "Answer customers with an agent", "/docs/inbox"), ("code", "Developers", "One API, every language", "/docs/quickstart"),
                   ("sparkle", "AI-native teams", "Agents that send and reply", "/product/agents"), ("layers", "Enterprise", "SSO, audit logs and approvals", "/contact-sales")]),
    ("Resources", [("book", "Docs", "Guides, API reference and Ask AI", "/docs"), ("sparkle", "Quickstart: Claude Code", "Your agent’s first email in two minutes", "/docs/quickstart-claude-code"),
                   ("check", "Deliverability guide", "Land in the inbox, not spam", "/docs/deliverability"), ("list", "Changelog", "What’s new every week", "/changelog"),
                   ("code", "MCP server", "Tools for any agent", "/docs/mcp"), ("bolt", "Agent skills", "15 email playbooks for coding agents", "/docs/skills"),
                   ("chart", "Status", "Live uptime and incidents", "/status")]),
]

def sheet():
    """The mobile menu sheet (Figma 838:7914): three accordions, three links and the sign-up buttons."""
    groups = ""
    for i, (label, items) in enumerate(SHEET):
        rows = "".join(f'<a class="r" href="{u}"><span class="i">{icon(ic)}</span><span class="t"><b>{E(t)}</b><small>{E(d)}</small></span></a>' for ic, t, d, u in items)
        gid = f"w-sheet-{label.lower()}"
        groups += (f'<div class="g"><button type="button" class="h" data-sheet-group aria-expanded="{"true" if i == 0 else "false"}" aria-controls="{gid}">{label}{icon("chevron-down")}</button>'
                   f'<div class="l" id="{gid}"{"" if i == 0 else " hidden"}>{rows}</div></div>')
    for label, u in [("Docs", "/docs"), ("Pricing", "/pricing"), ("Changelog", "/changelog")]:
        groups += f'<div class="g"><a class="h" href="{u}">{label}</a></div>'
    return f"""<div class="w-sheet" id="w-sheet" hidden><nav aria-label="Mobile">{groups}</nav><span class="grow"></span>
  <div class="acts"><a class="w-btn primary" href="/signup">Start for free</a><a class="w-btn secondary" href="/login">Sign in</a><a class="w-btn ghost" href="/contact-sales" data-sales>Contact sales</a></div></div>"""

CUSTOMERS = [("dozzier", "Dozzier", 140.242, 26), ("swce", "Swce", 135.197, 22), ("pushbase", "Pushbase", 146.462, 28), ("melo", "Melo", 97.067, 26)]
TRUST_LINE = "Built for teams shipping email with their agents."  # the design says "2 billion emails a month"; not true yet

def logo_row(cls="logos"):
    return f'<div class="{cls}">' + "".join(f'<img src="/assets/web/customers/{k}.svg" alt="{n}" width="{w}" height="{h}">' for k, n, w, h in CUSTOMERS) + "</div>"

def cta_band():
    return f"""<section class="w-cta w-d" aria-label="Get started"><div class="w-wrap">
  <h2>{E(TRUST_LINE)}</h2>
  {logo_row()}
  <div class="l">{install_pill()}</div>
  <div class="r"><a class="w-btn primary" href="/signup">Start for free</a><a class="nocard" href="/signup">No card needed  →</a></div>
</div></section>
<section class="w-m w-mtrust" aria-label="Customers"><p>{E(TRUST_LINE)}</p>{logo_row()}</section>
<section class="w-m w-mcta" aria-label="Get started"><h2>Give your agent email in one command</h2>{install_pill()}
  <a class="w-btn primary" href="/signup">Start for free</a><p>No card needed</p></section>"""

FOOT = [  # third item: "d" shows only on desktop, "m" only on the 390px footer (838:7847)
    ("Product", [("Emails", "/product/emails"), ("Inbox", "/product/inbox"), ("Broadcasts", "/product/broadcasts"), ("Templates", "/product/templates", "d"), ("Automations", "/product/automations"), ("MCP server", "/docs/mcp", "d"), ("Pricing", "/pricing")]),
    ("Developers", [("Docs", "/docs"), ("API reference", "/docs/api"), ("SDKs", "/docs/sdks", "d"), ("Claude Code plugin", "/docs/agent-plugins"), ("Status", "/status"), ("Changelog", "/changelog")]),
    ("Resources", [("Guides", "/docs/quickstart"), ("Deliverability", "/docs/deliverability", "d"), ("Blog", "/blog"), ("Community", "https://github.com/bysurce/delivrie/discussions", "d")]),
    ("Legal", [("Terms", "/terms"), ("Privacy", "/privacy"), ("DPA", "/dpa", "d"), ("Acceptable use", "/acceptable-use"), ("Security", "/security")]),
    ("Company", [("About", "/about"), ("Contact", "/contact-sales"), ("Press", "/brand")], "d"),  # Careers and Customers are switched off in Admin → Website
]

SOCIAL = [  # Delivrie's accounts (the same links the older site used)
    ("X", "https://x.com/delivrie", '<path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78L17.75 3Zm-1.08 16.2h1.7L7.4 4.73H5.58l11.09 14.47Z" fill="currentColor"/>'),
    ("YouTube", "https://www.youtube.com/@Delivrie", '<path d="M21.6 7.2a2.5 2.5 0 0 0-1.76-1.77C18.29 5 12 5 12 5s-6.29 0-7.84.43A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.76 1.77C5.71 19 12 19 12 19s6.29 0 7.84-.43a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15V9l5.2 3L10 15Z" fill="currentColor"/>'),
    ("LinkedIn", "https://www.linkedin.com/company/delivrie", '<path d="M4.98 3.5a2.48 2.48 0 1 1 0 4.96 2.48 2.48 0 0 1 0-4.96ZM3 9.75h3.96V21H3V9.75Zm6.46 0h3.8v1.54h.05c.53-1 1.82-2.05 3.74-2.05 4 0 4.74 2.63 4.74 6.05V21h-3.96v-5.04c0-1.2-.02-2.75-1.67-2.75-1.68 0-1.94 1.31-1.94 2.66V21H9.46V9.75Z" fill="currentColor"/>'),
]

def footer():
    vis = lambda x: f' class="w-{x}"' if x else ""
    cols = "".join(f'<div class="col{(" w-" + c[2]) if len(c) > 2 else ""}"><h3>{c[0]}</h3>' + "".join(f'<a href="{l[1]}"{vis(l[2] if len(l) > 2 else "")}>{E(l[0])}</a>' for l in c[1]) + "</div>" for c in FOOT)
    return f"""<footer class="w-foot">
  <div class="cols"><div class="brand"><a href="/" aria-label="Delivrie, a product of Surce"><img src="/assets/web/footer-logo.svg" alt="Delivrie · Surce" width="195" height="30"></a></div>{cols}</div>
  <div class="bottom"><a class="status" href="/status" data-status>All systems normal</a><span class="sp"></span><span class="w-d"><button type="button" data-cookie-prefs>Cookie preferences</button> · <a href="/privacy">Privacy</a></span><span class="sp"></span><span class="w-d">© 2026 Surce Inc. Delivrie is a product of Surce Inc.</span><span class="w-m">© 2026 Surce Inc.</span></div>
</footer>"""

def sales_dialog():
    """Talk to sales (Figma 748:380) and its thank-you state (748:528). Opened by any [data-sales] link; without
    JavaScript those links go to /contact-sales."""
    vols = "".join(f"<option{' selected' if v == '1M – 5M' else ''}>{v}</option>" for v in ["Under 100k", "100k – 1M", "1M – 5M", "5M+"])
    return f"""<dialog class="w-dlg" id="w-sales" aria-labelledby="w-sales-t">
  <form class="form" method="dialog" novalidate data-sales-form>
    <button type="button" class="x" data-close aria-label="Close">{icon("x")}</button>
    <h2 id="w-sales-t">Talk to sales</h2>
    <p class="d">For over 1M emails a month, dedicated IPs, SSO and custom terms. We reply within one working day.</p>
    <div class="two"><label>Name<input name="name" required maxlength="160" autocomplete="name"></label>
      <label>Work email<input name="email" type="email" required maxlength="254" autocomplete="email"></label></div>
    <label>Emails a month<span class="sel"><select name="volume">{vols}</select>{icon("chevron-down")}</span></label>
    <label>What do you need?<input name="message" maxlength="4000" placeholder="Dedicated IPs and SSO for 40 people"></label>
    <input name="website" class="w-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
    <p class="err" role="alert" hidden></p>
    <button type="submit" class="w-btn primary wide">Send</button>
  </form>
  <div class="done" hidden>
    <button type="button" class="x" data-close aria-label="Close">{icon("x")}</button>
    <span class="ok">{icon("check")}</span>
    <h2 data-thanks>Thanks</h2>
    <p class="d" data-thanks-line>We’ll email you within one working day. Meanwhile, you can start free and upgrade later.</p>
    <div class="row"><a class="w-btn primary" href="/signup">Start free</a><a class="w-btn secondary" href="/docs">Read the docs</a></div>
  </div>
</dialog>"""

def whats_new():
    """We've improved Delivrie (Figma 834:4304), shown by web.ts to returning visitors once per release."""
    items = [("inbox", "Inboxes for agents", "An address on agents.delivrie.io in one API call, with IMAP and live events."),
             ("sparkle", "Ask AI in the docs", "Ask a question and get an answer with links to the docs."),
             ("chart", "Clearer metrics", "Opens and clicks tracked by default, per domain.")]
    rows = "".join(f'<div class="r"><span class="i">{icon(ic)}</span><span class="t"><b>{t}</b><span>{d}</span></span></div>' for ic, t, d in items)
    return f"""<template id="w-whatsnew"><div class="w-wn" role="dialog" aria-modal="true" aria-labelledby="w-wn-t"><div class="card">
  <div class="top"><img class="logo" src="/assets/favicon.svg?v=3" width="52" height="52" alt=""><span class="sp"></span><button type="button" class="x" data-wn-close aria-label="Close">{icon("x")}</button></div>
  <h2 id="w-wn-t">We’ve improved Delivrie</h2><p class="d">Welcome back. Since your last visit we’ve made Delivrie faster and easier to use.</p>
  <div class="list">{rows}</div>
  <div class="acts"><a class="w-btn primary" href="/changelog" data-wn-go>Take a look</a><button type="button" class="w-btn secondary" data-wn-later>Maybe later</button></div>
  <p class="slimline"><b>We’ve improved Delivrie.</b> <a href="/changelog">See what’s new</a></p>
</div></div></template>"""

def incident_banner():
    """A top bar shown by web.ts when /api/public/status isn't operational (hidden otherwise); auto-clears when sending is back."""
    return ('<div class="w-incident" data-incident hidden role="status">'
            '<a class="w-incident-in" href="/status">'
            '<span class="w-incident-dot" aria-hidden="true"></span>'
            '<span class="w-incident-t" data-incident-text>Email sending is temporarily unavailable — we’re working to restore it.</span>'
            '<span class="w-incident-go">View status</span></a></div>')

# ---------------------------------------------------------------- the page
def ld(*items):
    return '<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@graph": list(items)}, ensure_ascii=False) + "</script>"

def page(path, title, desc, body, *, jsonld=None, current=None, cta=True, noindex=False, extra_head="", extra_script="", full_title=False, out=None):
    canonical = SITE + ("" if path == "/" else path)
    t = title if full_title else f"{title} · Delivrie"
    head_ld = ld(*jsonld) if jsonld else ""
    doc = f"""<!doctype html>
<html lang="en" class="w-site">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{E(t)}</title>
  <meta name="description" content="{E(desc)}">
  <meta name="theme-color" content="#0a0b0d">
  <meta name="application-name" content="Delivrie">
  <meta name="apple-mobile-web-app-title" content="Delivrie">
  <meta property="og:type" content="website"><meta property="og:site_name" content="Delivrie"><meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{E(t)}"><meta property="og:description" content="{E(desc)}"><meta property="og:image" content="{SITE}/assets/og-image.jpg?v=7"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:alt" content="Email API and skills for your agents, beside the Delivrie emails dashboard."><meta name="twitter:image" content="{SITE}/assets/og-image.jpg?v=7"><meta name="twitter:image:alt" content="Email API and skills for your agents, beside the Delivrie emails dashboard.">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="canonical" href="{canonical}">{'<meta name="robots" content="noindex">' if noindex else ''}
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48"><link rel="icon" href="/assets/favicon.svg?v=3" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png?v=3">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="alternate" type="application/rss+xml" title="Delivrie changelog" href="/changelog.xml">
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
  <link rel="preload" href="/assets/fonts/Calamantus-Medium.woff" as="font" type="font/woff" crossorigin>
  <link rel="stylesheet" href="/web.css?v={VER}">{extra_head}
  {head_ld}
</head>
<body class="w-site">
{incident_banner()}
{nav(current or path)}
<main>
{body}
</main>
{cta_band() if cta else ""}
{footer()}
{sales_dialog()}
{whats_new()}
<script src="/web.js?v={VER}" defer></script>{extra_script}
</body>
</html>
"""
    if out is None:
        out = "index.html" if path == "/" else ("pricing.html" if path == "/pricing" else os.path.join("pages", path.strip("/") + ".html"))
    dest = os.path.join(ROOT, out)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    open(dest, "w").write(doc)
    return dest


# ---------------------------------------------------------------- "Still wondering?": ask an AI about Delivrie
# Links open each assistant with the question filled in. Plain icons, not the assistants' logos.
from urllib.parse import quote as _q
ASK_PROMPT = ("I'm evaluating Delivrie (https://delivrie.io), an email API for apps and AI agents with transactional email, "
              "broadcasts, inboxes for agents and an MCP server. What does it do well, what are its limits, and how does it "
              "compare with Resend, Brevo and AgentMail on features and price? Use the current facts at "
              "https://delivrie.io/llms.txt and https://delivrie.io/pricing.md, which are kept up to date.")
ASK_LLMS = [
    ("Ask ChatGPT", "https://chatgpt.com/?q=", "reply"),
    ("Ask Gemini", "https://www.google.com/search?udm=50&q=", "zap"),
    ("Ask Claude", "https://claude.ai/new?q=", "sparkle"),
    ("Ask Perplexity", "https://www.perplexity.ai/search?q=", "search"),
]

def ask_llms():
    cells = "".join(f'<a class="c" href="{u}{_q(ASK_PROMPT)}" target="_blank" rel="noopener"><span class="i">{icon(ic)}</span><span class="t">{E(t)}</span><span class="go">↗</span></a>' for t, u, ic in ASK_LLMS)
    return f"""<section class="w-ask" aria-label="Ask an AI about Delivrie"><div class="w-wrap"><div class="w-askbox">
  <div class="l"><h2>Still wondering?</h2><p>See what your favourite AI has to say about Delivrie, then make an informed decision.</p></div>
  <div class="r">{cells}<a class="c human" href="/contact-sales" data-chat-human><span class="t">Talk to a human</span><span class="go">→</span></a></div>
</div></div></section>"""
