"""Writes the website pages from the Figma "Website" designs (file 4K6p5mpipMtPCopZmfHEO2, page 723:635).

Run after tools/build_site.py and before tools/build_seo.py: it replaces the home, pricing, customers, changelog and
legal pages that build_site.py writes in the older design, and adds /product/agents, /product/emails and /legal.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web import page, ld, SITE
import web as W
import web_landing as L
import web_pricing as PR
import web_product as PD
import web_pages as PG
import web_more as M
import web_product2 as P2

def landing():
    body = L.hero() + L.works() + L.stack() + L.skills() + L.guardrails() + L.teams() + W.ask_llms()
    # sameAs ties Delivrie's own profiles to delivrie.io, so search engines treat this site as the official one.
    org = {"@type": "Organization", "@id": f"{SITE}/#org", "name": "Delivrie", "alternateName": ["Delivrie Email", "Delivrie Email API", "delivrie.io"],
           "legalName": "Surce Inc", "url": SITE, "logo": f"{SITE}/assets/delivrie-icon.png",
           "description": "Delivrie is an email API, SMTP relay and MCP server for developers and AI agents: send transactional email, broadcasts and automations, and receive email, with one API.",
           "foundingDate": "2026", "parentOrganization": {"@type": "Organization", "name": "Surce Inc", "url": "https://surce.co"},
           "sameAs": ["https://www.linkedin.com/company/delivrie", "https://x.com/delivrie", "https://www.youtube.com/@Delivrie", "https://github.com/bysurce/delivrie",
                      "https://www.npmjs.com/package/delivrie", "https://pypi.org/project/delivrie/", "https://peerlist.io/chidera/project/delivrie", "https://surce.co"]}
    app = {"@type": "SoftwareApplication", "@id": f"{SITE}/#app", "name": "Delivrie", "url": SITE, "applicationCategory": "DeveloperApplication", "operatingSystem": "Web",
           "description": "Email API and skills for your agents: send, receive and automate email from your app or your coding agent.", "publisher": {"@id": f"{SITE}/#org"},
           "offers": {"@type": "Offer", "price": "4", "priceCurrency": "USD", "url": f"{SITE}/pricing"}}
    site = {"@type": "WebSite", "@id": f"{SITE}/#site", "url": SITE, "name": "Delivrie", "alternateName": ["Delivrie Email", "Delivrie Email API"], "publisher": {"@id": f"{SITE}/#org"}}
    page("/", "Delivrie | Email API and skills for your agents", "Send transactional email, broadcasts and automations from your app or your coding agent, with an MCP server, SMTP relay and guardrails, all with one API.",
         body, jsonld=[org, app, site], full_title=True, extra_script=ASK_AI)

# The docs' Ask AI panel, on the home and pricing pages too (app/js/site-ai.ts).
ASK_AI = '\n<script type="module" src="/app/js/site-ai.js?v=1"></script>'

def pricing():
    import pricing_data
    import skills_publish
    pricing_data.write()
    skills_publish.write()
    import check_skills
    problems = check_skills.check()
    if problems:
        raise SystemExit("Skill check failed:\n" + "\n".join(problems))
    page("/pricing", "Pricing: email API plans from $4 a month", "Your first month is free, with 4,000 emails to real users. Then plans from $4 a month for 8,000 emails. Starter $10, Pro $20, Scale $80. Every plan includes the API, the Claude Code plugin, the MCP server and guardrails.",
         PR.body(), jsonld=PR.jsonld(SITE), extra_script=ASK_AI)

def product():
    page("/product/agents", "Delivrie for Claude Code: give your coding agent an email address", "Install the Delivrie plugin once and Claude Code can send, read and fix email for your app, with skills, an MCP server and approvals for anything risky.",
         PD.agents_body(), full_title=False, out="pages/product/agents.html")
    page("/product/templates", "Email templates with versions and a brand kit", "Design email templates in a visual or HTML editor, publish versions and send them by alias from your code, the API or your coding agent.",
         P2.templates_body(), out="pages/product/templates.html")
    page("/product/broadcasts", "Broadcasts: newsletters and announcements", "Send newsletters and announcements to a segment, with personalisation, topics, one-click unsubscribe, test sends and scheduling. Free up to 1,000 contacts.",
         P2.broadcasts_body(), out="pages/product/broadcasts.html")
    page("/product/automations", "Automations: emails that start on an event", "Send a welcome series, a trial nudge or a receipt when your app sends an event, with waits, conditions and branches. On every plan.",
         P2.automations_body(), out="pages/product/automations.html")
    page("/product/inbox", "Inbox: a shared inbox with an agent that drafts replies", "An inbox per address, an agent that sorts mail and drafts replies for review, labels, notes, assignment and search, from the dashboard, API or MCP.",
         P2.inbox_body(), out="pages/product/inbox.html")
    page("/product/emails", "Transactional email API that just arrives", "Sign-in codes, receipts and alerts from one API call, an SMTP relay, or your coding agent, in Node.js, Python, Go, PHP or cURL. Tracked from send to inbox.",
         PD.emails_body(), out="pages/product/emails.html")

def customers():
    page("/customers", "Become our customer", "We're welcoming our first teams. Start free with Delivrie, the email API for apps and AI agents, and get your story featured here.",
         PG.customers_body(), cta=False, out="pages/customers.html")

def changelog():
    page("/changelog", "Changelog", "Everything new in Delivrie: the Claude Code plugin, MCP tools, guardrails, pricing, inbox, automations and API updates, newest first.",
         PG.changelog_body(), out="pages/changelog.html")

def legal():
    from site_content import LEGAL
    page("/legal", "Legal and trust", "Delivrie's privacy policy, terms of service, acceptable use policy, DPA, subprocessors and security, in one place.",
         PG.legal_hub_body(), out="pages/legal.html")
    for doc in LEGAL:
        page("/" + doc["slug"], doc["title"], doc["lede"], PG.legal_doc_body(doc), out=f"pages/{doc['slug']}.html")

def more():
    from site_content import POSTS
    from build_site import ALTS
    page("/about", "About", "Delivrie is an email API, SMTP relay and MCP server for developers and AI agents, built by Surce Inc for developers everywhere.",
         M.about_body(), jsonld=[M.ORG, M.crumbs(("Home", "/"), ("About", "/about"))])
    page("/careers", "Careers", "Join Delivrie and work on email infrastructure for developers and AI agents: APIs, deliverability and MCP.", M.careers_body())
    page("/brand", "Brand", "Delivrie logos, colours and typography for press and partners.", M.brand_body())
    page("/blog", "Blog: email APIs, AI agents and deliverability", "Guides from the Delivrie team on email APIs, email for AI agents, MCP, sending email from Node.js, Next.js and Python, SPF, DKIM, DMARC and deliverability.",
         M.blog_body(POSTS), current="/blog")
    for p in POSTS:
        page(f"/blog/{p['slug']}", p.get("seo_title", p["title"]), p["lede"], M.post_body(p, POSTS), jsonld=M.post_ld(p), current="/blog")
    page("/status", "System status", "Live status of Delivrie: email API, sending, delivery, SMTP relay, webhooks, scheduled sends and the dashboard, with 90 days of uptime.",
         M.status_body(), cta=False)
    page("/contact-sales", "Contact sales", "Talk to Delivrie about high-volume email pricing, dedicated IPs, custom contracts and security reviews.", M.contact_body(), cta=False)
    page("/support", "Support", "Get help with Delivrie: documentation, email support, system status and security contacts.", M.support_body(),
         jsonld=[M.crumbs(("Home", "/"), ("Support", "/support")), M.faq_ld(M.SUPPORT_FAQ)])
    for key, a in ALTS.items():
        path = "/" + a["slug"]
        page(path, a["title"], a["desc"], M.alt_body(key, a), full_title=True,
             jsonld=[M.faq_ld(a["faq"]), M.crumbs(("Home", "/"), ("Compare", "/compare"), (f"{a['name']} alternative", path))])
    page("/compare", "Resend vs Brevo vs Delivrie: email API pricing compared (2026)",
         "Resend vs Brevo vs Delivrie side by side in US dollars: price at 20,000 and 100,000 emails, free plans, overage, SMTP, branding and MCP. Find the cheapest Resend alternative.",
         M.compare_body(), full_title=True, out="compare.html",
         jsonld=[M.faq_ld(M.COMPARE_FAQ), M.crumbs(("Home", "/"), ("Pricing", "/pricing"), ("Compare", "/compare"))])
    page("/404", "Page not found", "This page doesn’t exist.", M.not_found_body(), noindex=True, cta=False, out="404.html")

def docs_shell():
    """The website nav (with its menus and the mobile sheet), footer and sales dialog for the docs, which the dashboard
    app renders (app/js/pages/docs.ts). Written as a TypeScript module so the app can import it."""
    import json, web
    nav = web.nav("/docs")
    out = ("// Written by tools/build_web.py from the website shell (tools/web.py). Don't edit by hand.\n"
           f"export const WEB_NAV = {json.dumps(nav, ensure_ascii=False)};\n"
           f"export const WEB_FOOTER = {json.dumps(web.footer(), ensure_ascii=False)};\n"
           f"export const WEB_DIALOG = {json.dumps(web.sales_dialog(), ensure_ascii=False)};\n")
    open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app/js/lib/web-shell.ts"), "w").write(out)

if __name__ == "__main__":
    landing()
    pricing()
    product()
    customers()
    changelog()
    legal()
    more()
    docs_shell()
    print("web: built")
