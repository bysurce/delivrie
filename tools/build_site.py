#!/usr/bin/env python3
"""Builds the static Company, Legal and Resources pages into /pages and the 404 page.
Run from the repo root: python3 tools/build_site.py  (also refreshes the nav and footer in index.html and pricing.html)."""
import html, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from site_content import LEGAL, CHANGELOG, POSTS, UPDATED, EFFECTIVE

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = html.escape

NAV = """<header class="nav">
  <div class="wrap">
    <a class="logo" href="/" aria-label="Delivrie home"><img src="/assets/logo.svg" width="122" height="22" alt="Delivrie"></a>
    <nav class="nav-links" aria-label="Main">
      <a class="nav-link" href="/#integrate">Product</a>
      <a class="nav-link" href="/docs">Docs</a>
      <a class="nav-link" href="/pricing">Pricing</a>
      <a class="nav-link opt" href="/changelog">Changelog</a>
      <a class="nav-link opt" href="/blog">Blog</a>
    </nav>
    <div class="spacer"></div>
    <a class="nav-link keep" href="/login">Log in</a>
    <a class="btn-signup" href="/signup">Get started</a>
  </div>
</header>"""

FOOTER = """<footer class="footer">
  <div class="wrap">
    <div class="brand"><a href="/" aria-label="Delivrie, by Surce Inc"><img src="/assets/footer-logo.svg" width="188" height="26" alt="Delivrie by Surce Inc"></a>
      <address class="faddr">8 The Green, Suite R<br>Dover, DE 19901, United States</address>
      <div class="fsocial"><a class="s-x" href="https://x.com/delivrie" target="_blank" rel="noopener me" aria-label="Delivrie on X" title="X: @delivrie"></a><a class="s-yt" href="https://www.youtube.com/@Delivrie" target="_blank" rel="noopener me" aria-label="Delivrie on YouTube" title="YouTube: @Delivrie"></a><a class="s-li" href="https://www.linkedin.com/company/delivrie" target="_blank" rel="noopener me" aria-label="Delivrie on LinkedIn" title="LinkedIn: Delivrie"></a></div></div>
    <nav class="fcol"><h4>Product</h4><a href="/signup">Emails</a><a href="/signup">Broadcasts</a><a href="/signup">Templates</a><a href="/pricing">Pricing</a><a href="/resend-alternative">Resend alternative</a><a href="/brevo-alternative">Brevo alternative</a><a href="/changelog">Changelog</a></nav>
    <nav class="fcol"><h4>Developers</h4><a href="/docs">Docs</a><a href="/docs/api">API reference</a><a href="/docs/mcp">MCP server</a><a href="/status">Status</a></nav>
    <nav class="fcol"><h4>Company</h4><a href="/about">About</a><a href="/brand">Brand</a><a href="/contact-sales">Contact sales</a></nav>
    <nav class="fcol"><h4>Legal</h4><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/dpa">DPA</a><a href="/acceptable-use">Acceptable use</a><a href="/security">Security</a></nav>
  </div>
  <div class="wrap fbottom"><span>© 2026 Surce Inc · delivrie.io</span><span class="grow"></span><a class="sys" href="/status" id="sys"><i></i><span>All systems operational</span></a></div>
</footer>"""

CTA = """<section class="cta">
    <div class="wrap reveal">
      <img class="cta-mark" src="/assets/mark.svg" width="72" height="51" alt="">
      <h2>Email for builders.<br> Ready when you are.</h2>
      <p>Build free in the sandbox, no card. Send for real from $4 a month.</p>
      <div class="btn-row"><a class="b-primary" href="/signup">Start for free</a><a class="b-secondary" href="/contact-sales">Talk to sales</a></div>
    </div>
  </section>"""

ICON = {
  "check": '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5L9.5 17L19 7.5"/></svg>',
  "spark": '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/></svg>',
  "info": '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  "mail": '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  "print": '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>',
  "zap": '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M13 3L4.5 13.5H12L11 21L19.5 10.5H12L13 3Z"/></svg>',
  "shield": '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/></svg>',
  "globe": '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/></svg>',
  "users": '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5a3 3 0 0 1 0 6M20.5 19a5 5 0 0 0-3.5-4.8"/></svg>',
  "code": '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>',
  "download": '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
}

ORG = {"@type": "Organization", "@id": "https://delivrie.io/#org", "name": "Delivrie", "legalName": "Surce Inc", "url": "https://delivrie.io",
       "logo": "https://delivrie.io/assets/delivrie-icon.png", "email": "support@delivrie.io",
       "address": {"@type": "PostalAddress", "streetAddress": "8 The Green, Suite R", "addressLocality": "Dover", "addressRegion": "DE", "postalCode": "19901", "addressCountry": "US"},
       "sameAs": ["https://x.com/delivrie", "https://www.youtube.com/@Delivrie", "https://www.linkedin.com/company/delivrie"]}

def ld(*items):
    """JSON-LD for search engines (one @graph per page)."""
    import json
    return '<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@graph": list(items)}, ensure_ascii=False).replace("</", "<\\/") + "</script>"

def crumbs(*pairs):
    return {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": "https://delivrie.io" + u} for i, (n, u) in enumerate(pairs)]}

def page(path, title, desc, body, extra_script="", jsonld=None, noindex=False, og_type="website", full_title=False):
    canonical = "https://delivrie.io" + ("" if path == "/" else path)
    if jsonld is None and path not in ("/", "/404"):
        jsonld = [crumbs(("Home", "/"), (title, path))]
    if not full_title: title = f"{title} · Delivrie"
    head_extra = (ld(*jsonld) if jsonld else "") + ('\n  <meta name="robots" content="noindex">' if noindex else "")
    doc = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{E(title)}</title>
  <meta name="description" content="{E(desc)}">
  <meta name="theme-color" content="#ffffff">
  <meta property="og:type" content="{og_type}"><meta property="og:site_name" content="Delivrie"><meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(desc)}"><meta property="og:image" content="https://delivrie.io/assets/og-image.jpg?v=7"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:alt" content="Email API and skills for your agents, beside the Delivrie emails dashboard."><meta name="twitter:image" content="https://delivrie.io/assets/og-image.jpg?v=7"><meta name="twitter:image:alt" content="Email API and skills for your agents, beside the Delivrie emails dashboard.">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="canonical" href="{canonical}">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48"><link rel="icon" href="/assets/favicon.svg?v=3" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png?v=3">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="alternate" type="application/rss+xml" title="Delivrie changelog" href="/changelog.xml">
  <style>.nav .logo img{{width:122px;height:22px}}.footer .brand img{{width:27px;height:19px}}.cta-mark{{width:72px;height:51px}}</style>
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&family=Inter:wght@400;500;600&family=JetBrains+Mono&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
  <script src="/assets/js/js-class.js"></script>
  {head_extra}
</head>
<body>

{NAV}

<main class="site">
{body}
</main>

{FOOTER}

