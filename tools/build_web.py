"""Writes the website pages from the Figma "Website" designs (file 4K6p5mpipMtPCopZmfHEO2, page 723:635).

Run after tools/build_site.py and before tools/build_seo.py: it replaces the home, pricing, customers, changelog and
legal pages that build_site.py writes in the older design, and adds /product/agents, /product/emails and /legal.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web import page, ld, SITE
import web_landing as L
import web_pricing as PR
import web_product as PD
import web_pages as PG

def landing():
    body = L.hero() + L.works() + L.skills() + L.deliverability() + L.guardrails() + L.stack() + L.teams()
    org = {"@type": "Organization", "@id": f"{SITE}/#org", "name": "Delivrie", "legalName": "Surce Inc", "url": SITE, "logo": f"{SITE}/assets/delivrie-icon.png"}
    site = {"@type": "WebSite", "@id": f"{SITE}/#site", "url": SITE, "name": "Delivrie", "alternateName": ["Delivrie Email", "Delivrie Email API"], "publisher": {"@id": f"{SITE}/#org"}}
    page("/", "Delivrie | Email API and skills for your agents", "Send transactional email, broadcasts and automations from your app or your coding agent, with an MCP server, SMTP relay and guardrails, all with one API.",
         body, jsonld=[org, site], full_title=True)

def pricing():
    page("/pricing", "Pricing: free email API, plans from $10 a month", "Start free with 4,000 emails a month. Every plan includes the API, the Claude Code plugin, the MCP server and guardrails. Starter $10, Pro $20, Scale $80.",
         PR.body(), jsonld=PR.jsonld(SITE))

def product():
    page("/product/agents", "Delivrie for Claude Code: give your coding agent an email address", "Install the Delivrie plugin once and Claude Code can send, read and fix email for your app, with skills, an MCP server and approvals for anything risky.",
         PD.agents_body(), full_title=False, out="pages/product/agents.html")
    page("/product/emails", "Transactional email API that just arrives", "Sign-in codes, receipts and alerts from one API call, an SMTP relay, or your coding agent, in Node.js, Python, Go, PHP or cURL. Tracked from send to inbox.",
         PD.emails_body(), out="pages/product/emails.html")

def customers():
    page("/customers", "Customers", "What startups, shops and developer tools send with Delivrie: order email, login links, support inboxes with agents, journeys and approvals.",
         PG.customers_body(), out="pages/customers.html")

def changelog():
    page("/changelog", "Changelog", "Everything new in Delivrie: the Claude Code plugin, MCP tools, guardrails, pricing, inbox, automations and API updates, newest first.",
         PG.changelog_body(), out="pages/changelog.html")

def legal():
    from site_content import LEGAL
    page("/legal", "Legal and trust", "Delivrie's privacy policy, terms of service, acceptable use policy, DPA, subprocessors and security, in one place.",
         PG.legal_hub_body(), out="pages/legal.html")
    for doc in LEGAL:
        page("/" + doc["slug"], doc["title"], doc["lede"], PG.legal_doc_body(doc), out=f"pages/{doc['slug']}.html")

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
    docs_shell()
    print("web: built")
