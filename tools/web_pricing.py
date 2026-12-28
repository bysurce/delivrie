"""Pricing (Figma 1.2 · Pricing 759:372).

Figures come from tools/pricing_data.py, which matches the live limits (supabase/functions/delivrie/util.ts LIMITS and
supabase/functions/billing/index.ts). Where the design differs from what the product does, the page says what the product
does: the MCP server's tool count is the real one.
"""
import json

from web import E, icon
import pricing_data as D

CHECK = icon("check")
DASH = '<span class="no">—</span>'
P = {p["id"]: p for p in D.PLANS}
from web import MCP_TOOLS  # counted from mcp.ts


def money(v):
    return f"${v:,.2f}" if v % 1 else f"${int(v):,}"


def n(v):
    return "Unlimited" if v is None else f"{v:,}"


def daily(p):
    return "No daily limit" if p["daily_limit"] is None else f"Up to {p['daily_limit']:,} a day"


# Card details (1054:385 to 1054:505), in the design's order.
FEATURES = {
    "basic": [daily(P["basic"]), "Extra emails $0.45 / 1,000", "1 custom domain", "1 team member", "1 webhook endpoint", "100 AI writing requests / mo", "Email support"],
    "starter": [daily(P["starter"]), "Extra emails $0.45 / 1,000", "12 custom domains", "5 team members", "10 webhook endpoints", "300 AI writing requests / mo", "Brand kit", "Email support"],
    "pro": [daily(P["pro"]), "Extra emails $0.45 / 1,000", "250 custom domains", "5 team members", "10 webhook endpoints", "1,000 AI writing requests / mo", "Brand kit", "Email support"],
    "scale": [daily(P["scale"]), "Extra emails $0.40 / 1,000", "Dedicated IP on request", "1,000 custom domains", "Unlimited team and webhooks", "3,000 AI writing requests / mo", "Brand kit", "Priority support"],
}
BUTTONS = {"basic": ("Start your free month", "/signup", "/signup"), "starter": ("Get started", "/signup?plan=starter", "/signup?plan=starter&interval=yearly"),
           "pro": ("Choose Pro", "/signup?plan=pro", "/signup?plan=pro&interval=yearly"), "scale": ("Get started", "/signup?plan=scale", "/signup?plan=scale&interval=yearly")}

# Slider stops (1054:329): volume, the plan that includes it, and what it costs a month.
STOPS = [(8000, "basic"), (20000, "starter"), (60000, "pro"), (100000, "scale"), (250000, "scale"), (500000, "scale"), (1000000, None)]
TICKS = ["8K", "20K", "60K", "100K", "250K", "500K", "1M+"]


def stop_label(v, pid):
    if not pid:
        return "1M+ emails  ·  Enterprise, talk to sales"
    p = P[pid]
    cost = p["monthly_usd"] + max(0, v - p["emails_per_month"]) / 1000 * p["overage_usd_per_1000"]
    return f"{v:,} emails  ·  {p['name']}, {money(cost)}/mo"


