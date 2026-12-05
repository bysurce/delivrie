"""Pricing (Figma 1.2 · Pricing 759:372, mobile 839:7394).

Amounts and limits are the live ones (supabase/functions/billing/index.ts PLAN_LIMITS and pricing.ts), not the
placeholder figures in the design: Scale is $80, Starter has 12 domains and a 1,500 a day limit, Pro has 250 domains.
"""
from web import E, icon

# id, name, monthly, yearly (per year), emails, button label, href, then the card's detail in groups.
# Every figure matches the live limits: supabase/functions/delivrie/util.ts LIMITS and billing/index.ts.
PLANS = [
    ("free", "Free sandbox", 0, 0, "Test sends", "Start free", "/signup", "Build and test everything before you pay. No card.", [
        ("Sending", ["Send to your own team and the test addresses", "From the shared Delivrie sender", "No custom domain"]),
        ("Your setup", ["1 team member", "1 webhook endpoint", "Logs and email content kept 30 days"]),
        ("Agents", ["Claude Code plugin and skills", "MCP server for Claude, Cursor and Codex", "Per-key limits and approvals"]),
        ("Also included", ["The full API, dashboard and editor", "Everything under “Every plan includes” below"]),
    ]),
    ("basic", "Basic", 4, 40, "8,000", "Choose Basic", "/signup?plan=basic", "For a side project or your first real users.", [
        ("Sending", ["8,000 emails a month", "No daily limit", "Extra emails $0.45 per 1,000, so sending never stops"]),
        ("Your setup", ["1 custom domain", "1 team member", "1 webhook endpoint", "Logs and email content kept 30 days"]),
        ("Broadcasts", ["Newsletters to 2,500 contacts included"]),
        ("Support", ["Email support"]),
        ("Also included", ["Claude Code plugin, MCP server and agent guardrails", "Everything under “Every plan includes” below"]),
    ]),
    ("starter", "Starter", 10, 100, "20,000", "Get started", "/signup?plan=starter", "For a product with real users.", [
        ("Sending", ["20,000 emails a month", "Up to 1,500 a day", "Extra emails $0.45 per 1,000, so sending never stops"]),
        ("Your setup", ["12 custom domains", "5 team members", "10 webhook endpoints", "Logs and email content kept 30 days"]),
        ("Design", ["Brand kit: your logo, colours, fonts and footer on every email"]),
        ("Support", ["Email support"]),
        ("Also included", ["Claude Code plugin, MCP server and agent guardrails", "Broadcasts free up to 1,000 contacts", "Everything under “Every plan includes” below"]),
    ]),
    ("pro", "Pro", 20, 200, "60,000", "Choose Pro", "/signup?plan=pro", "For growing products and busy agents.", [
        ("Sending", ["60,000 emails a month", "No daily limit", "Extra emails $0.45 per 1,000, so sending never stops"]),
        ("Your setup", ["250 custom domains", "5 team members", "10 webhook endpoints", "Logs and email content kept 30 days"]),
        ("Design", ["Brand kit: your logo, colours, fonts and footer on every email"]),
        ("Support", ["Email support"]),
        ("Also included", ["Claude Code plugin, MCP server and agent guardrails", "Broadcasts free up to 1,000 contacts", "Everything under “Every plan includes” below"]),
    ]),
    ("scale", "Scale", 80, 800, "100,000", "Get started", "/signup?plan=scale", "For high volume and bigger teams.", [
        ("Sending", ["100,000 emails a month", "No daily limit", "Extra emails $0.40 per 1,000, our lowest rate", "Dedicated IP on request"]),
        ("Your setup", ["1,000 custom domains", "Unlimited team members", "Unlimited webhook endpoints", "Logs and email content kept 30 days"]),
        ("Design", ["Brand kit: your logo, colours, fonts and footer on every email"]),
        ("Support", ["Priority support"]),
        ("Also included", ["Claude Code plugin, MCP server and agent guardrails", "Broadcasts free up to 1,000 contacts", "Everything under “Every plan includes” below"]),
    ]),
]

