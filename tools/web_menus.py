"""The nav dropdowns (Figma 4.1 Product menu 767:2040, 4.2 Solutions menu 767:3525, 4.3 Resources menu 767:5037)."""
import random
from html import escape as E
from web import icon


def _tile_item(ic, title, desc, href):
    return (f'<a class="w-mi" href="{href}"><span class="tile">{icon(ic)}</span>'
            f'<span class="t"><b>{E(title)}</b><small>{E(desc)}</small></span></a>')


def _text_item(title, desc, href):
    return f'<a class="w-mi plain" href="{href}"><span class="t"><b>{E(title)}</b><small>{E(desc)}</small></span></a>'


def _col(label, items, cls=""):
    return f'<div class="w-mcol {cls}"><p class="lbl">{E(label)}</p>{"".join(items)}</div>'


# ---------------------------------------------------------------- Product
def _editor_preview():
    # The tiny "Agent editing live" template editor, cropped like the Figma frame.
    return """<div class="w-mprev ed" aria-hidden="true"><div class="in">
  <div class="ban"><span>Claude Code is editing via MCP · added a returns line</span><span class="u">Undo</span></div>
  <div class="mail"><p class="b">haven</p><p class="h">Thanks for your order, <code>{{first_name}}</code>!</p>
  <p class="l">Order <code>{{{order_id}}}</code> is confirmed. Total: <code>{{{total}}}</code>.<br>Ships within 2 working days. Returns are free for 30 days.</p>
  <span class="cta">Track your order</span></div></div></div>"""


def product():
    left = _col("Send", [
        _tile_item("mail", "Emails", "Transactional API and SMTP relay", "/product/emails"),
        _tile_item("template", "Templates", "Design once, send from code or agents", "/product/templates"),
        _tile_item("send", "Broadcasts", "Newsletters and announcements", "/product/broadcasts"),
        _tile_item("zap", "Automations", "Journeys that start on an event", "/product/automations"),
    ], "w380")
    feat = f"""<a class="w-mfeat" href="/docs/agent-plugins"><span class="txt"><b>{icon("sparkle")}Delivrie for Claude Code</b>
<small>Give your coding agent an email address</small></span>{_editor_preview()}</a>"""
    right = _col("Receive and agents", [
        _tile_item("inbox", "Inbox", "Shared inbox with agent-drafted replies", "/product/inbox"),
        _tile_item("sparkle", "Agents", "Inboxes for agents, plugin, skills and MCP", "/product/agents"),
        '<span class="sp8"></span>', feat,
    ], "w520")
    return f'<div class="w-menu" id="w-menu-product" data-menu-panel="product" hidden><div class="w-menu-card prod">{left}{right}</div></div>'


# ---------------------------------------------------------------- Solutions
def _flow_preview():
    return """<div class="w-mprev flow" aria-hidden="true"><span class="side"></span>
  <div class="nd" style="top:5px"><span class="hd"><i class="y">%s</i>Email</span><b>Send “Welcome”</b><small>welcome · published</small></div>
  <span class="ln"></span>
  <div class="nd" style="top:68px"><span class="hd"><i>%s</i>Wait</span><b>Wait 2 days</b></div></div>""" % (icon("mail"), icon("clock"))


def solutions():
    a = _col("By use case", [
        _tile_item("lock", "Sign-in and security email", "Codes, magic links and alerts", "/docs/send-email"),
        _tile_item("card", "Commerce email", "Receipts, shipping and carts", "/docs/templates"),
        _tile_item("inbox", "Support inbox", "Answer customers with an agent", "/docs/inbox"),
        _tile_item("chart", "Product updates", "Changelogs and newsletters", "/docs/broadcasts"),
    ], "w360")
    b = _col("By team", [
        _tile_item("code", "Developers", "One API, every language", "/docs/quickstart"),
        _tile_item("users", "Marketers", "Broadcasts and journeys", "/docs/broadcasts"),
        _tile_item("sparkle", "AI-native teams", "Agents that send and reply", "/product/agents"),
        _tile_item("layers", "Enterprise", "SSO, audit logs and approvals", "/contact-sales"),
    ], "w300")
    # The design's card is a Haven case study with figures; there's no published story yet, so it invites one.
    story = f"""<a class="w-mstory" href="/customers"><span class="h"><span class="av">D</span>Your team here</span>
<p>We’re featuring our first customers. Tell us how you ship email with Delivrie and your agents.</p>{_flow_preview()}
<span class="more">See how teams use Delivrie&nbsp; →</span></a>"""
    c = f'<div class="w-mcol w330 g10"><p class="lbl">Customer story</p>{story}</div>'
    return f'<div class="w-menu" id="w-menu-solutions" data-menu-panel="solutions" hidden><div class="w-menu-card sol">{a}{b}{c}</div></div>'


# ---------------------------------------------------------------- Resources
def _dots():
    # A field of 2px dots like the Figma frame (grey #5f626c with ~1 in 6 yellow), x 220–650 of a 656×120 card.
    r = random.Random(767)
    out = []
    for _ in range(260):
        x, y = 220 + r.random() * 430, r.random() * 118
        c = "#fde050" if r.random() < .17 else "#5f626c"
        out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="2" height="2" fill="{c}" opacity="{.3 + r.random() * .6:.2f}"/>')
    return f'<svg class="dots" viewBox="0 0 656 120" preserveAspectRatio="xMinYMid slice" aria-hidden="true">{"".join(out)}</svg>'


def resources():
    learn = _col("Learn", [
        _text_item("Docs", "Guides, API reference and Ask AI", "/docs"),
        _text_item("Quickstart: Claude Code", "Your agent’s first email in two minutes", "/docs/quickstart-claude-code"),
        _text_item("Deliverability guide", "Land in the inbox, not spam", "/docs/deliverability"),
        _text_item("Email templates", "Design, version and send by alias", "/docs/templates"),
        _text_item("Blog", "News and how-tos", "/blog"),
    ], "w360 g4")
    comm = _col("Community", [
        _text_item("Customers", "How teams ship email", "/customers"),
        _text_item("Changelog", "What’s new every week", "/changelog"),
        _text_item("Community", "Builders using Delivrie", "https://github.com/bysurce/delivrie/discussions"),
        _text_item("Agent skills", "15 email playbooks for coding agents", "/docs/skills"),
    ], "g4 flex1")
    start = _col("Get started", [
        _text_item("SDKs and integrations", "Eight SDKs, Vercel, Supabase, Zapier", "/docs/sdks"),
        _text_item("MCP server", "Tools for any agent", "/docs/mcp"),
        _text_item("Status", "Live uptime and incidents", "/status"),
        _text_item("Help center", "Guides and troubleshooting", "/support"),
    ], "g4 flex1")
    feat = f"""<div class="w-mres-feat"><p class="lbl">Featured</p><a class="w-mlaunch" href="/docs/agent-plugins">{_dots()}
<span class="t"><span class="r">Claude Code plugin <span class="v">1.3</span> <em>is live</em></span>
<small>Install with /plugin install delivrie@delivrie and give your agent email.</small></span></a></div>"""
    right = f'<div class="w-mres-right"><div class="top">{comm}{start}</div>{feat}</div>'
    return f'<div class="w-menu" id="w-menu-resources" data-menu-panel="resources" hidden><div class="w-menu-card res">{learn}{right}</div></div>'


MENUS = product() + solutions() + resources()