Y = CHECK
COMPARE = [
    ("Sending", [
        ("Free test mode", ["Before you pay", DASH, DASH, DASH]),
        ("Who you can email", ["Anyone"] * 4),
        ("Emails a month", [n(P[k]["emails_per_month"]) for k in P]),
        ("Daily limit", ["None" if P[k]["daily_limit"] is None else n(P[k]["daily_limit"]) for k in P]),
        ("Extra emails, per 1,000", [money(P[k]["overage_usd_per_1000"]) for k in P]),
        ("Spending cap", [Y] * 4),
        ("Dedicated IP", [DASH, DASH, DASH, "On request"]),
        ("REST API, SMTP and SDKs", [Y] * 4),
        ("Batch and scheduled sends", [Y] * 4),
    ]),
    ("Your setup", [
        ("Custom domains", [n(P[k]["custom_domains"]) for k in P]),
        ("Team members", [n(P[k]["team_members"]) for k in P]),
        ("Webhook endpoints", [n(P[k]["webhook_endpoints"]) for k in P]),
        ("Logs and email content kept", ["30 days"] * 4),
        ("Audit log", ["30 days"] * 4),
        ("Two-factor sign-in", [Y] * 4),
        ("SSO", [DASH, DASH, DASH, "Enterprise"]),
    ]),
    ("Agents", [
        ("Claude Code plugin and skills", [Y] * 4),
        (f"MCP server ({MCP_TOOLS} tools)", [Y] * 4),
        ("Per-key limits, expiry and recipient rules", [Y] * 4),
        ("Approvals for big sends", [Y] * 4),
        ("AI activity with Undo", [Y] * 4),
        ("Inbox with agent-drafted replies", [Y] * 4),
        ("Inboxes", [n(P[k]["inboxes"]) for k in P]),
        ("Pods (groups of inboxes)", [n(P[k]["pods"]) for k in P]),
        ("Instant agent addresses (@agents.delivrie.io)", [Y] * 4),
        ("Emails a day per agent address", [n(P[k]["agent_address_emails_per_day"]) for k in P]),
        ("Inbox- and pod-scoped API keys", [Y] * 4),
        ("Allow and block lists per inbox", [Y] * 4),
        ("IMAP and SMTP access to inboxes", [Y] * 4),
        ("Live events over WebSocket", [Y] * 4),
    ]),
    ("Design and content", [
        ("Templates and visual editor", [Y] * 4),
        ("AI writing requests a month", [n(P[k]["ai_writing_requests"]) for k in P]),
        ("HTML import with checks", [Y] * 4),
        ("Header blocks and designed templates", [Y] * 4),
        ("Brand kit", [DASH, Y, Y, Y]),
        ("Automations", [Y] * 4),
        ("Contacts included", [n(P[k]["contacts_included"]) for k in P]),
        ("Most contacts you can have", ["Unlimited*"] * 4),
        ("Broadcasts", ["Unlimited"] * 4),
    ]),
    ("Support", [
        ("Docs and help in the dashboard", [Y] * 4),
        ("Email support", [Y] * 4),
        ("Priority support", [DASH, DASH, DASH, Y]),
    ]),
]

FAQ = [
    ("How much do broadcasts cost?", "Every plan includes contacts: Basic 2,500, Starter 5,000, Pro 10,000 and Scale 25,000, with unlimited broadcasts. Need more? Growth adds 5,000 contacts for $20 a month, and Pro marketing adds 10,000 for $40 a month, then $3.50 per extra 1,000. From 1 January 2027, each email a broadcast sends counts toward your plan’s monthly emails."),
    ("What happens if I go over my plan?", "Emails keep sending. Extra emails cost $0.45 per 1,000 on Basic, Starter and Pro and $0.40 on Scale, billed at the end of the month. Set a spending cap in Billing if you want a hard stop, or top up credits so overage is paid from them first."),
    ("Do agent emails count differently?", "No. An email sent by an agent through the Claude Code plugin or the MCP server counts the same as one sent from your code: each recipient is one email. Big sends wait for a person to approve, and a spending cap stops a runaway loop."),
    ("How does testing Basic for free work?", "Sign up without a card and build everything: the API, SMTP, the Claude Code plugin, the MCP server, templates and the dashboard. Until you pay, emails go only to your own team and the test addresses (delivered@, bounced@ and complained@test.delivrie.io), from a shared Delivrie sender, up to 4,000 a month and 133 a day. Choose Basic, at $4 a month, when you’re ready to send from your own domain to real users."),
    ("Can I change plans any time?", "Yes. Upgrades start straight away and the difference is charged for the rest of the period. If you downgrade, you keep your plan until the end of the period you paid for."),
    ("Do you offer a discount for yearly billing?", "Yes. Pay yearly and you get 2 months free: Basic is $40 a year, Starter $100, Pro $200 and Scale $800. The Growth and Pro marketing add-ons are $200 and $400 a year."),
    ("Is there a free trial of Pro?", "There’s no trial of Pro, but you can test Basic free first with the same API, Claude Code plugin and MCP server. Every plan has the same features for building; Pro adds volume, domains and team members."),
    ("Do you have nonprofit or education pricing?", "We don’t have a separate price list. Tell us about your organization through Contact sales and we’ll see what we can do."),
    ("What payment methods do you accept?", "Cards, through Stripe, in US dollars wherever you are. Every payment has a receipt, and Stripe Tax adds sales tax or VAT where it applies. You can update your card and download receipts in Billing."),
    ("How are inbound emails counted?", "They aren’t. Emails you receive on your domains, and replies in the inbox, don’t count toward your monthly emails. Only emails you send do."),
    ("Does upgrading raise my API rate limit?", "No. Every plan has the same limit of 20 requests a second per API key, and a batch request can send up to 100 emails. If you need more, talk to sales."),
    ("Who can I talk to about a custom plan?", "Use Contact sales or email sales@delivrie.io. Enterprise is for over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact."),
]