# What every plan has, Free included.
EVERY_PLAN = [
    ("code", "Send from your code", ["REST API with idempotency keys", "SMTP relay on ports 587 and 465", "SDKs for Node, Python, Go, Ruby, PHP, Java, .NET and Rust", "Command-line tool: delivrie-cli", "Batch sending and scheduled sends"]),
    ("sparkle", "Built for AI agents", ["Claude Code plugin and email skills", "MCP server with 96 tools, signed in with OAuth", "Per-key daily and monthly limits, expiry and recipient rules", "Big sends held for a person to approve", "AI activity: every agent action, with Undo"]),
    ("mail", "Write and design", ["Templates with a visual editor", "Import your own HTML, checked before you publish", "Header blocks and 22 designed templates", "Variables, versions and test sends", "AI writing and rewriting"]),
    ("inbox", "Receive and reply", ["Inbound email to your domains", "Shared inbox with agent-drafted replies", "Labels and notes on every thread", "Forward and reply from the dashboard or the API"]),
    ("zap", "Automate and announce", ["Automations triggered by your app’s events", "Broadcasts with segments and topics", "One-click unsubscribe, as Gmail and Yahoo require", "Contacts and CSV imports"]),
    ("shield", "Deliverability and safety", ["DKIM, SPF and DMARC records for each domain", "Bounce and complaint handling, with suppressions", "Weekly deliverability digest and bounce watch", "Signed webhooks for every event", "Audit log and two-factor sign-in"]),
]

# Broadcasts are priced by contacts, on top of any plan above (billing/index.ts MARKETING).
CONTACT_TIERS = [
    ("Starter", "Free", "", "Up to 1,000 contacts", ["Unlimited broadcasts", "Segments, topics and CSV imports", "Scheduling and test sends", "One-click unsubscribe and an unsubscribe page with topics", "Delivered, opened, clicked and unsubscribed, per person"]),
    ("Growth", "$20", "$200 a year", "Up to 5,000 contacts", ["Everything in Starter", "Five times the contacts", "Works out at $4 per 1,000 contacts"]),
    ("Pro marketing", "$40", "$400 a year", "10,000 contacts included", ["Everything in Starter", "Then $3.50 per extra 1,000 contacts", "No cap on how big your list grows"]),
]

CHECK = icon("check")
DASH = '<span class="no">—</span>'

COMPARE = [
    ("Sending", [
        ("Who you can email", ["Your team and test addresses", "Anyone", "Anyone", "Anyone", "Anyone"]),
        ("Emails a month", ["Test sends", "8,000", "20,000", "60,000", "100,000"]),
        ("Daily limit", ["133", "None", "1,500", "None", "None"]),
        ("Extra emails, per 1,000", [DASH, "$0.45", "$0.45", "$0.45", "$0.40"]),
        ("Spending cap", [DASH, CHECK, CHECK, CHECK, CHECK]),
        ("Dedicated IP", [DASH, DASH, DASH, DASH, "On request"]),
        ("REST API, SMTP and SDKs", [CHECK] * 5),
        ("Batch and scheduled sends", [CHECK] * 5),
    ]),
    ("Your setup", [
        ("Custom domains", [DASH, "1", "12", "250", "1,000"]),
        ("Team members", ["1", "1", "5", "5", "Unlimited"]),
        ("Webhook endpoints", ["1", "1", "10", "10", "Unlimited"]),
        ("Logs and email content kept", ["30 days"] * 5),
        ("Audit log", ["30 days"] * 5),
        ("Two-factor sign-in", [CHECK] * 5),
        ("SSO", [DASH, DASH, DASH, DASH, "Enterprise"]),
    ]),
    ("Agents", [
        ("Claude Code plugin and skills", [CHECK] * 5),
        ("MCP server (96 tools)", [CHECK] * 5),
        ("Per-key limits, expiry and recipient rules", [CHECK] * 5),
        ("Approvals for big sends", [CHECK] * 5),
        ("AI activity with Undo", [CHECK] * 5),
        ("Inbox with agent-drafted replies", [CHECK] * 5),
    ]),
    ("Design and content", [
        ("Templates and visual editor", [CHECK] * 5),
        ("HTML import with checks", [CHECK] * 5),
        ("Header blocks and designed templates", [CHECK] * 5),
        ("Brand kit", [DASH, DASH, CHECK, CHECK, CHECK]),
        ("Automations", [CHECK] * 5),
        ("Broadcasts", ["Test sends", "2,500 contacts", "1,000 contacts free", "1,000 contacts free", "1,000 contacts free"]),
    ]),
    ("Support", [
        ("Docs and help in the dashboard", [CHECK] * 5),
        ("Email support", [DASH, CHECK, CHECK, CHECK, CHECK]),
        ("Priority support", [DASH, DASH, DASH, DASH, CHECK]),
    ]),
]

