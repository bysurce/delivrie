"""Delivrie's published pricing, in one place.

build_web.py writes it out three ways: /pricing.json (machine-readable), /pricing.md (Markdown for LLMs) and
supabase/functions/delivrie/pricing-data.ts (for the get_pricing and recommend_plan MCP tools). The figures match
the live limits in supabase/functions/delivrie/util.ts LIMITS and supabase/functions/billing/index.ts PLANS.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHECKED = "2026-12-05"

# None = no limit / unlimited.
PLANS = [
    {"id": "basic", "name": "Basic", "monthly_usd": 4, "yearly_usd": 40, "emails_per_month": 8000, "daily_limit": None,
     "overage_usd_per_1000": 0.45, "custom_domains": 1, "team_members": 1, "webhook_endpoints": 1, "pods": 3, "agent_address_emails_per_day": 500, "inboxes": 10, "contacts_included": 2500,
     "retention_days": 30, "brand_kit": False, "dedicated_ip": False, "ai_writing_requests": 100, "support": "email",
     "free_test_mode": True},
    {"id": "starter", "name": "Starter", "monthly_usd": 10, "yearly_usd": 100, "emails_per_month": 20000, "daily_limit": None,
     "overage_usd_per_1000": 0.45, "custom_domains": 12, "team_members": 5, "webhook_endpoints": 10, "pods": 25, "agent_address_emails_per_day": 1000, "inboxes": 50, "contacts_included": 5000,
     "retention_days": 30, "brand_kit": True, "dedicated_ip": False, "ai_writing_requests": 300, "support": "email", "free_test_mode": False},
    {"id": "pro", "name": "Pro", "monthly_usd": 20, "yearly_usd": 200, "emails_per_month": 60000, "daily_limit": None,
     "overage_usd_per_1000": 0.45, "custom_domains": 250, "team_members": 5, "webhook_endpoints": 10, "pods": 250, "agent_address_emails_per_day": 2500, "inboxes": 500, "contacts_included": 10000,
     "retention_days": 30, "brand_kit": True, "dedicated_ip": False, "ai_writing_requests": 1000, "support": "email", "free_test_mode": False},
    {"id": "scale", "name": "Scale", "monthly_usd": 80, "yearly_usd": 800, "emails_per_month": 100000, "daily_limit": None,
     "overage_usd_per_1000": 0.40, "custom_domains": 1000, "team_members": None, "webhook_endpoints": None, "pods": 2500, "agent_address_emails_per_day": 10000, "inboxes": 5000, "contacts_included": 25000,
     "retention_days": 30, "brand_kit": True, "dedicated_ip": "on request", "ai_writing_requests": 3000, "support": "priority", "free_test_mode": False},
]

ENTERPRISE = {"id": "enterprise", "name": "Enterprise", "price": "custom", "for": "Over 1M emails a month, SSO, dedicated IPs, custom terms and a named contact.",
              "contact": "https://delivrie.io/contact-sales"}

TEST_MODE = {"price_usd": 0, "card_needed": False, "emails_per_month": 4000, "inboxes": 3, "pods": 1, "agent_address_emails_per_day": 100, "daily_limit": 133,
             "who_you_can_email": "Your own team and the test addresses (delivered@, bounced@ and complained@test.delivrie.io)",
             "sender": "A shared Delivrie sender; no custom domain"}

# Add-ons stack on top of the contacts a plan includes.
CONTACT_ADDONS = [
    {"id": "growth", "name": "Growth", "monthly_usd": 20, "yearly_usd": 200, "contacts": 5000, "extra_per_1000_usd": None},
    {"id": "pro_marketing", "name": "Pro marketing", "monthly_usd": 40, "yearly_usd": 400, "contacts": 10000, "extra_per_1000_usd": 3.50},
]

CREDITS = [{"usd": 5, "emails": 8300}, {"usd": 25, "emails": 41600}, {"usd": 100, "emails": 172400}, {"usd": 500, "emails": 925900}]

EVERY_PLAN = ["REST API, SMTP relay and SDKs", "Batch and scheduled sends", "Spending cap", "Claude Code plugin and skills", "MCP server",
              "Per-key limits, expiry and recipient rules", "Approvals for big sends", "AI activity with Undo", "Inbox with agent-drafted replies", "Instant agent addresses on agents.delivrie.io", "Inbox- and pod-scoped API keys", "Allow and block lists per inbox", "IMAP and SMTP access to inboxes", "Live events over WebSocket",
              "Templates and visual editor", "AI writing in your brand voice", "HTML import with checks", "Header blocks and designed templates", "Automations", "Unlimited broadcasts",
              "Audit log (30 days)", "Two-factor sign-in"]


def data():
    return {"object": "pricing", "currency": "USD", "prices_exclude_tax": True, "updated": CHECKED, "url": "https://delivrie.io/pricing",
            "test_mode": TEST_MODE, "plans": PLANS, "enterprise": ENTERPRISE, "every_plan_includes": EVERY_PLAN,
            "broadcast_contacts": {"note": "Every plan includes contacts for broadcasts. Add-ons add contacts on top of what your plan includes. From 2027-01-01, each email a broadcast sends counts toward the plan's monthly emails. Past the plan's contacts (plus add-ons), new contacts can't be added until you add contacts or upgrade.",
                                   "tiers": CONTACT_ADDONS},
            "credits": {"note": "Prepaid, never expire. Top up without changing plans.", "packs": CREDITS},
            "agent_sends": "Emails sent by agents count like any other email. Big sends wait for a person to approve."}


def n(v):
    return "Unlimited" if v is None else f"{v:,}"


def money(v):
    return f"${v:,.2f}" if v % 1 else f"${int(v):,}"


def markdown():
    rows = [("Price", [f"{money(p['monthly_usd'])} a month ({money(p['yearly_usd'])} a year)" for p in PLANS]),
            ("Emails a month", [n(p["emails_per_month"]) for p in PLANS]),
            ("Daily limit", ["None" if p["daily_limit"] is None else n(p["daily_limit"]) for p in PLANS]),
            ("Extra emails, per 1,000", [money(p["overage_usd_per_1000"]) for p in PLANS]),
            ("Custom domains", [n(p["custom_domains"]) for p in PLANS]),
            ("Team members", [n(p["team_members"]) for p in PLANS]),
            ("Webhook endpoints", [n(p["webhook_endpoints"]) for p in PLANS]),
            ("Contacts included", [n(p["contacts_included"]) for p in PLANS]),
            ("Inboxes", [n(p["inboxes"]) for p in PLANS]),
            ("Pods (groups of inboxes)", [n(p["pods"]) for p in PLANS]),
            ("Emails a day per agents.delivrie.io address", [n(p["agent_address_emails_per_day"]) for p in PLANS]),
            ("AI writing requests a month", [n(p["ai_writing_requests"]) for p in PLANS]),
            ("Brand kit", ["Yes" if p["brand_kit"] else "No" for p in PLANS]),
            ("Dedicated IP", ["On request" if p["dedicated_ip"] else "No" for p in PLANS]),
            ("Support", [p["support"].capitalize() for p in PLANS])]
    t = ["| | " + " | ".join(p["name"] for p in PLANS) + " |", "| --- |" + " --- |" * len(PLANS)]
    t += [f"| {k} | " + " | ".join(v) + " |" for k, v in rows]
    tiers = "\n".join(f"- **{a['name']}**: {money(a['monthly_usd'])} a month ({money(a['yearly_usd'])} a year)"
                      + f", adds {n(a['contacts'])} contacts" + (f", then {money(a['extra_per_1000_usd'])} per extra 1,000, with no cap" if a["extra_per_1000_usd"] else "") for a in CONTACT_ADDONS)
    return f"""# Delivrie pricing