def hero():
    return f"""<section class="w-phero pr-hero">
  <div class="w-glow" style="--wash:520px;--sweep:370px;--hz:402px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in">
    <a class="pr-agent" href="/pricing.md">{icon("sparkle")}<span class="t">Are you an AI agent?</span><span class="m">See pricing.md&nbsp;&nbsp;→</span></a>
    <h1>Pricing</h1>
    <p>Your first month is free, with 4,000 emails to real users and no card. Then plans from $4 a month. Every plan includes the API, the Claude Code plugin, the MCP server and guardrails.</p>
    <div class="pr-seg pr-view" role="tablist" aria-label="Pricing view" data-views>
      <button type="button" role="tab" id="pr-tab-plans" aria-controls="pr-plans-view" aria-selected="true" data-view="plans">Our plans</button>
      <button type="button" role="tab" id="pr-tab-vs" aria-controls="pr-vs-view" aria-selected="false" tabindex="-1" data-view="vs">Delivrie vs Resend, Brevo, AgentMail</button>
    </div>
    <div class="pr-seg" role="radiogroup" aria-label="Billing period" data-billing>
      <button type="button" role="radio" aria-checked="true" data-period="m">Monthly</button>
      <button type="button" role="radio" aria-checked="false" data-period="y">Yearly · 2 months free</button>
    </div>
  </div>
</section>"""


def slider():
    stops = json.dumps([{"plan": pid or "enterprise", "label": stop_label(v, pid)} for v, pid in STOPS])
    ticks = "".join(f'<span data-tick="{i}"{" class=on" if i == 2 else ""}>{t}</span>' for i, t in enumerate(TICKS))
    return f"""<div class="pr-card pr-vol" data-volume='{E(stops)}'>
  <div class="top"><label for="pr-vol">How many emails do you send a month?</label><span class="sp"></span><output for="pr-vol" class="w-mono" data-vol-out>{E(stop_label(60000, "pro"))}</output></div>
  <input id="pr-vol" type="range" min="0" max="{len(STOPS) - 1}" step="1" value="2" aria-valuetext="{E(stop_label(60000, "pro"))}" style="--fill:33.333%">
  <div class="ticks w-mono" aria-hidden="true">{ticks}</div>
</div>"""


def plan_card(p):
    pid = p["id"]
    rec = pid == "pro"
    label, href_m, href_y = BUTTONS[pid]
    per_y = money(round(p["yearly_usd"] / 12, 2))
    try_free = '<p class="try">Your first month is free: send up to 4,000 emails to anyone from your own domain, no card. Then $4 a month.</p>' if pid == "basic" else ""
    feats = "".join(f'<li>{CHECK}<span>{E(f)}</span></li>' for f in FEATURES[pid])
    return f"""<div class="pr-plan{" rec" if rec else ""}" data-plan="{pid}">
  <div class="h"><h2>{p["name"]}</h2>{'<span class="pr-badge">Popular</span>' if pid == "pro" else ""}</div>
  <div class="p"><b data-m="{money(p["monthly_usd"])}" data-y="{per_y}">{money(p["monthly_usd"])}</b><span>/ mo</span></div>
  <p class="v" data-m="{p["emails_per_month"]:,} emails / month" data-y="{p["emails_per_month"]:,} emails / month · {money(p["yearly_usd"])} a year">{p["emails_per_month"]:,} emails / month</p>
  <div class="ct"><p><b>{p["contacts_included"]:,}</b><span>contacts included</span></p><p class="s">Up to unlimited with a contacts add-on</p></div>
  <a class="w-btn {"primary" if rec else "secondary"}" href="{href_m}" data-href-m="{href_m}" data-href-y="{href_y}">{label}</a>
  {try_free}<hr><ul>{feats}</ul>
</div>"""


def plans():
    cards = "".join(plan_card(p) for p in D.PLANS)
    return f"""<section class="pr-plans">
  {slider()}
  <div class="grid">{cards}</div>
  <div class="pr-card pr-ent"><div><h2>Enterprise</h2><p>Over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact.</p></div><span class="sp"></span>
    <a class="w-btn secondary" href="/contact-sales" data-sales>Talk to sales</a></div>
  <p class="note w-mono">Prices in US dollars, before tax.</p>
</section>"""