<script src="/site-config.js"></script>
<script src="/site.js"></script>{extra_script}
</body>
</html>
"""
    out = os.path.join(ROOT, path.strip("/") + ".html") if path != "/404" else os.path.join(ROOT, "404.html")
    if path.startswith("/") and path != "/404":
        out = os.path.join(ROOT, "pages", path.strip("/") + ".html")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, "w").write(doc)
    return out

def rich(t):
    # allow the small set of inline links used in the copy; everything else is plain text
    return t if "<a " in t else E(t).replace("“", "“")

def table(rows):
    head, *body = rows
    return '<div class="lg-table"><table><thead><tr>' + "".join(f"<th>{E(h)}</th>" for h in head) + "</tr></thead><tbody>" + "".join("<tr>" + "".join(f"<td>{E(c)}</td>" for c in r) + "</tr>" for r in body) + "</tbody></table></div>"

def block(b):
    if isinstance(b, str): return f"<p>{rich(b)}</p>"
    if isinstance(b, list): return '<ul class="lg-list">' + "".join(f"<li>{rich(i)}</li>" for i in b) + "</ul>"
    if "table" in b: return table(b["table"])
    if "note" in b: return f'<div class="lg-note">{ICON["info"]}<span>{rich(b["note"])}</span></div>'
    return ""

# ---------------------------------------------------------------- legal
def legal(doc):
    tabs = "".join(f'<a href="/{d["slug"]}" class="{"on" if d is doc else ""}">{E(d["nav"])}</a>' for d in LEGAL)
    secs = doc["sections"]
    toc = "".join(f'<a href="#s{i+1}" data-toc="s{i+1}"><span class="n">{i+1:02d}</span>{E(t)}</a>' for i, (t, _) in enumerate(secs))
    short = ""
    if doc.get("short"):
        short = f'<div class="lg-short">{"".join("")}<div class="h">{ICON["spark"]} The short version</div><ul>' + "".join(f"<li>{ICON['check']}{E(s)}</li>" for s in doc["short"]) + '</ul><p class="dim">This summary is for convenience. The full text below is what applies.</p></div>'
    glance = ""
    if doc.get("glance"):
        glance = '<div class="lg-glance">' + "".join(f"<div><b>{E(a)}</b><span>{E(b)}</span></div>" for a, b in doc["glance"]) + "</div>"
    body = "".join(f'<section id="s{i+1}" class="lg-sec"><h2><span class="n">{i+1:02d}</span>{E(t)}</h2>{"".join(block(b) for b in blocks)}</section>' for i, (t, blocks) in enumerate(secs))
    contact = {"security": "security@delivrie.io", "privacy": "privacy@delivrie.io", "acceptable-use": "abuse@delivrie.io"}.get(doc["slug"], "legal@delivrie.io")
    html_ = f"""  <section class="lg-head"><div class="wrap">
    <div class="crumb"><a href="/terms">Legal</a> › <span>{E(doc["nav"])}</span></div>
    <h1>{E(doc["title"])}</h1>
    <p class="lede">{E(doc["lede"])}</p>
    <div class="lg-meta"><span><em>Last updated</em> {UPDATED}</span><span><em>Effective</em> {EFFECTIVE}</span><span class="grow"></span><button class="b-ghost sm" data-print>{ICON["print"]} Print or save as PDF</button></div>
    <nav class="lg-tabs">{tabs}</nav>
  </div></section>
  <section class="lg-body"><div class="wrap lg-grid">
    <aside class="lg-toc"><div class="h">On this page</div>{toc}</aside>
    <article class="lg-art">{short}{glance}{body}
      <div class="lg-q">{ICON["mail"]}<div><b>Questions about this policy?</b><span>Email <a href="mailto:{contact}">{contact}</a> or write to Surce Inc.</span></div><a class="b-ghost sm" href="mailto:{contact}">Contact us</a></div>
    </article>
  </div></section>"""
    return page("/" + doc["slug"], doc["title"], doc["lede"], html_)

# ---------------------------------------------------------------- company
def hero(eb, h1, lede, buttons, center=False):
    b = "".join(f'<a class="{c}" href="{h}">{E(t)}</a>' for t, h, c in buttons)
    return f'<section class="s-hero{" center" if center else ""}"><div class="wrap reveal in"><h1>{h1}</h1><p class="lede">{E(lede)}</p>{('<div class="btn-row">' + b + '</div>') if b else ""}</div></section>'

def head2(eb, h2, lede="", lede_html=""):
    lede_html = lede_html or (E(lede) if lede else "")
    return f'<div class="section-head reveal"><div><h2>{h2}</h2></div><div class="grow"></div>{f"<p class=lede>{lede_html}</p>" if lede_html else ""}</div>'

def cards(items, cols=4):
    # An optional 4th item is an extra class for the card.
    return f'<div class="grid{cols} reveal-stagger">' + "".join(f'<article class="fcard {it[3] if len(it) > 3 else ""}"><span class="fic">{ICON.get(it[0], ICON["spark"])}</span><h3>{E(it[1])}</h3><p>{E(it[2])}</p></article>' for it in items) + "</div>"

def about():
    body = hero("About", "Email infrastructure,<br> built for builders.", "Delivrie is built by Surce Inc, because sending a receipt should not need a deliverability team. Developers, and their agents, ship email with us.", [("Start for free", "/signup", "b-primary"), ("Read the docs", "/docs", "b-secondary")], center=True)
    body += """<section class="section"><div class="wrap"><div class="stats reveal-stagger">
      <div><b>$0</b><span>to build and test, no card</span></div><div><b>$4</b><span>a month for 8,000 emails</span></div><div><b>64</b><span>MCP tools for AI agents</span></div><div><b>1 call</b><span>to send an email</span></div></div></div></section>"""
    body += f"""<section class="section"><div class="wrap split-2">
      <div class="reveal"><h2 class="h2">Why we built it</h2></div>
      <div class="prose reveal"><p>Teams everywhere kept hitting the same wall: emails that never arrived, dashboards that hid the reason, and pricing in dollars that punished growth.</p>
      <p>So we built the email platform we wanted. A clean API, honest logs, templates and an MCP server for agents, priced simply in US dollars.</p>
      <p>We are a small team based in Lagos, building for developers everywhere, and we answer support ourselves.</p></div></div></section>"""
    body += f'<section class="section"><div class="wrap">{head2("How we work", "What we care about")}' + cards([("zap", "Fast by default", "We treat latency as a bug, from the API to the dashboard."), ("info", "Nothing hidden", "Every bounce, block and webhook attempt is visible, with the reason."), ("code", "Developers first", "Docs and errors written for the person debugging at 2am."), ("shield", "Earn the inbox", "We say no to spam so your email keeps landing.")]) + "</div></section>"
    body += CTA
    return page("/about", "About", "Delivrie is an email API, SMTP relay and MCP server for developers and AI agents, built by Surce Inc for developers everywhere.", body, jsonld=[ORG, crumbs(("Home", "/"), ("About", "/about"))])

def customers():
    body = hero("Customers", "Built for the emails<br> that matter.", "Receipts, one-time passwords, shipping updates and launches. Here is what teams send with Delivrie.", [("Talk to sales", "/contact-sales", "b-secondary"), ("Start for free", "/signup", "b-primary")])
    body += f'<section class="section"><div class="wrap">{head2("Use cases", "What teams send", "One API and one dashboard for every kind of email your product sends.")}' + cards([
        ("zap", "Commerce", "Order confirmations, receipts, shipping and refund emails, with logs support can read."),
        ("shield", "Fintech", "One-time passwords and statements on dedicated domains, with bounces suppressed automatically."),
        ("spark", "AI agents", "Agents send onboarding and alerts through the MCP server with sending-only keys."),
        ("users", "Marketing", "Broadcasts to segments with topics, a hosted preference page and one-click unsubscribe."),
        ("code", "SaaS", "Sign-up codes, password resets and invites from templates you version and publish."),
        ("globe", "Agencies", "Separate teams for each client, each with its own domains, keys and billing.")], 3) + "</div></section>"
    body += """<section class="section"><div class="wrap"><div class="story-cta reveal"><div><h2 class="h2">Your story could be here</h2><p class="lede">We are featuring our first customers. If Delivrie made your email better, we would love to tell your story, with your approval on every word.</p></div><a class="b-primary" href="mailto:hello@delivrie.io?subject=Customer%20story">Share your story</a></div></div></section>"""
    body += CTA
    return page("/customers", "Customers", "How teams use Delivrie to send receipts, OTPs, password resets, AI agent emails and newsletters from their own domain.", body)

def careers():
    body = hero("Careers", "Help the internet<br> reach the inbox.", "We are a small, remote-friendly team building email infrastructure for developers and AI agents everywhere.", [("See open roles", "#roles", "b-primary")])
    body += f'<section class="section"><div class="wrap">{head2("How we work", "What working here is like")}' + cards([("globe", "Remote-friendly", "Based in Lagos, working with people wherever they do their best work."), ("info", "Written decisions", "Few meetings, clear docs and real focus time."), ("users", "Small team, real ownership", "You ship things customers use the same week.")], 3) + "</div></section>"
    body += """<section class="section" id="roles"><div class="wrap"><div class="story-cta reveal"><div><h2 class="h2">No open roles right now</h2><p class="lede">We are not hiring for specific roles at the moment. If you would love to build email infrastructure, email jobs@delivrie.io and tell us what you would build.</p></div><a class="b-secondary" href="mailto:jobs@delivrie.io">Email jobs@delivrie.io</a></div></div></section>"""
    body += CTA
    return page("/careers", "Careers", "Join Delivrie and work on email infrastructure for developers and AI agents: APIs, deliverability and MCP.", body)

def brand():
    def asset(name, src, bg, files):
        links = "".join(f'<a href="{h}" download>{ICON["download"]} {E(l)}</a>' for l, h in files)
        return f'<div class="asset"><div class="prev {bg}"><img src="{src}" alt="{E(name)}"></div><div class="meta"><b>{E(name)}</b><span>{links}</span></div></div>'
    body = hero("Brand", "Brand assets", "Logos, colours and type for press, partners and integrations. Please keep the logo intact and give it room to breathe.", [("Contact press", "mailto:hello@delivrie.io?subject=Press", "b-secondary")])
    body += f"""<section class="section"><div class="wrap">{head2("Logo", "Logo", "Use the wordmark by default. Use the mark when space is tight, and the app icon for avatars and integrations.")}
      <div class="grid3 assets reveal-stagger">{asset("Wordmark", "/assets/brand/wordmark.svg", "dark", [("SVG", "/assets/brand/wordmark.svg")])}{asset("Mark", "/assets/brand/mark.svg", "dark", [("SVG", "/assets/brand/mark.svg")])}{asset("App icon", "/assets/brand/app-icon.svg", "dark", [("SVG", "/assets/brand/app-icon.svg")])}
      {asset("Wordmark on light", "/assets/brand/wordmark-on-light.svg", "light", [("SVG", "/assets/brand/wordmark-on-light.svg")])}{asset("Mark on light", "/assets/brand/mark.svg", "light", [("SVG", "/assets/brand/mark.svg")])}{asset("App icon on light", "/assets/brand/app-icon.svg", "light", [("SVG", "/assets/brand/app-icon.svg")])}</div></div></section>"""
    sw = [("Delivrie Yellow", "#FAD600", "Primary accent and buttons", "#211F20"), ("Ink", "#211F20", "Backgrounds and text on yellow", "#F7F8F8"), ("Paper", "#F7F8F8", "Text on dark, light backgrounds", "#211F20"), ("Graphite", "#62666D", "Secondary text and icons", "#F7F8F8")]
    body += f'<section class="section"><div class="wrap">{head2("Colour", "Colour")}<div class="grid4 reveal-stagger">' + "".join(f'<button class="swatch" data-copy="{h}"><span class="chip" style="background:{h};color:{fg}">{h}</span><b>{E(n)}</b><span>{E(u)}</span></button>' for n, h, u, fg in sw) + "</div></div></section>"
    body += f"""<section class="section"><div class="wrap">{head2("Type", "Typography")}<div class="grid2 reveal-stagger">
      <div class="type-card"><span class="big">Aa</span><b>Calamantus</b><span>Display, headings and UI, from FH Type Foundry. Inter covers characters Calamantus doesn’t have.</span></div>
      <div class="type-card"><span class="big mono">{{ }}</span><b>Geist Mono</b><span>Code, data and labels</span></div></div></div></section>"""
    body += f"""<section class="section"><div class="wrap">{head2("Usage", "Do and don’t")}<div class="grid2 reveal-stagger">
      <div class="do"><h3>Do</h3><ul><li>Use the logo on Ink or Paper backgrounds</li><li>Keep clear space equal to the height of the mark</li><li>Write the name as Delivrie, capital D</li></ul></div>
      <div class="dont"><h3>Don’t</h3><ul><li>Stretch, rotate, outline or recolour the logo</li><li>Place it on busy photos or low-contrast yellow</li><li>Combine it with another logo into a new mark</li></ul></div></div></div></section>"""
    return page("/brand", "Brand", "Delivrie logos, colours and typography for press and partners.", body)

# ---------------------------------------------------------------- resources
def changelog():
    items = "".join(f'<section class="cl-item reveal"><div class="cl-date">{E(d)}</div><div class="cl-body"><h2>{E(t)}</h2><div class="cl-tags">{"".join(f"<span>{E(x)}</span>" for x in tags)}</div><ul>{"".join(f"<li>{E(i)}</li>" for i in lis)}</ul></div></section>' for d, t, tags, lis in CHANGELOG)
    body = f"""<section class="s-hero"><div class="wrap reveal in"><h1>What’s new in Delivrie</h1><div class="btn-row"><a class="b-secondary" href="/changelog.xml">RSS feed</a><a class="b-ghost" href="/docs/changelog">In the docs</a></div></div></section>
  <section class="section cl"><div class="wrap">{items}</div></section>"""
    page("/changelog", "Changelog", "Everything new in Delivrie: SMTP relay, MCP tools, pricing, inbox, automations and API updates, newest first.", body)
    rss = "".join(f"<item><title>{E(t)}</title><link>https://delivrie.io/changelog</link><guid isPermaLink=\"false\">{E(d)}-{E(t)}</guid><description>{E(' '.join(lis))}</description></item>" for d, t, tags, lis in CHANGELOG)
    write_changelog_data()
    open(os.path.join(ROOT, "changelog.xml"), "w").write(f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Delivrie changelog</title><link>https://delivrie.io/changelog</link><description>New features and fixes in Delivrie.</description>{rss}</channel></rss>')

def write_changelog_data():
    """site_content.CHANGELOG is the one changelog. The docs tab and the daily changelog email read these copies."""
    import json
    from datetime import datetime
    rows = []
    for d, t, tags, lis in CHANGELOG:
        iso = datetime.strptime(d, "%b %d, %Y").strftime("%Y-%m-%d")
        rows.append({"id": iso + "-" + re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-"), "date": d, "iso": iso, "title": t, "tags": tags, "items": lis})
    data = json.dumps(rows, ensure_ascii=False, indent=1)
    head = "// Generated by tools/build_site.py from tools/site_content.py CHANGELOG. Edit it there, not here.\n"
    open(os.path.join(ROOT, "app/js/lib/changelog.js"), "w").write(head + "export const CHANGELOG = " + data + ";\n")
    open(os.path.join(ROOT, "supabase/functions/delivrie/changelog-data.ts"), "w").write(head + "export const CHANGELOG: { id: string; date: string; iso: string; title: string; tags: string[]; items: string[] }[] = " + data + ";\n")

def blog():
    cats = ["All"] + sorted({p["cat"] for p in POSTS})
    first, *rest = POSTS
    feat = f'<a class="featured reveal" href="/blog/{first["slug"]}"><div class="art"><img src="/assets/mark.svg" alt=""></div><div><span class="cat">{E(first["cat"])}</span><h2>{E(first["title"])}</h2><p>{E(first["lede"])}</p><span class="by">Delivrie team · {E(first["date"])} · {first["mins"]} min</span></div></a>'
    grid = '<div class="grid3 posts reveal-stagger">' + "".join(f'<a class="post" href="/blog/{p["slug"]}" data-cat="{E(p["cat"])}"><span class="cat">{E(p["cat"])}</span><h3>{E(p["title"])}</h3><p>{E(p["lede"])}</p><span class="by">Delivrie team · {E(p["date"])}</span></a>' for p in rest) + "</div>"
    body = f"""<section class="s-hero"><div class="wrap reveal in"><h1>Notes on email,<br> infrastructure and agents</h1><div class="cats">{"".join(f'<button class="{"on" if c == "All" else ""}" data-cat="{E(c)}">{E(c)}</button>' for c in cats)}</div></div></section>
  <section class="section blog"><div class="wrap">{feat}{grid}</div></section>
  {CTA}"""
    page("/blog", "Blog: email deliverability, DMARC and AI agents", "Guides and notes from the Delivrie team on email deliverability, DMARC, pricing and letting AI agents send email safely.", body)
    for p in POSTS:
        content = ""
        for kind, text in p["body"]:
            content += f"<h2>{E(text)}</h2>" if kind == "h" else f'<pre class="post-code"><code>{E(text)}</code></pre>' if kind == "code" else f"<p>{rich(text)}</p>"
        others = [o for o in POSTS if o is not p]
        more = "".join(f'<a class="post" href="/blog/{o["slug"]}"><span class="cat">{E(o["cat"])}</span><h3>{E(o["title"])}</h3><span class="by">{E(o["date"])}</span></a>' for o in others)
        body = f"""<article class="post-page"><div class="wrap narrow reveal in">
    <div class="crumb"><a href="/blog">Blog</a> › <span>{E(p["cat"])}</span></div>
    <h1>{E(p["title"])}</h1><p class="lede">{E(p["lede"])}</p>
    <div class="author"><img src="/assets/brand/app-icon.svg" width="32" height="32" alt=""><div><b>Delivrie team</b><span>{E(p["date"])} · {p["mins"]} min read</span></div></div>
    <div class="post-body">{content}</div>
    <h3 class="keep-h">Keep reading</h3><div class="grid2 posts">{more}</div>
  </div></article>
  {CTA}"""
        from datetime import datetime
        iso = datetime.strptime(p["date"], "%b %d, %Y").strftime("%Y-%m-%d")
        url = f"https://delivrie.io/blog/{p['slug']}"
        post_ld = {"@type": "BlogPosting", "headline": p["title"], "description": p["lede"], "datePublished": iso, "dateModified": iso,
                   "author": {"@id": "https://delivrie.io/#org"}, "publisher": ORG, "image": "https://delivrie.io/assets/og-image.jpg?v=7",
                   "mainEntityOfPage": url, "articleSection": p["cat"], "timeRequired": f"PT{p['mins']}M"}
        page(f"/blog/{p['slug']}", p["title"], p["lede"], body, jsonld=[post_ld, crumbs(("Home", "/"), ("Blog", "/blog"), (p["title"], f"/blog/{p['slug']}"))], og_type="article")

def status():
    body = """<section class="s-hero st-hero"><div class="wrap st-wrap reveal in"><h1>System status</h1>
    <p class="lede">Every part of Delivrie is checked automatically every five minutes, around the clock. This page updates itself.</p>
    <div class="st-banner" id="st-banner"><i></i><div><b>Checking systems…</b><span id="st-time" class="dim"></span></div></div>
    <div class="st-stats" id="st-stats"></div>
    <div class="st-head"><h2 class="h2 sm">Components</h2><span class="st-legend"><span><i class="b ok"></i>Operational</span><span><i class="b degraded"></i>Degraded</span><span><i class="b down"></i>Outage</span><span><i class="b none"></i>No data</span></span></div>
    <div class="st-list" id="st-list"><div class="st-row"><span class="dim">Loading…</span></div></div>
    <h2 class="h2 sm">Incidents</h2><div class="st-inc" id="st-inc"><p class="dim">Loading…</p></div>
    <p class="dim st-foot">Something not working for you? Email <a href="mailto:support@delivrie.io">support@delivrie.io</a> or use the chat in your dashboard. Status data: <a href="/api/public/status">/api/public/status</a>.</p>
  </div></section>"""
    page("/status", "System status", "Live status of Delivrie: email API, sending, delivery, SMTP relay, webhooks, scheduled sends and the dashboard, with 90 days of uptime.", body)

def contact_sales():
    feats = [("zap", "Volume pricing", "Discounts from 1M emails a month, billed in US dollars."), ("shield", "Security review", "Our DPA, security answers and a call with the team."), ("globe", "Dedicated IPs", "Warm-up plans and help with deliverability."), ("users", "Migration help", "We help you move templates, contacts and suppressions.")]
    fl = "".join(f'<div class="cs-f"><span class="fic">{ICON[i]}</span><div><b>{E(t)}</b><span>{E(d)}</span></div></div>' for i, t, d in feats)
    body = f"""<section class="cs"><div class="wrap cs-grid">
    <div class="reveal in"><h1>Talk to our team</h1><p class="lede">High volume, dedicated IPs or a custom contract? Tell us what you are sending and we will reply within one business day.</p>{fl}</div>
    <form class="cs-form reveal in" id="sales-form" novalidate>
      <div class="two"><label>First name<input name="first_name" required maxlength="80" autocomplete="given-name"></label><label>Last name<input name="last_name" required maxlength="80" autocomplete="family-name"></label></div>
      <label>Work email<input name="email" type="email" required maxlength="254" autocomplete="email"></label>
      <label>Company<input name="company" required maxlength="120" autocomplete="organization"></label>
      <label>Monthly email volume<select name="volume"><option>Under 100k</option><option>100k – 1M</option><option selected>1M – 5M</option><option>5M+</option></select></label>
      <label>Country<select name="country"><option value="">Select a country</option><option>United States</option><option>United Kingdom</option><option>Canada</option><option>Germany</option><option>France</option><option>Netherlands</option><option>Ireland</option><option>Spain</option><option>Brazil</option><option>Mexico</option><option>India</option><option>Singapore</option><option>Japan</option><option>Australia</option><option>United Arab Emirates</option><option>South Africa</option><option>Nigeria</option><option>Kenya</option><option>Ghana</option><option>Other</option></select></label>
      <label>How can we help?<textarea name="message" rows="4" maxlength="4000" placeholder="We send OTPs and statements and want dedicated IPs…"></textarea></label>
      <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="b-primary" type="submit">Contact sales</button>
      <p class="dim small">By submitting you agree to our <a href="/privacy">Privacy Policy</a>. We reply within one business day.</p>
      <div class="cs-done" hidden><b>Thanks, we got it.</b><span>We will reply to your work email within one business day.</span></div>
    </form></div></section>"""
    page("/contact-sales", "Contact sales", "Talk to Delivrie about high-volume email pricing, dedicated IPs, custom contracts and security reviews.", body)

def support():
    feats = [("book", "Documentation", "Guides for sending, domains, webhooks, the API and the MCP server.", "/docs", "Read the docs"),
             ("mail", "Email support", "Write to support@delivrie.io. We reply within one business day, Monday to Friday (UTC+1).", "mailto:support@delivrie.io", "Email support"),
             ("zap", "System status", "Live status of the API, sending, delivery, webhooks and dashboard.", "/status", "View status"),
             ("shield", "Security", "Report a vulnerability or ask about how we protect your data.", "mailto:security@delivrie.io", "Email security")]
    cards_html = "".join(f'<article class="fcard"><span class="fic">{ICON.get(i, ICON["spark"])}</span><h3>{E(t)}</h3><p>{E(d)}</p><p><a href="{h}">{E(l)} &rarr;</a></p></article>' for i, t, d, h, l in feats)
    faq = [("I connected Delivrie to ChatGPT or Claude. How do I disconnect it?", "In Delivrie, open Settings, then Connected apps, and revoke the app. You can also remove it from the AI app's connector settings."),
           ("Why can't the assistant send from my address?", "Delivrie only sends from domains you have verified in Domains. Add your domain, publish the DNS records, then try again."),
           ("Which plan am I on and how much have I used?", "Open Billing in the dashboard, or ask your assistant to show your Delivrie usage.")]
    faq_html = "".join(f'<article class="fcard"><h3>{E(q)}</h3><p>{E(a)}</p></article>' for q, a in faq)
    body = hero("Support", "How can we help?", "Docs for most questions, and a person for the rest. Email support@delivrie.io and we reply within one business day.", [("Email support", "mailto:support@delivrie.io", "b-primary"), ("Read the docs", "/docs", "b-secondary")])
    body += f'<section class="section"><div class="wrap"><div class="grid4 reveal-stagger">{cards_html}</div></div></section>'
    body += f'<section class="section"><div class="wrap"><h2 style="margin:0 0 20px">Common questions</h2><div class="grid3">{faq_html}</div></div></section>'
    page("/support", "Support", "Get help with Delivrie: documentation, email support, system status and security contacts.", body, jsonld=[crumbs(("Home", "/"), ("Support", "/support")), {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]}])

def not_found():
    body = f"""<section class="nf"><div class="wrap reveal in"><span class="code">404</span><h1>This page bounced</h1><p class="lede">The link may be old or mistyped. Even our best deliverability can’t route this one.</p>
    <div class="btn-row"><a class="b-primary" href="/">Back to home</a><a class="b-secondary" href="/docs">Search docs</a></div>
    <div class="links"><a href="/pricing">Pricing</a><a href="/docs">Docs</a><a href="/status">Status</a><a href="mailto:support@delivrie.io">Contact support</a></div></div></section>"""
    page("/404", "Page not found", "This page doesn’t exist.", body, noindex=True)

# ---------------------------------------------------------------- alternative pages (search: "Resend alternative", "cheaper than Resend", "Brevo alternative")
# Competitor figures: their published US-dollar prices (Resend checked 5 Dec 2026, Brevo 13 Nov 2026 via its Starter plan). Keep in step with pricing.ts.
ALTS = {
  "resend": {
    "name": "Resend", "slug": "resend-alternative", "checked": "5 December 2026",
    "title": "Resend vs Delivrie: the Resend alternative for AI agents · Delivrie",
    "desc": "Resend vs Delivrie: the same API request format, keys an AI agent can't misuse, prepaid credits and a hard spending cap. $4 for 8,000 emails, $10 for 20,000, and extra emails at half Resend's price.",
    "h1": "The Resend alternative<br> you can hand to an agent.",
    "lede": "Same request format as Resend’s /emails endpoint, so switching is a URL and key change. Give agents keys that can only send, from one domain, set a hard spending cap, and pay less at most volumes.",
    "rows": [("Free plan", "First month free: 4,000 emails to anyone, 500 a day, no card", "3,000 / month, 100 a day"),
             ("8,000 emails a month", "$4 (Basic)", "$20 (Pro)"),
             ("20,000 emails a month", "$10 (Starter)", "$20 (Pro)"),
             ("60,000 emails a month", "$20 (Pro)", "$29 (Pro + 10,000 extra at $0.90 per 1,000)"),
             ("100,000 emails a month", "$38 (Pro + 40,000 extra at $0.45 per 1,000)", "$65 (Pro + 50,000 extra), or $90 (Scale)"),
             ("200,000 emails a month", "$83 (Pro + 140,000 extra at $0.45 per 1,000)", "$155 (Pro + 150,000 extra at $0.90 per 1,000)"),
             ("Extra emails, per 1,000", "$0.40 to $0.45", "$0.90"),
             ("Marketing, 10,000 contacts", "$40 a month", "Not listed on Resend’s pricing page"),
             ("SMTP relay", "Yes, ports 587 and 465", "Yes"),
             ("MCP server for AI agents", "Yes, 106 tools with OAuth", "Yes"),
             ("Shared inbox for replies", "Yes", "Yes"),
             ("Email content kept", "30 days", "30 days")],
    "why": [("shield", "Safe to hand to an agent", "Give an agent a key with its own daily limit, a list of who it may email, and approval for big sends. It can’t lift those limits itself, and one switch pauses all sending."),
            ("zap", "A bill you can predict", "Buy prepaid credits that never expire, or set a hard spending cap: a send that would take overage past it is refused, not billed."),
            ("code", "Same API shape", "POST /emails with from, to, subject, html, text, cc, bcc, reply_to, headers, attachments, tags, template and an Idempotency-Key header. The response is { id }."),
            ("mail", "Less at every volume", "$4 for 8,000 emails, $10 for 20,000, and extra emails at $0.40 to $0.45 per 1,000 instead of $0.90.")],
    "better": {
      "us": [("Keys built for agents", "Per-key daily and monthly limits, an allowed-recipients rule, big sends held for a person to approve, expiry dates, a pause-all-sending switch, test addresses that never reach a real inbox, and an audit log on every plan."),
             ("No surprise bills", "Prepaid credits that never expire, and a hard spending cap you set in Billing."),
             ("Less at every volume", "8,000 emails for $4 and 20,000 for $10 instead of $20, 100,000 for $38 instead of $65, and extra emails at $0.40 to $0.45 per 1,000 instead of $0.90."),
             ("Switch without rewriting", "Keep the official Resend SDK and change one environment variable, or use ours, which sends React Email components the same way. We test the switch against our live API every day."),
             ("Built for AI coding", "An MCP server with 106 tools for Claude, Cursor and Codex, and docs your assistant can read as llms.txt and Markdown.")],
      "them": [("A free plan that keeps sending", "Resend’s free plan sends 3,000 real emails every month. Delivrie’s first month is free for 4,000 emails; after that, real sending starts at $4."),
               ("Sending regions on four continents", "Resend sends from the US, Ireland, Brazil and Japan. Delivrie sends from Ireland today."),
               ("A longer track record", "Resend has been running at large scale for longer, which matters if your procurement team asks.")],
      "pick_us": "You let AI agents send email and want keys they can’t misuse and a bill that can’t run away, or price matters: Delivrie costs less at every volume from 8,000 emails a month.",
      "pick_them": "You need to send from the US, Brazil or Japan, or you send under 3,000 emails a month and want to keep paying nothing after the first month.",
    },
    "before": 'curl https://api.resend.com/emails \\\n  -H "Authorization: Bearer re_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "Acme <hi@acme.com>",\n    "to": "ada@example.com",\n    "subject": "Welcome",\n    "html": "<p>Hi Ada</p>"\n  }\'',
    "after": 'curl https://delivrie.io/api/emails \\\n  -H "Authorization: Bearer dlv_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "Acme <hi@acme.com>",\n    "to": "ada@example.com",\n    "subject": "Welcome",\n    "html": "<p>Hi Ada</p>"\n  }\'',
    "steps": "Add and verify your domain in Delivrie, create an API key, then change the base URL and key, or keep the Resend SDK and set RESEND_BASE_URL=https://delivrie.io/api. Webhook events and payloads are the same; only the signature headers are named webhook-* instead of svix-*.",
    "faq": [("Is Delivrie cheaper than Resend?", "Yes, from 8,000 emails a month up. Basic is $4 for 8,000 emails, Starter $10 for 20,000 (Resend Pro is $20 for 50,000), and extra emails are $0.40 to $0.45 per 1,000 where Resend charges $0.90: 100,000 emails a month is $38 on Delivrie and $65 on Resend. Under 3,000 emails a month, Resend’s free plan costs nothing; Delivrie’s first month is free for 4,000 emails, then plans start at $4."),
            ("Is Delivrie a good Resend alternative?", "If you send transactional email through an API or SMTP, yes: the request format matches Resend’s /emails endpoint, and Delivrie adds broadcasts, automations, a shared inbox and an MCP server for AI agents on every plan."),
            ("Can I let an AI agent send email with Delivrie?", "Yes. Create a sending-only key and give it guardrails: a daily limit, who it may email (your contacts, or set domains), and a number of recipients above which a person must approve the send. Only a person in the dashboard can loosen them. Keep a spending cap in Billing, and use the test addresses while you build."),
            ("Can I switch from Resend without rewriting my code?", "Yes. Keep the official Resend SDK and set RESEND_BASE_URL=https://delivrie.io/api with a Delivrie API key, or change the base URL in your own HTTP calls. We run the Resend SDK against Delivrie’s live API every day to make sure it keeps working. Verify your sending domain in Delivrie first."),
            ("Is Delivrie better than Resend?", "It’s built for teams that let agents send: tighter keys, a hard spending cap and prepaid credits, and it costs less from 8,000 emails a month up. Resend sends from more regions and has a free plan that keeps sending after the first month. Pick the one that fits how you send."),
            ("Does Delivrie work for teams in the US?", "Yes. Prices are in US dollars, you can pay by card, and the API, SMTP relay and MCP server work from anywhere.")],
  },
  "brevo": {
    "name": "Brevo", "slug": "brevo-alternative",
    "title": "Brevo alternative for developers: cheaper email API · Delivrie",
    "desc": "A Brevo alternative built for developers: a simple email API, SMTP and MCP, no “Sent with Brevo” footer, Basic at $4 for 8,000 emails and Starter at $10 instead of $32.",
    "h1": "The Brevo alternative<br> built for developers.",
    "lede": "Brevo is a marketing suite. Delivrie is an email API: transactional email, broadcasts and an inbox with a clean REST API, SMTP and an MCP server, no provider footer and a third of the price at 20,000 emails.",
    "rows": [("Free plan", "First month free: 4,000 emails to anyone, 500 a day, no card", "300 a day, with a “Sent with Brevo” footer"),
             ("20,000 emails a month", "$10 (Starter)", "$32 (Starter)"),
             ("100,000 emails a month", "$38 (Pro + 40,000 extra)", "$82 (Starter)"),
             ("Extra emails", "$0.40 to $0.45 per 1,000", "Move up a plan"),
             ("Provider branding", "None", "“Sent with Brevo” on Starter unless you pay $12 a month"),
             ("SMTP relay", "Yes, ports 587 and 465", "Yes"),
             ("MCP server for AI agents", "Yes, 106 tools with OAuth", "Yes"),
             ("SMS, WhatsApp and CRM", "No", "Yes")],
    "why": [("zap", "A third of the price", "$10 a month for 20,000 emails instead of $32, and $38 for 100,000 instead of $82."),
            ("shield", "Your brand only", "No provider footer on any plan, so emails look like they come from you."),
            ("code", "Built for code", "One POST /emails call, signed webhooks, templates, test addresses and an MCP server for AI agents."),
            ("mail", "No daily cap on paid plans", "Send a launch or a burst of password resets without hitting a 300-a-day limit.")],
    "better": {
      "us": [("Built for developers", "One POST /emails call, signed webhooks, test addresses, an official Node.js SDK and guides for every major framework."),
             ("A third of the price", "20,000 emails for $10 instead of $32, and 100,000 for $38 instead of $82."),
             ("Your brand only", "No “Sent with Brevo” footer on any plan, and no add-on to pay for removing it."),
             ("No daily cap on paid plans", "A launch or a burst of password resets goes out in full."),
             ("Built for AI coding", "An MCP server with 106 tools, and docs your assistant can read as llms.txt and Markdown.")],
      "them": [("SMS and WhatsApp", "Send text and WhatsApp messages from the same account as your email."),
               ("A built-in CRM", "Deals, pipelines and contact history for a sales team."),
               ("A full marketing suite", "Landing pages, signup forms and a drag-and-drop campaign builder for marketers who don’t write code.")],
      "pick_us": "Your product sends email from code, or you want clean pricing without a provider footer.",
      "pick_them": "Your marketing team needs SMS, WhatsApp and a CRM in one place more than an email API.",
    },
    "before": 'curl https://api.brevo.com/v3/smtp/email \\\n  -H "api-key: xkeysib-…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "sender": { "email": "hi@acme.com" },\n    "to": [{ "email": "ada@example.com" }],\n    "subject": "Welcome",\n    "htmlContent": "<p>Hi Ada</p>"\n  }\'',
    "after": 'curl https://delivrie.io/api/emails \\\n  -H "Authorization: Bearer dlv_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "hi@acme.com",\n    "to": "ada@example.com",\n    "subject": "Welcome",\n    "html": "<p>Hi Ada</p>"\n  }\'',
    "steps": "Add and verify your domain in Delivrie, create an API key, then map sender to from, htmlContent to html and the to list to plain addresses. Import your contacts into Delivrie if you send broadcasts.",
    "faq": [("Is Delivrie cheaper than Brevo?", "For email, yes: Starter is $10 a month for 20,000 emails (Brevo Starter is $32), 100,000 emails cost $38 (Brevo Starter is $82), and there’s no paid add-on to remove a provider footer."),
            ("Is Delivrie a good Brevo alternative?", "If you mainly send transactional email and newsletters from your product, yes. If you rely on Brevo’s SMS, WhatsApp or CRM, Brevo still covers more."),
            ("Does Delivrie add a footer to my emails?", "No. Delivrie doesn’t add its own branding to your transactional emails on any plan."),
            ("Can I send newsletters with Delivrie?", "Yes. Every plan includes contacts for broadcasts, from 2,500 on Basic to 25,000 on Scale, with segments, topics and an unsubscribe page included.")],
  },
  "agentmail": {
    "name": "AgentMail", "slug": "agentmail-alternative", "checked": "28 December 2026",
    "title": "AgentMail vs Delivrie: the AgentMail alternative for AI agent inboxes · Delivrie",
    "desc": "AgentMail vs Delivrie: inboxes for AI agents with IMAP, SMTP, MCP and guardrails, plus transactional email and broadcasts. 10 inboxes for $4 instead of $20, and 150 for $20 instead of $200.",
    "h1": "The AgentMail alternative<br> that sends your product email too.",
    "lede": "Give every agent its own inbox in one call, with no DNS, and the limits and approvals that keep it safe. The same account sends your sign-in codes, receipts and newsletters, for a fraction of AgentMail’s price.",
    "rows": [("Free plan", "First month free: 4,000 emails, 500 a day, 3 inboxes, no card", "3,000 / month, 100 a day, 3 inboxes, with a “Sent via AgentMail” footer"),
             ("10 inboxes", "$4 (Basic, 8,000 emails)", "$20 (Developer, 10,000 emails)"),
             ("50 inboxes", "$10 (Starter, 20,000 emails)", "$60 (Developer + 40 inboxes at $1)"),
             ("150 inboxes", "$20 (Pro, up to 500 inboxes)", "$200 (Startup)"),
             ("100,000 emails a month", "$38 (Pro + 40,000 extra at $0.45 per 1,000)", "$200 (Startup, up to 15,000 a day)"),
             ("Extra emails, per 1,000", "$0.40 to $0.45", "$2, in monthly packs"),
             ("Daily sending limit", "None from your own domain; 500 to 10,000 a day per agents.delivrie.io address", "100 (Free), 1,000 (Developer), 15,000 (Startup)"),
             ("Instant addresses, no DNS", "Yes, name@agents.delivrie.io", "Yes, name@agentmail.to"),
             ("IMAP and SMTP for inboxes", "Yes, both", "SMTP relay; IMAP isn’t listed on its pricing page"),
             ("Pods, webhooks and WebSockets", "Yes", "Yes"),
             ("Guardrails for agent keys", "Per-key limits, recipient rules, approvals for big sends", "Allow and block lists"),
             ("Prompt-injection screening", "Every received email", "Agent Armor (Labs)"),
             ("Transactional email, broadcasts and automations", "Yes, on every plan", "Not listed"),
             ("MCP server for AI agents", "Yes, 106 tools with OAuth", "Yes"),
             ("Email content kept", "30 days", "Up to your storage: 3 GB free, 10 GB on Developer, unlimited on Startup")],
    "why": [("mail", "One account for every email", "Agent inboxes, your product’s sign-in codes and receipts, newsletters and automations, all from one API, one dashboard and one bill."),
            ("zap", "A fraction of the price", "10 inboxes for $4 instead of $20, 150 for $20 instead of $200, and extra emails at $0.40 to $0.45 per 1,000 instead of $2."),
            ("shield", "Keys an agent can’t misuse", "Give each agent a key that only reaches its own inbox or pod, with a daily limit, a list of who it may email and approval for big sends."),
            ("code", "No daily cap on your own domain", "Send from your own domain without a daily limit on any paid plan. AgentMail’s Developer plan stops at 1,000 emails a day.")],
    "better": {
      "us": [("Agent inboxes and product email together", "Inboxes for your agents, plus transactional email, broadcasts and automations on every plan, so you don’t run two email providers."),
             ("Lower price at every size", "$4 for 10 inboxes and 8,000 emails, $10 for 50 inboxes, $20 for up to 500 inboxes, and 100,000 emails for $38 instead of $200."),
             ("Guardrails built in", "Inbox- and pod-scoped keys, per-key daily and monthly limits, recipient rules, approvals for big sends and a pause-all-sending switch. Only a person can loosen them."),
             ("Screened for prompt injection", "Every received email is checked for text written to steer the AI reading it. Risky emails can’t be forwarded by the inbox agent, and clear attacks never reach it."),
             ("IMAP and SMTP for every inbox", "Connect any mail client or agent framework that speaks IMAP and SMTP, as well as the API, MCP server, webhooks and WebSockets.")],
      "them": [("A free plan that keeps going", "AgentMail’s free plan sends 3,000 emails a month for as long as you like, with its footer. Delivrie’s first month is free, then plans start at $4."),
               ("Long mail history", "AgentMail keeps mail up to your storage, with unlimited storage on its $200 Startup plan. Delivrie keeps the full body of each email for 30 days."),
               ("Compliance and hosting options", "AgentMail shares a SOC 2 report on Startup, and offers EU cloud, bring-your-own cloud and white-label on Enterprise.")],
      "pick_us": "You want agent inboxes and your product’s email in one place, with guardrails, at a lower price.",
      "pick_them": "You need to keep every email for longer than 30 days, a SOC 2 report today, or hosting in your own cloud.",
    },
    "before": 'curl -X POST https://api.agentmail.to/v0/inboxes/$INBOX_ID/messages/send \\\n  -H "Authorization: Bearer $AGENTMAIL_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "to": "ada@example.com",\n    "subject": "Your research summary",\n    "text": "Hi Ada, here are the results."\n  }\'',
    "after": 'curl https://delivrie.io/api/emails \\\n  -H "Authorization: Bearer dlv_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "research-bot@agents.delivrie.io",\n    "to": "ada@example.com",\n    "subject": "Your research summary",\n    "text": "Hi Ada, here are the results."\n  }\'',
    "steps": "Create an inbox for each agent with POST /inboxes, or create_inbox in the MCP server, and it gets an address on agents.delivrie.io straight away. Send from that address with POST /emails, answer threads with reply_to_thread, and point your webhook at Delivrie: received mail arrives as email.received.",
    "faq": [("Is Delivrie cheaper than AgentMail?", "Yes. 10 inboxes cost $4 on Delivrie and $20 on AgentMail, 150 inboxes cost $20 instead of $200, and 100,000 emails a month cost $38 instead of $200. Extra emails are $0.40 to $0.45 per 1,000 on Delivrie and $2 on AgentMail. AgentMail’s free plan keeps sending 3,000 emails a month; Delivrie’s first month is free, then plans start at $4."),
            ("Is Delivrie a good AgentMail alternative?", "If your agents need their own inboxes, yes: instant addresses with no DNS, threads, drafts, pods, IMAP and SMTP, webhooks, WebSockets and an MCP server. Delivrie also sends your product’s transactional email, broadcasts and automations from the same account."),
            ("Can my agent get its own email address without setting up DNS?", "Yes. Create an inbox without an address and it gets one on agents.delivrie.io, receiving straight away. You can also give agents inboxes on your own domain."),
            ("Does Delivrie protect agents from prompt injection in email?", "Yes. Delivrie checks every received email for text written to steer the AI reading it. Risky emails can’t be forwarded by the inbox agent, and clear attacks are kept from the agent entirely."),
            ("Can I limit what an agent sends?", "Yes. Give the agent a key that only reaches its inbox or pod, with a daily limit, a list of who it may email, and a recipient count above which a person must approve. Only a person in the dashboard can loosen them."),
            ("When is AgentMail the better choice?", "When you need to keep every email for longer than 30 days, a SOC 2 report today, EU or bring-your-own cloud hosting, or a free plan that keeps sending after the first month.")],
  },
}

# More competitors (prices from each company's published pricing on 28 December 2026; SendGrid via its US price list).
FREE_MONTH = "First month free: 4,000 emails to anyone, 500 a day, no card"
GUARD = ("Keys built for agents", "Per-key daily and monthly limits, an allowed-recipients rule, big sends held for a person to approve, expiry dates, a pause-all-sending switch and an audit log on every plan.")
MCP_ROW = ("MCP server for AI agents", "Yes, 106 tools with OAuth", "Not listed on its pricing page")
CODE_AFTER = 'curl https://delivrie.io/api/emails \\\n  -H "Authorization: Bearer dlv_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "Acme <hi@acme.com>",\n    "to": "ada@example.com",\n    "subject": "Welcome",\n    "html": "<p>Hi Ada</p>"\n  }\''
ALTS.update({
  "sendgrid": {
    "name": "SendGrid", "slug": "sendgrid-alternative", "checked": "28 December 2026",
    "title": "SendGrid vs Delivrie: the SendGrid alternative for developers and AI agents · Delivrie",
    "desc": "SendGrid vs Delivrie: a simple email API with no 60-day trial cut-off, keys built for AI agents, an inbox and an MCP server. $4 for 8,000 emails and $10 for 20,000, against SendGrid's $19.95.",
    "h1": "The SendGrid alternative<br> without the 60-day cut-off.",
    "lede": "One clean POST /emails call, a first month free with 4,000 emails to anyone, and keys an AI agent can’t misuse. Pay less under 50,000 and over 100,000 emails a month.",
    "rows": [("Free plan", FREE_MONTH, "60-day trial, 100 a day, then sending stops"),
             ("8,000 emails a month", "$4 (Basic)", "$19.95 (Essentials, 50,000)"),
             ("20,000 emails a month", "$10 (Starter)", "$19.95 (Essentials, 50,000)"),
             ("50,000 emails a month", "$20 (Pro, 60,000)", "$19.95 (Essentials)"),
             ("100,000 emails a month", "$38 (Pro + 40,000 extra)", "$34.95 (Essentials), or $89.95 (Pro, with a dedicated IP)"),
             ("300,000 emails a month", "$128 (Pro + 240,000 extra at $0.45 per 1,000)", "$249 (Pro)"),
             ("Dedicated IP", "On request on Scale", "Included on Pro; extra IPs $30 a month"),
             ("Receiving email", "Inbox with threads, drafts and an inbox agent", "Inbound Parse webhook"),
             ("Broadcasts and automations", "Included, with 2,500 to 25,000 contacts", "Marketing Campaigns, a separate plan"),
             MCP_ROW,
             ("Guardrails for agent keys", "Limits, recipient rules, approvals", "Not listed")],
    "why": [("zap", "No trial that runs out", "Your first month is free with 4,000 real emails, and plans start at $4. Nothing stops sending on day 60."),
            ("code", "A simpler API", "POST /emails with from, to, subject and html, and the response is { id }. No personalizations array, no content blocks."),
            ("shield", "Safe to hand to an agent", "Give an agent a key with its own daily limit, a list of who it may email and approval for big sends. Only a person can loosen them."),
            ("mail", "One plan for everything", "Transactional email, broadcasts, automations and a shared inbox on every plan, instead of a separate marketing product.")],
    "better": {
      "us": [("Less for small and large senders", "8,000 emails for $4 and 20,000 for $10 instead of $19.95, and 300,000 for $128 instead of $249."),
             GUARD,
             ("Everything on one plan", "Broadcasts, automations, contacts and an inbox with an AI agent, without buying a second product."),
             ("Built for AI coding", "An MCP server with 106 tools for Claude, Cursor and Codex, and docs your assistant can read as llms.txt and Markdown."),
             ("A first month that sends for real", "4,000 emails to anyone in your first month, with no card and no trial deadline.")],
      "them": [("About the same at 50,000 to 100,000", "SendGrid Essentials is $19.95 for 50,000 and $34.95 for 100,000, close to or a little under Delivrie’s $20 and $38."),
               ("A dedicated IP on Pro", "SendGrid’s $89.95 Pro plan includes a dedicated IP. Delivrie offers one on request on Scale."),
               ("Twilio’s scale and track record", "SendGrid has run very large senders for many years, which matters if your procurement team asks.")],
      "pick_us": "You want a simple API, keys you can hand to an AI agent, and broadcasts and an inbox on the same plan, or you send under 50,000 or over 100,000 emails a month.",
      "pick_them": "You send 50,000 to 100,000 emails a month and price is all that matters, or you need a dedicated IP on a mid-sized plan.",
    },
    "before": 'curl https://api.sendgrid.com/v3/mail/send \\\n  -H "Authorization: Bearer $SENDGRID_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "personalizations": [{ "to": [{ "email": "ada@example.com" }] }],\n    "from": { "email": "hi@acme.com", "name": "Acme" },\n    "subject": "Welcome",\n    "content": [{ "type": "text/html", "value": "<p>Hi Ada</p>" }]\n  }\'',
    "after": CODE_AFTER,
    "steps": "Add and verify your domain in Delivrie, create an API key, then send with POST /emails: from and to become plain addresses, and the content array becomes html or text. For tools that only speak SMTP, change the host to smtp.delivrie.io and keep port 587.",
    "faq": [("Is Delivrie cheaper than SendGrid?", "Under 50,000 and over 100,000 emails a month, yes: 8,000 emails cost $4 and 20,000 cost $10 where SendGrid Essentials starts at $19.95, and 300,000 cost $128 where SendGrid Pro is $249. Between 50,000 and 100,000, SendGrid Essentials ($19.95 and $34.95) is about the same as Delivrie ($20 and $38)."),
            ("Does Delivrie have a free plan like SendGrid’s trial?", "Your first month is free, with up to 4,000 emails to anyone from your own domain, 500 a day and no card. SendGrid’s free trial sends 100 emails a day and stops after 60 days."),
            ("Is Delivrie a good SendGrid alternative?", "If you send transactional email and newsletters from your product, yes: one simple API and SMTP relay, broadcasts, automations and an inbox on every plan, and an MCP server for AI agents."),
            ("Can I move from SendGrid’s SMTP relay?", "Yes. Point your app at smtp.delivrie.io on port 587 or 465 with a Delivrie API key as the password. Mail sent over SMTP gets the same limits, logs and webhooks as the API."),
            ("When is SendGrid the better choice?", "When you send 50,000 to 100,000 emails a month and only price matters, or you want a dedicated IP included on a mid-sized plan.")],
  },
  "mailgun": {
    "name": "Mailgun", "slug": "mailgun-alternative", "checked": "28 December 2026",
    "title": "Mailgun vs Delivrie: the cheaper Mailgun alternative for developers · Delivrie",
    "desc": "Mailgun vs Delivrie: 10,000 emails for under $5 instead of $15, 100,000 for $38 instead of $90, logs kept 30 days, an inbox on every plan and keys built for AI agents.",
    "h1": "The Mailgun alternative<br> at under half the price.",
    "lede": "Send through the API or SMTP for less than half of Mailgun’s price at most volumes, keep 30 days of email on every plan, and receive mail into an inbox, not just a route.",
    "rows": [("Free plan", FREE_MONTH, "3,000 / month, 100 a day"),
             ("10,000 emails a month", "$4.90 (Basic + 2,000 extra)", "$15 (Basic)"),
             ("50,000 emails a month", "$20 (Pro, 60,000)", "$35 (Foundation)"),
             ("100,000 emails a month", "$38 (Pro + 40,000 extra)", "$90 (Scale)"),
             ("Extra emails, per 1,000", "$0.40 to $0.45", "$1.10 to $1.80"),
             ("Logs and email kept", "30 days on every plan", "1 day (Free, Basic), 5 days (Foundation), 30 days (Scale)"),
             ("Receiving email", "Inbox with threads, drafts and an inbox agent, on every plan", "Inbound routes: 1 (Free), 5 (Basic), all (Foundation and up)"),
             ("Broadcasts and automations", "Included, with 2,500 to 25,000 contacts", "Not part of Mailgun Send"),
             ("Dedicated IP", "On request on Scale", "From 100,000 emails a month"),
             MCP_ROW,
             ("Guardrails for agent keys", "Limits, recipient rules, approvals", "Not listed")],
    "why": [("zap", "Under half the price", "10,000 emails for $4.90 instead of $15, 100,000 for $38 instead of $90, and extra emails at $0.45 per 1,000 instead of up to $1.80."),
            ("chart", "30 days of logs on every plan", "See every email’s status, events and full content for 30 days, even on $4 Basic. Mailgun keeps 1 day below Foundation."),
            ("mail", "An inbox, not just a route", "Received mail lands in a shared inbox with threads, drafts and an agent that can answer, alongside the email.received webhook."),
            ("shield", "Safe to hand to an agent", "Give an agent a key with its own daily limit, a list of who it may email and approval for big sends. Only a person can loosen them.")],
    "better": {
      "us": [("Lower price at every volume", "$4 for 8,000 emails, $20 for 60,000 and $38 for 100,000, with extra emails at $0.40 to $0.45 per 1,000."),
             ("Logs you can use", "30 days of status, events and content on every plan, instead of 1 day on Mailgun’s Free and Basic plans."),
             ("Broadcasts and automations included", "Newsletters, segments and event-triggered emails on every plan, with no second product."),
             GUARD,
             ("Built for AI coding", "An MCP server with 106 tools for Claude, Cursor and Codex, and docs your assistant can read as llms.txt and Markdown.")],
      "them": [("Email validation", "Mailgun can check whether addresses exist before you send, as an add-on or included on Scale."),
               ("Dedicated IPs sooner", "Mailgun includes a dedicated IP from 100,000 emails a month. Delivrie offers one on request on Scale."),
               ("Phone support and SSO on Scale", "Mailgun’s $90 Scale plan adds live phone and chat support and SAML single sign-on.")],
      "pick_us": "You want to pay less, keep 30 days of logs on every plan, and receive mail into an inbox your team or agent can answer from.",
      "pick_them": "You need built-in address validation, a dedicated IP at 100,000 emails a month, or phone support.",
    },
    "before": 'curl -s --user "api:$MAILGUN_API_KEY" \\\n  https://api.mailgun.net/v3/mg.acme.com/messages \\\n  -F from="Acme <hi@acme.com>" \\\n  -F to=ada@example.com \\\n  -F subject="Welcome" \\\n  -F html="<p>Hi Ada</p>"',
    "after": CODE_AFTER,
    "steps": "Add and verify your domain in Delivrie, create an API key, then send JSON to POST /emails instead of form fields to /messages. Replace inbound routes with a receiving domain and the email.received webhook. SMTP users change the host to smtp.delivrie.io.",
    "faq": [("Is Delivrie cheaper than Mailgun?", "Yes, at every volume: 10,000 emails cost $4.90 instead of $15, 50,000 cost $20 instead of $35, and 100,000 cost $38 instead of $90. Extra emails are $0.40 to $0.45 per 1,000 on Delivrie and $1.10 to $1.80 on Mailgun."),
            ("How long does Delivrie keep logs?", "30 days on every plan, including the full content of each email. After that the content is deleted, while the recipient, status and every event stay. Mailgun keeps logs for 1 day on Free and Basic, 5 days on Foundation and 30 days on Scale."),
            ("Can I receive email with Delivrie like Mailgun routes?", "Yes. Received mail arrives as an email.received webhook and in a shared inbox with threads, drafts, search and an inbox agent, on every plan."),
            ("Is Delivrie a good Mailgun alternative?", "If you send transactional email and newsletters through an API or SMTP, yes, and it costs less than half of Mailgun at most volumes."),
            ("When is Mailgun the better choice?", "When you need built-in email address validation, a dedicated IP at 100,000 emails a month, or phone support.")],
  },
  "postmark": {
    "name": "Postmark", "slug": "postmark-alternative", "checked": "28 December 2026",
    "title": "Postmark vs Delivrie: the Postmark alternative with broadcasts and an inbox · Delivrie",
    "desc": "Postmark vs Delivrie: transactional email plus broadcasts, automations and an inbox on every plan. 10,000 emails for under $5 instead of $15, and extra emails at $0.45 per 1,000 instead of up to $1.80.",
    "h1": "The Postmark alternative<br> with broadcasts and an inbox.",
    "lede": "Fast transactional email through the API or SMTP, plus newsletters, automations and a shared inbox on every plan, for a fraction of Postmark’s price.",
    "rows": [("Free plan", FREE_MONTH, "100 emails a month"),
             ("10,000 emails a month", "$4.90 (Basic + 2,000 extra)", "$15 (Basic), $16.50 (Pro), $18 (Platform)"),
             ("Extra emails, per 1,000", "$0.40 to $0.45", "$1.20 to $1.80"),
             ("Receiving email", "On every plan, with an inbox", "Pro and Platform"),
             ("Message history", "30 days", "45 days, up to 365 as an add-on"),
             ("Broadcasts", "Contacts, segments and an unsubscribe page included", "Broadcast streams sent from your code"),
             ("Automations", "Included", "Not listed"),
             ("Dedicated IP", "On request on Scale", "Add-on from $50 a month, from 300,000 emails"),
             MCP_ROW,
             ("Guardrails for agent keys", "Limits, recipient rules, approvals", "Not listed")],
    "why": [("zap", "A fraction of the price", "10,000 emails for $4.90 instead of $15 to $18, and extra emails at $0.40 to $0.45 per 1,000 instead of $1.20 to $1.80."),
            ("mail", "More than transactional", "Send newsletters to contacts and segments and run automations from the same account, with the same API."),
            ("chart", "Inbound on every plan", "Receive email into a shared inbox and through the email.received webhook on every plan, not only Pro and up."),
            ("shield", "Safe to hand to an agent", "Give an agent a key with its own daily limit, a list of who it may email and approval for big sends. Only a person can loosen them.")],
    "better": {
      "us": [("Lower price", "10,000 emails for $4.90, 60,000 for $20 and 100,000 for $38, with extra emails at $0.40 to $0.45 per 1,000."),
             ("Broadcasts and automations", "Contacts, segments, topics, an unsubscribe page and event-triggered emails on every plan."),
             ("Receiving on every plan", "A shared inbox with threads, drafts and an inbox agent, from $4 Basic."),
             GUARD,
             ("Built for AI coding", "An MCP server with 106 tools for Claude, Cursor and Codex, and docs your assistant can read as llms.txt and Markdown.")],
      "them": [("A long reputation for fast delivery", "Postmark has been known for fast, reliable transactional delivery for many years."),
               ("Longer message history", "Postmark keeps 45 days of history, and up to 365 days as an add-on. Delivrie keeps 30 days."),
               ("A free developer plan that never ends", "Postmark’s free plan sends 100 emails a month for as long as you like. Delivrie’s first month is free, then plans start at $4.")],
      "pick_us": "You want transactional email, newsletters, automations and an inbox in one place, at a much lower price.",
      "pick_them": "You need more than 30 days of message history, or you want Postmark’s long track record for transactional email only.",
    },
    "before": 'curl https://api.postmarkapp.com/email \\\n  -H "Accept: application/json" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Postmark-Server-Token: $POSTMARK_SERVER_TOKEN" \\\n  -d \'{\n    "From": "hi@acme.com",\n    "To": "ada@example.com",\n    "Subject": "Welcome",\n    "HtmlBody": "<p>Hi Ada</p>",\n    "MessageStream": "outbound"\n  }\'',
    "after": CODE_AFTER,
    "steps": "Add and verify your domain in Delivrie, create an API key, then send to POST /emails with lowercase fields: From becomes from, HtmlBody becomes html, TextBody becomes text. Message streams map to tags, and broadcast streams to Delivrie broadcasts.",
    "faq": [("Is Delivrie cheaper than Postmark?", "Yes. 10,000 emails cost $4.90 on Delivrie and $15 to $18 on Postmark, and extra emails are $0.40 to $0.45 per 1,000 instead of $1.20 to $1.80."),
            ("Can Delivrie send broadcasts like Postmark’s broadcast streams?", "Yes, and more: Delivrie keeps your contacts, segments and topics, adds an unsubscribe page, and sends broadcasts from the dashboard or the API. Automations send emails when events happen."),
            ("Can I receive email on every Delivrie plan?", "Yes. Received mail arrives through the email.received webhook and in a shared inbox, from $4 Basic. On Postmark, inbound needs Pro or Platform."),
            ("How long does Delivrie keep message history?", "30 days, including the full content. After that the content is deleted, while the recipient, status and every event stay. Postmark keeps 45 days, and up to 365 as an add-on."),
            ("When is Postmark the better choice?", "When you need more than 30 days of message history, or want Postmark’s long record for transactional email only.")],
  },
  "loops": {
    "name": "Loops", "slug": "loops-alternative", "checked": "28 December 2026",
    "title": "Loops vs Delivrie: the Loops alternative priced by email, not contacts · Delivrie",
    "desc": "Loops vs Delivrie: product email and newsletters for SaaS with an API, SMTP relay, inbox and MCP server. 5,000 contacts for $10 instead of $49, and no provider footer.",
    "h1": "The Loops alternative<br> priced by email, not contacts.",
    "lede": "Product email, newsletters and automations for your SaaS, plus an SMTP relay, an inbox and an MCP server. 5,000 contacts cost $10 a month instead of $49.",
    "rows": [("Free plan", FREE_MONTH, "Up to 1,000 contacts, 4,000 sends a month, “Powered by Loops” footer"),
             ("5,000 contacts", "$10 (Starter, 20,000 emails)", "$49 (Growth)"),
             ("10,000 contacts", "$20 (Pro, 60,000 emails)", "From $49, rising with contacts"),
             ("How you pay", "By emails sent; contacts included by plan", "By contacts; unlimited sends on Growth"),
             ("Transactional email", "Yes, API and SMTP relay", "Yes, API"),
             ("SMTP relay", "Yes, ports 587 and 465", "Not listed on its pricing page"),
             ("Receiving email", "Inbox with threads, drafts and an inbox agent", "Not listed"),
             ("AI tools", "MCP server with 106 tools, Claude Code plugin", "Claude, ChatGPT and Codex integrations"),
             ("Guardrails for agent keys", "Limits, recipient rules, approvals", "Not listed")],
    "why": [("zap", "Pay for email, not contacts", "5,000 contacts for $10 and 10,000 for $20, with your product’s transactional email on the same plan."),
            ("code", "API and SMTP", "Send from code with POST /emails or from any tool that speaks SMTP, like Supabase Auth or WordPress."),
            ("mail", "Replies land in an inbox", "When customers answer your emails, the replies arrive in a shared inbox your team or agent can answer from."),
            ("shield", "Safe to hand to an agent", "Give an agent a key with its own daily limit, a list of who it may email and approval for big sends. Only a person can loosen them.")],
    "better": {
      "us": [("Lower price for growing lists", "5,000 contacts for $10 instead of $49, and 10,000 for $20, with 20,000 and 60,000 emails included."),
             ("SMTP relay and an inbox", "Connect tools that only speak SMTP, and receive replies into a shared inbox with an inbox agent."),
             ("No provider footer", "Your emails carry only your brand, on every plan, including your free first month."),
             GUARD,
             ("Built for AI coding", "An MCP server with 106 tools for Claude, Cursor and Codex, and docs your assistant can read as llms.txt and Markdown.")],
      "them": [("Unlimited sends on Growth", "Loops charges by contacts, so a small list that you email very often can cost less on Loops."),
               ("A free plan that keeps going", "Loops is free for up to 1,000 contacts and 4,000 sends a month, with its footer. Delivrie’s first month is free, then plans start at $4."),
               ("An editor made for marketers", "Loops is built around a visual editor and campaigns for non-developers.")],
      "pick_us": "You want your product email, newsletters, an SMTP relay and an inbox in one place, priced by email instead of by contacts.",
      "pick_them": "You have a small list that you email very often, or your marketing team wants Loops’ editor more than an API.",
    },
    "before": 'curl https://app.loops.so/api/v1/transactional \\\n  -H "Authorization: Bearer $LOOPS_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "transactionalId": "welcome",\n    "email": "ada@example.com",\n    "dataVariables": { "name": "Ada" }\n  }\'',
    "after": 'curl https://delivrie.io/api/emails \\\n  -H "Authorization: Bearer dlv_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{\n    "from": "Acme <hi@acme.com>",\n    "to": "ada@example.com",\n    "template": { "id": "welcome", "variables": { "name": "Ada" } }\n  }\'',
    "steps": "Add and verify your domain in Delivrie, rebuild your templates in the visual editor or import their HTML, then send them with POST /emails and a template id. Import your contacts for newsletters, and move your loops to Delivrie automations.",
    "faq": [("Is Delivrie cheaper than Loops?", "For most growing lists, yes: 5,000 contacts cost $10 a month on Delivrie (with 20,000 emails) and $49 on Loops, and 10,000 contacts cost $20 (with 60,000 emails). Loops charges by contacts with unlimited sends, so a small list you email very often can cost less there."),
            ("Does Delivrie add a footer to my emails?", "No. Delivrie doesn’t add its own branding on any plan, including your free first month. Loops’ free plan adds a “Powered by Loops” footer."),
            ("Can I send transactional email and newsletters from one account?", "Yes. Send product email through the API or SMTP, and newsletters to contacts and segments, with automations that send when events happen."),
            ("Is Delivrie a good Loops alternative?", "If you’re a developer-led SaaS that wants product email, newsletters, an SMTP relay and an inbox in one place, yes."),
            ("When is Loops the better choice?", "When you have a small list you email very often, or your marketing team prefers Loops’ visual editor to an API.")],
  },
})

def alternative(key):
    a = ALTS[key]; n = a["name"]
    rows = "".join(f'<tr class="{x[3] if len(x) > 3 else ""}"><th scope="row">{E(x[0])}</th><td class="us">{E(x[1])}</td><td>{E(x[2])}</td></tr>' for x in a["rows"])
    why = cards(a["why"], 4)
    faq = "".join(f'<details class="faq-i"><summary>{E(q)}</summary><p>{E(x)}</p></details>' for q, x in a["faq"])
    body = hero(f"{n} alternative", a["h1"], a["lede"], [("Start free", "/signup", "b-primary"), ("Compare all four", "/compare", "b-secondary")], center=True)
    body += f"""<section class="section"><div class="wrap">{head2("Side by side", f"Delivrie vs {E(n)}", lede_html=f'Prices in US dollars, checked {a.get("checked", "13 November 2026")}.')}
      <div class="cmp-wrap reveal"><table class="cmp alt"><thead><tr><th></th><th class="us"><img src="/assets/logo.svg" alt="Delivrie" height="18"></th><th><img src="/assets/compare/{key}.png" alt="{E(n)}" height="17"></th></tr></thead><tbody>{rows}</tbody></table></div></div></section>"""
    body += f'<section class="section"><div class="wrap">{head2("Why switch", f"Why teams move from {E(n)} to Delivrie")}{why}</div></section>'
    b = a["better"]
    col = lambda title, items, us: f'<div class="bcard{" us" if us else ""}"><h3>{title}</h3><ul>' + "".join(f'<li class="{x[2] if len(x) > 2 else ""}"><b>{E(x[0])}</b><span>{E(x[1])}</span></li>' for x in items) + "</ul></div>"
    body += f"""<section class="section"><div class="wrap">{head2("Honest comparison", "Where each one is the better call", f"Delivrie isn’t the right choice for everyone. Here’s where {E(n)} wins too.")}
      <div class="better reveal-stagger">{col('Choose <img src="/assets/logo.svg" alt="Delivrie" height="18"> for', b["us"], True)}{col(f"Choose {E(n)} for", b["them"], False)}</div>
      <div class="pick reveal"><p><b>Pick Delivrie when</b> {E(b["pick_us"][0].lower() + b["pick_us"][1:])}</p><p><b>Pick {E(n)} when</b> {E(b["pick_them"][0].lower() + b["pick_them"][1:])}</p></div></div></section>"""
    body += f"""<section class="section"><div class="wrap">{head2("Switch", "Switch in a few minutes", a["steps"])}
      <div class="grid2 reveal-stagger"><div><div class="code-h">Before · {E(n)}</div><pre class="post-code"><code>{E(a["before"])}</code></pre></div><div><div class="code-h">After · Delivrie</div><pre class="post-code"><code>{E(a["after"])}</code></pre></div></div></div></section>"""
    body += f'<section class="section"><div class="wrap narrow">{head2("FAQ", f"Delivrie vs {E(n)}: common questions")}<div class="faq-list reveal">{faq}</div></div></section>' + CTA
    faq_ld = {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": x}} for q, x in a["faq"]]}
    path = "/" + a["slug"]
    page(path, a["title"], a["desc"], body, jsonld=[faq_ld, crumbs(("Home", "/"), ("Compare", "/compare"), (f"{n} alternative", path))], full_title=True)

def refresh_shell(fname):
    p = os.path.join(ROOT, fname); s = open(p).read()
    if 'class="w-site"' in s: return  # redesigned page (tools/build_web.py) with its own nav and footer
    s = re.sub(r'<header class="nav">.*?</header>', lambda m: NAV, s, count=1, flags=re.S)
    s = re.sub(r'<footer class="footer">.*?</footer>', lambda m: FOOTER, s, count=1, flags=re.S)
    s = s.replace('href="mailto:sales@delivrie.io?subject=Delivrie%20for%20our%20team"', 'href="/contact-sales"')
    open(p, "w").write(s)

if __name__ == "__main__":
    for d in LEGAL: legal(d)
    about(); customers(); careers(); brand(); changelog(); blog(); status(); contact_sales(); support(); not_found()
    alternative("resend"); alternative("brevo"); alternative("agentmail")
    for f in ("index.html", "pricing.html", "pricing-classic.html"): refresh_shell(f)
    print("built", sum(len(fs) for _, _, fs in os.walk(os.path.join(ROOT, "pages"))), "pages")

from alts_more import MORE as _MORE_ALTS
ALTS.update(_MORE_ALTS)