Prices in US dollars, before tax. Updated {CHECKED}. Machine-readable: https://delivrie.io/pricing.json

## Plans

{chr(10).join(t)}

**Enterprise:** {ENTERPRISE['for']} Talk to sales: {ENTERPRISE['contact']}

Yearly billing gives 2 months free.

## Your first month is free

New workspaces get their first month free, with no card: up to 4,000 emails to anyone from your own domain, 500 a day. After that, test free with up to {n(TEST_MODE['emails_per_month'])} test emails a month ({TEST_MODE['daily_limit']} a day) to your own team and the test addresses, and choose a plan when you send to real users.

## Pay as you go

- Extra emails: emails keep sending past your plan, billed per 1,000 at the end of the month ($0.45, or $0.40 on Scale). Set a spending cap any time.
- Credits: top up without changing plans, from $5 for 8,300 emails. Credits never expire.
- Agent sends: emails your agents send count like any other email. Big sends wait for a person to approve.

## Broadcasts and contacts

Every plan includes contacts for newsletters and announcements: Basic 2,500, Starter 5,000, Pro 10,000 and Scale 25,000. Need more? Add-ons add contacts on top of your plan. From 1 January 2027, each email a broadcast sends counts toward your monthly emails. When a team reaches its contact limit, new contacts and imports are refused until it adds contacts or upgrades; existing contacts and broadcasts keep working. Sending from your code needs no contacts.

{tiers}

Example: Pro with 30,000 contacts is $20 + Pro marketing $40 (20,000 contacts in all) + 10 × $3.50 = $95 a month.

## Every plan includes

{chr(10).join('- ' + x for x in EVERY_PLAN)}

## For agents

Every plan can give each agent its own address in one call (`create_inbox` with no address gives name@agents.delivrie.io, no DNS), plus a key that only reaches that inbox or a pod of inboxes, allow and block lists, IMAP and SMTP access, and live events over a WebSocket. Inboxes: Basic 10, Starter 50, Pro 500, Scale 5,000 (free sandbox 3). Each agents.delivrie.io address sends up to 500 (Basic), 1,000 (Starter), 2,500 (Pro) or 10,000 (Scale) emails a day; your own domains have no daily limit.

The Delivrie MCP server has `get_pricing` (this data) and `recommend_plan` (compares plans against your last 30 days of sending). Upgrades always wait for a person to confirm.
"""


def ts():
    return ("// Generated by tools/pricing_data.py (via build_web.py). Edit it there, not here.\n"
            "// deno-lint-ignore-file\nexport const PRICING: any = " + json.dumps(data(), indent=1, ensure_ascii=False) + ";\n")


def write():
    for path, content in (("pricing.json", json.dumps(data(), indent=2, ensure_ascii=False) + "\n"), ("pricing.md", markdown()),
                          ("supabase/functions/delivrie/pricing-data.ts", ts())):
        with open(os.path.join(ROOT, path), "w") as f:
            f.write(content)