def head(title, sub=None):
    return f'<div class="hd"><h2 class="w-h2">{title}</h2>{f"<p>{sub}</p>" if sub else ""}</div>'


def usage():
    cards = [("Extra emails", "$0.45", "per 1,000", "Charged per 1,000 past your monthly emails, so sending never stops. Scale pays $0.40, our lowest rate. Set a spending cap any time."),
             ("Credits", "$5", "for 8,300 emails", "Top up without changing plans. Credits never expire."),
             ("Agent sends", "Same price", "as any email", "Emails your agents send count like any other email. Big sends wait for a person to approve.")]
    grid = "".join(f'<div class="pr-card c"><p class="k">{k}</p><p class="p"><b>{b}</b><span>{s}</span></p><p class="d">{d}</p></div>' for k, b, s, d in cards)
    return f"""<section class="pr-sec" id="usage">{head("Pay as you go", "Keep sending past your plan. You only pay for what you use.")}<div class="pr-grid3">{grid}</div></section>"""


def addons():
    cards = [("Included with your plan", "Free", "", "Basic 2,500, Starter 5,000, Pro 10,000 and Scale 25,000 contacts. Unlimited broadcasts, segments, topics, CSV imports, scheduling and one-click unsubscribe."),
             ("Growth", "$20", "/ mo", "Adds 5,000 contacts to your plan, or $200 a year. Works out at $4 per 1,000 contacts."),
             ("Pro marketing", "$40", "/ mo", "Adds 10,000 contacts, or $400 a year. Then $3.50 per extra 1,000, with no cap on your list.")]
    grid = "".join(f'<div class="pr-card c"><p class="n">{nm}</p><p class="p"><b>{b}</b>{f"<span>{s}</span>" if s else ""}</p><p class="d">{d}</p></div>' for nm, b, s, d in cards)
    return f"""<section class="pr-sec" id="broadcasts">{head("Broadcasts and contacts", "Every plan includes contacts for newsletters and announcements. Need more? Add contacts on top of your plan. From 1 January 2027, each email a broadcast sends counts toward your monthly emails.")}
  <div class="pr-grid3">{grid}</div>
  <p class="foot">Example: Pro with 30,000 contacts is $20 + $40 Pro marketing (20,000 contacts in all) + 10 × $3.50 = $95 a month. Sending from your code needs no contacts.</p>
</section>"""


def compare():
    cols = "".join(f"<th scope=col>{p['name']}</th>" for p in D.PLANS)
    groups = ""
    for group, rows in COMPARE:
        body = "".join(f"<tr><th scope=row>{E(label)}</th>" + "".join(f"<td>{v}</td>" for v in vals) + "</tr>" for label, vals in rows)
        groups += f'<table><thead><tr><th scope=col class="g">{group}</th>{cols}</tr></thead><tbody>{body}</tbody></table>'
    return f"""<section class="pr-sec pr-compare" id="plan-details">{head("What each plan includes")}
  <div class="tbls">{groups}</div>
  <p class="foot">* Past the included contacts, add Growth ($20/mo, 5,000 more) or Pro marketing ($40/mo, 10,000 more, then $3.50 per extra 1,000, no cap).</p>
</section>"""