FAQ = [
    ("How much do broadcasts cost?", "Broadcasts are priced by contacts, on top of any plan: free up to 1,000 contacts, $20 a month up to 5,000, and $40 a month up to 10,000, then $3.50 per extra 1,000. So 2,000 contacts is $20 a month. Each email a broadcast sends counts toward your plan’s monthly emails. Sending from your code needs no contacts at all."),
    ("What happens if I go over my plan?", "Emails keep sending. Extra emails cost $0.45 per 1,000 on Basic, Starter and Pro and $0.40 on Scale, billed at the end of the month. Set a spending cap in Billing if you want a hard stop."),
    ("Do agent emails count differently?", "No. An email sent by an agent through the plugin or the MCP server counts the same as one sent from your code: each recipient is one email. A spending cap in Billing stops a runaway loop."),
    ("Can I change plans any time?", "Yes. Upgrades start straight away and the difference is charged for the rest of the period. If you downgrade, you keep your plan until the end of the period you paid for."),
    ("What can I do on the free sandbox?", "Everything except send to the public: the full API, SMTP, the Claude Code plugin, the MCP server, templates and the dashboard. Emails go to your own team and the test addresses (delivered@, bounced@ and complained@test.delivrie.io) from a shared Delivrie sender. When you’re ready to send from your own domain to anyone, Basic is $4 a month for 8,000 emails."),
    ("Is there a free trial of Pro?", "There’s no trial, but the free sandbox has the same API, Claude Code plugin and MCP server, so you can build and test everything before you pay. Basic at $4 a month is the cheapest way to send for real."),
]


def money(v):
    return f"${v:,.2f}".replace(".00", "") if v % 1 else f"${int(v):,}"


def hero():
    return f"""<section class="w-phero">
  <div class="w-glow" style="--wash:520px;--sweep:370px;--hz:402px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in">
    <h1>Pricing that scales<br class="w-d"> with your agents</h1>
    <p>Build in the free sandbox, then send for real from $4 a month. Every plan includes the API, the Claude Code plugin, the MCP server and guardrails.</p>
    <div class="w-seg" role="radiogroup" aria-label="Billing period" data-billing>
      <button type="button" role="radio" aria-checked="true" data-period="m">Monthly</button>
      <button type="button" role="radio" aria-checked="false" data-period="y">Yearly · 2 months free</button>
    </div>
  </div>
</section>"""


