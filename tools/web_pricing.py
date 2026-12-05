"""Pricing (Figma 1.2 · Pricing 759:372, mobile 839:7394).

Amounts and limits are the live ones (supabase/functions/billing/index.ts PLAN_LIMITS and pricing.ts), not the
placeholder figures in the design: Scale is $80, Starter has 12 domains and a 1,500 a day limit, Pro has 250 domains.
"""
from web import E, icon

# id, name, monthly, yearly (per year), emails, button label, href, features
PLANS = [
    ("free", "Free", 0, 0, "4,000", "Start free", "/signup", ["133 a day", "1 domain", "1 member", "Claude Code plugin + MCP"]),
    ("starter", "Starter", 10, 100, "20,000", "Get started", "/signup?plan=starter", ["1,500 a day", "12 domains", "5 members", "Brand kit"]),
    ("pro", "Pro", 20, 200, "60,000", "Choose Pro", "/signup?plan=pro", ["Everything in Starter", "No daily limit", "250 domains", "$0.45 per extra 1,000"]),
    ("scale", "Scale", 80, 800, "100,000", "Get started", "/signup?plan=scale", ["Everything in Pro", "1,000 domains", "Unlimited members", "Dedicated IP on request"]),
]

CHECK = icon("check")
DASH = '<span class="no">—</span>'

COMPARE = [
    ("Sending", [
        ("Emails a month", ["4,000", "20,000", "60,000", "100,000"]),
        ("Daily limit", ["133", "1,500", "None", "None"]),
        ("Extra emails, per 1,000", [DASH, "$0.45", "$0.45", "$0.40"]),
        ("Domains", ["1", "12", "250", "1,000"]),
        ("Dedicated IP", [DASH, DASH, DASH, "On request"]),
    ]),
    ("Agents", [
        ("Claude Code plugin and skills", [CHECK] * 4),
        ("MCP server", [CHECK] * 4),
        ("Guardrails and approvals", [CHECK] * 4),
        ("Inbox with agent-drafted replies", [CHECK] * 4),
    ]),
    ("Team", [
        ("Members", ["1", "5", "5", "Unlimited"]),
        ("Audit log", ["30 days", "30 days", "30 days", "30 days"]),
        ("SSO", [DASH, DASH, DASH, DASH]),
    ]),
]

FAQ = [
    ("How much do broadcasts cost?", "Broadcasts are priced by contacts, on top of any plan: free up to 1,000 contacts, $20 a month up to 5,000, and $40 a month up to 10,000, then $3.50 per extra 1,000. So 2,000 contacts is $20 a month. Each email a broadcast sends counts toward your plan’s monthly emails. Sending from your code needs no contacts at all."),
    ("What happens if I go over my plan?", "Emails keep sending. Extra emails cost $0.45 per 1,000 on Starter and Pro and $0.40 on Scale, billed at the end of the month; on Free we pause at the limit and tell you."),
    ("Do agent emails count differently?", "No. An email sent by an agent through the plugin or the MCP server counts the same as one sent from your code: each recipient is one email. A spending cap in Billing stops a runaway loop."),
    ("Can I change plans any time?", "Yes. Upgrades start straight away and the difference is charged for the rest of the period. If you downgrade, you keep your plan until the end of the period you paid for."),
    ("Is there a free trial of Pro?", "There’s no trial, but the Free plan has the same API, Claude Code plugin and MCP server with 4,000 emails a month, so you can build everything before you pay."),
]


def money(v):
    return f"${v:,.2f}".replace(".00", "") if v % 1 else f"${int(v):,}"


def hero():
    return f"""<section class="w-phero">
  <div class="w-glow" style="--wash:520px;--sweep:370px;--hz:402px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in">
    <h1>Pricing that scales<br class="w-d"> with your agents</h1>
    <p>Start free with 4,000 emails a month. Every plan includes the API, the Claude Code plugin, the MCP server and guardrails.</p>
    <div class="w-seg" role="radiogroup" aria-label="Billing period" data-billing>
      <button type="button" role="radio" aria-checked="true" data-period="m">Monthly</button>
      <button type="button" role="radio" aria-checked="false" data-period="y">Yearly · 2 months free</button>
    </div>
  </div>
</section>"""


def plans():
    cards = ""
    for pid, name, mo, yr, emails, cta, href, feats in PLANS:
        pop = pid == "pro"
        per_y = money(round(yr / 12, 2)) if yr else "$0"
        f = "".join(f'<li>{CHECK}<span>{E(x)}</span></li>' for x in feats)
        cards += f"""<div class="w-plan{" pop" if pop else ""}">
  <div class="h"><h2>{name}</h2>{'<span class="w-badge">Popular</span>' if pop else ""}</div>
  <div class="p"><b data-m="{money(mo)}" data-y="{per_y}">{money(mo)}</b><span>/ month</span></div>
  <p class="v" data-m="{emails} emails / month" data-y="{(emails + ' a month · ' + money(yr) + ' a year') if yr else emails + ' emails / month'}">{emails} emails / month</p>
  <a class="w-btn {"primary" if pop else "secondary"}" href="{href}" data-href-m="{href}" data-href-y="{href + ("&interval=yearly" if "?" in href else "")}"><span class="w-d">{cta}</span><span class="w-m">{"Start free" if pid == "free" else "Choose " + name}</span></a>
  <hr><ul>{f}</ul>
</div>"""
    return f"""<section class="w-plans">
  <div class="grid">{cards}</div>
  <div class="w-ent"><div><h2>Enterprise</h2><p>Over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact.</p></div><span class="sp"></span>
    <a class="w-btn secondary" href="/contact-sales" data-sales>Talk to sales</a></div>
  <p class="note">Prices in US dollars, before tax. Pay as you go credits start at $5 for 8,300 emails and never expire. <a href="/docs/limits">Limits</a></p>
</section>"""


def compare():
    head = "".join(f"<th scope=col>{n}</th>" for _, n, *_ in PLANS)
    body = ""
    for group, rows in COMPARE:
        body += f'<tr class="g"><th scope=rowgroup colspan=5>{group}</th></tr>'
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