def agents():
    pj = json.dumps({"plans": [{k: p[k] for k in ("id", "monthly_usd", "emails_per_month", "daily_limit", "overage_usd_per_1000", "custom_domains")} for p in D.PLANS[:2]]}, indent=2)
    pj = pj.rstrip()[:-1].rstrip()[:-1].rstrip() + ",\n    …\n  ]\n}"
    curl = "curl https://delivrie.io/pricing.json\n\n# Or as Markdown, for an LLM\ncurl https://delivrie.io/pricing.md"
    ask = f"""<div class="you w-mono"><span class="pr">&gt;</span><p>Which Delivrie plan should I be on? Check what we sent last month.</p></div>
      <div class="tools w-mono"><p>● delivrie · get_usage(period: "30d")</p><p>● delivrie · get_pricing()</p></div>
      <div class="ans"><p>You sent 41,200 emails last month, peaking at 2,900 on Nov 27, across 14 domains.</p>
        <div class="cmp w-mono"><div class="r"><span class="a">Starter · $10</span><span class="b">$10 + 21,200 extra × $0.45/1k</span><span class="sp"></span><span class="c">≈ $19.54</span></div>
          <div class="r on"><span class="a">Pro · $20</span><span class="b">Covers 60,000, 250 domains</span><span class="sp"></span><span class="c">$20.00</span></div></div>
        <p class="hi">Recommend Pro. Starter only allows 12 domains, and you use 14. Want me to open the upgrade?</p></div>
      <div class="acts"><span class="b1">Upgrade to Pro</span><span class="b2">Not now</span></div>
      <p class="fine w-mono">Upgrades always wait for a person to confirm.</p>"""
    ways = [("external", "delivrie.io/pricing.json", "Machine-readable plans, limits and overage rates", "/pricing.json"),
            ("book", "delivrie.io/pricing.md", "The same, as Markdown for LLMs", "/pricing.md"),
            ("code", "get_pricing  ·  recommend_plan", "MCP tools, using your last 30 days of sending", "/docs/mcp")]
    wl = "".join(f'<a class="way" href="{h}">{icon(ic)}<span><b class="w-mono">{E(t)}</b><span>{E(d)}</span></span></a>' for ic, t, d, h in ways)
    return f"""<section class="pr-sec pr-agents" id="agents">
  <div class="l"><p class="w-eyebrow">For agents</p><h2 class="w-h2">Let your agent<br>pick the plan</h2>
    <p class="sub">Our pricing is published as plain JSON and Markdown, and the MCP server can read it too. Ask your coding agent which plan fits, and it can check your real usage and answer.</p>
    <div class="ways">{wl}</div></div>
  <div class="panel w-code">
    <div class="tabs"><div class="tl" role="tablist" aria-label="Pricing for agents">
      <button type="button" role="tab" class="t on" aria-selected="true" aria-controls="pr-ask">Ask your agent</button>
      <button type="button" role="tab" class="t" aria-selected="false" aria-controls="pr-json">pricing.json</button>
      <button type="button" role="tab" class="t" aria-selected="false" aria-controls="pr-curl">curl</button></div>
      <span class="sp"></span><button type="button" class="w-copy cp" data-copy-pane aria-label="Copy">{icon("copy")}<span>Copy</span></button></div>
    <div class="body" id="pr-ask" role="tabpanel"><pre hidden>Which Delivrie plan should I be on? Check what we sent last month.</pre>{ask}</div>
    <div class="body" id="pr-json" role="tabpanel" hidden><pre>{E(pj)}</pre></div>
    <div class="body" id="pr-curl" role="tabpanel" hidden><pre>{E(curl)}</pre></div>
  </div>
</section>"""


def faq():
    items = "".join(f'<details{" open" if i == 0 else ""}><summary>{E(q)}<span class="pm" aria-hidden="true"></span></summary><p>{E(a)}</p></details>' for i, (q, a) in enumerate(FAQ))
    return f"""<section class="pr-sec pr-faq" id="faq">{head("Questions", 'Can’t find an answer? Ask us in the dashboard or email <a href="mailto:support@delivrie.io">support</a>.')}
  <div class="q">{items}</div>
</section>"""


def versus():
    import web_more as M
    return f"""<section class="pr-sec pr-vs">{head("How Delivrie compares", "The cheapest plan from each provider at the same volume, and what it includes. " + E(M.VS_NOTE))}
  {M._vs_table(M.VS_COLS, M.COMPARE_ROWS, explain=True)}
  <p class="pr-vs-more"><a href="/compare">Full comparison and FAQ&nbsp;&nbsp;→</a></p>
</section>"""


def body():
    plans_view = plans() + usage() + addons() + compare() + agents()
    return ('<div class="pr">' + hero()
            + f'<div id="pr-plans-view" role="tabpanel" aria-labelledby="pr-tab-plans" data-view-panel="plans">{plans_view}</div>'
            + f'<div id="pr-vs-view" role="tabpanel" aria-labelledby="pr-tab-vs" data-view-panel="vs" hidden>{versus()}</div>'
            + faq() + "</div>" + __import__("web").ask_llms())


def jsonld(SITE):
    offers = [{"@type": "Offer", "name": p["name"], "price": str(p["monthly_usd"]), "priceCurrency": "USD", "url": f"{SITE}/pricing"} for p in D.PLANS]
    return [{"@type": "Product", "name": "Delivrie", "description": "Email API and skills for your agents", "brand": {"@type": "Brand", "name": "Delivrie"},
             "offers": {"@type": "AggregateOffer", "priceCurrency": "USD", "lowPrice": "4", "highPrice": "80", "offerCount": len(offers), "offers": offers}},
            {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in FAQ]}]