def plans():
    cards = ""
    for pid, name, mo, yr, emails, cta, href, blurb, groups in PLANS:
        pop = pid == "pro"
        per_y = money(round(yr / 12, 2)) if yr else "$0"
        vline = "Test sends only · no card" if pid == "free" else f"{emails} emails / month"
        detail = "".join(f'<div class="grp"><p class="gh">{E(g)}</p><ul>' + "".join(f'<li>{CHECK}<span>{E(x)}</span></li>' for x in items) + "</ul></div>" for g, items in groups)
        cards += f"""<div class="w-plan{" pop" if pop else ""}">
  <div class="h"><h2>{name}</h2>{'<span class="w-badge">Popular</span>' if pop else ""}</div>
  <div class="p"><b data-m="{money(mo)}" data-y="{per_y}">{money(mo)}</b><span>/ month</span></div>
  <p class="v" data-m="{vline}" data-y="{(emails + ' a month · ' + money(yr) + ' a year') if yr else vline}">{vline}</p>
  <p class="bl">{E(blurb)}</p>
  <a class="w-btn {"primary" if pop else "secondary"}" href="{href}" data-href-m="{href}" data-href-y="{href + ("&interval=yearly" if "?" in href else "")}"><span class="w-d">{cta}</span><span class="w-m">{"Start free" if pid == "free" else "Choose " + name}</span></a>
  <hr>{detail}
</div>"""
    every = "".join(f'<div class="c"><p class="t">{icon(ic)}<span>{E(t)}</span></p><ul>' + "".join(f'<li>{CHECK}<span>{E(x)}</span></li>' for x in items) + "</ul></div>" for ic, t, items in EVERY_PLAN)
    tiers = "".join(f"""<div class="w-tier"><p class="n">{E(n)}</p><div class="p"><b>{E(price)}</b>{'<span>/ month</span>' if price != "Free" else ""}</div><p class="v">{E(size)}{f' · {E(yr)}' if yr else ''}</p><hr><ul>""" + "".join(f'<li>{CHECK}<span>{E(x)}</span></li>' for x in items) + "</ul></div>" for n, price, yr, size, items in CONTACT_TIERS)
    return f"""<section class="w-plans">
  <div class="grid">{cards}</div>
  <div class="w-ent"><div><h2>Enterprise</h2><p>Over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact.</p></div><span class="sp"></span>
    <a class="w-btn secondary" href="/contact-sales" data-sales>Talk to sales</a></div>
  <p class="note">Prices in US dollars, before tax. Pay as you go credits start at $5 for 8,300 emails and never expire. <a href="/docs/limits">Limits</a></p>
</section>
<section class="w-sec w-every" id="included">
  <div class="hd"><h2 class="w-h2">Every plan includes</h2><p class="sub">The free sandbox too, for building and testing. Plans differ in who you can email, how much you send, how many domains and people you have, and support, not in what you can build.</p></div>
  <div class="grid">{every}</div>
</section>
<section class="w-sec w-tiers" id="broadcasts">
  <div class="hd"><h2 class="w-h2">Broadcasts and contacts</h2><p class="sub">Newsletters and announcements are priced by how many contacts you keep, on top of any plan. Each email a broadcast sends counts toward your plan’s monthly emails. Sending from your code needs no contacts at all.</p></div>
  <div class="grid">{tiers}</div>
  <p class="note">The Basic plan includes 2,500 contacts. Example: 2,000 contacts is $20 a month on other plans, and so is anything up to 5,000. 12,000 contacts is $40 + 2 × $3.50 = $47 a month.</p>
</section>"""


def compare():
    head = "".join(f"<th scope=col>{n}</th>" for _, n, *_ in PLANS)
    body = ""
    for group, rows in COMPARE:
        body += f'<tr class="g"><th scope=rowgroup colspan={len(PLANS) + 1}>{group}</th></tr>'
        for label, vals in rows:
            body += f"<tr><th scope=row>{E(label)}</th>" + "".join(f"<td>{v}</td>" for v in vals) + "</tr>"
    return f"""<section class="w-sec w-compare w-d" id="compare">
  <h2 class="w-h2">Compare plans</h2>
  <table><thead><tr><td></td>{head}</tr></thead><tbody>{body}</tbody></table>
</section>"""


def faq():
    items = "".join(f'<details{" open" if i == 0 else ""}><summary>{E(q)}<span class="pm" aria-hidden="true"></span></summary><p>{E(a)}</p></details>' for i, (q, a) in enumerate(FAQ))
    return f"""<section class="w-sec w-faq" id="faq">
  <div class="l"><h2 class="w-h2">Questions</h2><p class="w-d">Can’t find an answer? Ask us in the dashboard or email <a href="mailto:support@delivrie.io">support</a>.</p></div>
  <div class="q">{items}</div>
</section>"""


def body():
    return hero() + plans() + compare() + faq()


def jsonld(SITE):
    offers = [{"@type": "Offer", "name": n, "price": str(mo), "priceCurrency": "USD", "url": f"{SITE}/pricing"} for _, n, mo, *_ in PLANS]
    return [{"@type": "Product", "name": "Delivrie", "description": "Email API and skills for your agents", "brand": {"@type": "Brand", "name": "Delivrie"},
             "offers": {"@type": "AggregateOffer", "priceCurrency": "USD", "lowPrice": "0", "highPrice": "80", "offerCount": len(offers), "offers": offers}},
            {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in FAQ]}]
