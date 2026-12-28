#!/usr/bin/env python3
"""Search-engine files and tags. Run from the repo root after tools/build_site.py:  python3 tools/build_seo.py

- index.html / pricing.html: titles, descriptions and structured data (JSON-LD)
- compare.html: the Pricing page opened on Compare, with its own title and canonical URL (/compare)
- docs-static/: every docs page pre-rendered with its own title, description and text, so search engines
  don't depend on running the app's JavaScript (the app still takes over in the browser)
- sitemap.xml and robots.txt (middleware.js drops switched-off pages from the sitemap at request time)
- vercel.json: routes for /compare and the pre-rendered docs
"""
import html, json, os, re, subprocess, sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://delivrie.io"
E = html.escape
TODAY = date.today().isoformat()

def rd(p): return open(os.path.join(ROOT, p), encoding="utf-8").read()
def wr(p, s):
    full = os.path.join(ROOT, p); os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w", encoding="utf-8").write(s)

def ld(*items):
    return '<script type="application/ld+json" data-seo>' + json.dumps({"@context": "https://schema.org", "@graph": list(items)}, ensure_ascii=False).replace("</", "<\\/") + "</script>"

ORG = {"@type": "Organization", "@id": f"{SITE}/#org", "name": "Delivrie", "legalName": "Surce Inc", "url": SITE,
       "logo": f"{SITE}/assets/delivrie-icon.png", "email": "support@delivrie.io",
       "address": {"@type": "PostalAddress", "streetAddress": "8 The Green, Suite R", "addressLocality": "Dover", "addressRegion": "DE", "postalCode": "19901", "addressCountry": "US"},
       "sameAs": ["https://x.com/delivrie", "https://www.youtube.com/@Delivrie", "https://www.linkedin.com/company/delivrie"]}

def pricing_data():
    js = rd("pricing.ts")
    def prices(cur):
        line = re.search(r"%s: \{ sym: [^\n]*" % cur, js)[0]
        return tuple(int(re.search(r"\b%s: (\d+)" % k, line)[1]) for k in ("starter", "pro", "scale"))
    faq = re.findall(r"\['([^']+\?)', '((?:[^'\\]|\\.)*)'\]", js[js.index("var FAQ"):js.index("function faq")])
    out, seen = [], set()
    for q, a in faq:
        if q in seen: continue
        seen.add(q)
        out.append((q, a.replace("\\'", "'")))
    return {"usd": prices("USD"), "faq": out}

def app_ld(pd):
    offers = [{"@type": "Offer", "name": "Free sandbox", "price": "0", "priceCurrency": "USD", "description": "Test sends to your team and test addresses"}, {"@type": "Offer", "name": "Basic", "price": "4", "priceCurrency": "USD", "description": "8,000 emails a month, no daily limit"}]
    for cur, (starter, pro, scale) in (("USD", pd["usd"]),):
        offers += [{"@type": "Offer", "name": "Starter", "price": str(starter), "priceCurrency": cur, "description": "20,000 emails a month",
                    "priceSpecification": {"@type": "UnitPriceSpecification", "price": str(starter), "priceCurrency": cur, "unitCode": "MON"}},
                   {"@type": "Offer", "name": "Pro", "price": str(pro), "priceCurrency": cur, "description": "60,000 emails a month",
                    "priceSpecification": {"@type": "UnitPriceSpecification", "price": str(pro), "priceCurrency": cur, "unitCode": "MON"}},
                   {"@type": "Offer", "name": "Scale", "price": str(scale), "priceCurrency": cur, "description": "100,000 emails a month",
                    "priceSpecification": {"@type": "UnitPriceSpecification", "price": str(scale), "priceCurrency": cur, "unitCode": "MON"}}]
    return {"@type": "SoftwareApplication", "@id": f"{SITE}/#app", "name": "Delivrie", "applicationCategory": "DeveloperApplication",
            "operatingSystem": "Web", "url": SITE, "publisher": {"@id": f"{SITE}/#org"},
            "description": "Email API, SMTP relay and MCP server for transactional email, newsletters, automations and a shared inbox, priced in US dollars.",
            "offers": offers}

def set_head(s, title=None, desc=None, canonical=None, extra_ld=None):
    if title:
        s = re.sub(r"<title>.*?</title>", f"<title>{E(title)}</title>", s, count=1)
        s = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: m[1] + E(title), s, count=1)
    if desc:
        s = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m[1] + E(desc), s, count=1)
        s = re.sub(r'(<meta property="og:description" content=")[^"]*', lambda m: m[1] + E(desc), s, count=1)
    if canonical:
        s = re.sub(r'(<link rel="canonical" href=")[^"]*', lambda m: m[1] + canonical, s, count=1)
        s = re.sub(r'(<meta property="og:url" content=")[^"]*', lambda m: m[1] + canonical, s, count=1)
    s = re.sub(r'\s*<script type="application/ld\+json" data-seo>.*?</script>', "", s, flags=re.S)
    if extra_ld: s = s.replace("</head>", "  " + extra_ld + "\n</head>", 1)
    return s

def crumbs(*pairs):
    return {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": SITE + u} for i, (n, u) in enumerate(pairs)]}

# ---------------------------------------------------------------- home, pricing, compare
def marketing():
    pd = pricing_data()
    home = rd("index.html")
    # The redesigned home and pricing pages (tools/build_web.py) write their own titles and structured data. The
    # Resend / Brevo comparison still comes from the classic pricing page (pricing-classic.html).
    redesigned = 'class="w-site"' in home
    home = home if redesigned else set_head(home, title="Delivrie | Email API & MCP for Modern Developers",
                    desc="Email API, SMTP relay and MCP server you can hand to an AI agent: keys limited to what it needs, a log of every request and a hard spending cap. Free sandbox, plans from $4 a month.",
                    extra_ld=ld(ORG, {"@type": "WebSite", "@id": f"{SITE}/#site", "url": SITE, "name": "Delivrie", "alternateName": ["Delivrie Email", "Delivrie Email API"], "publisher": {"@id": f"{SITE}/#org"}}, app_ld(pd)))
    wr("index.html", home)

    faq = {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in pd["faq"]]}
    pr = rd("pricing-classic.html" if redesigned else "pricing.html")
    pricing = set_head(pr, title="Pricing: email API plans from $4 a month · Delivrie",
                       desc=f"Delivrie pricing: a free sandbox, Basic $4 for 8,000 emails, Starter ${pd['usd'][0]}, Pro ${pd['usd'][1]} and Scale ${pd['usd'][2]} a month. Prepaid credits, a hard spending cap, and API, SMTP and MCP on every plan.",
                       canonical=f"{SITE}/pricing", extra_ld=ld(app_ld(pd), faq, crumbs(("Home", "/"), ("Pricing", "/pricing"))))
    if not redesigned: wr("pricing.html", pricing)
    compare = set_head(pricing, title="Resend vs Brevo vs Delivrie: email API pricing compared (2026)",
                       desc="Resend vs Brevo vs Delivrie side by side in US dollars: price at 20,000 and 100,000 emails, free plans, overage, SMTP, branding and MCP. Find the cheapest Resend alternative.",
                       canonical=f"{SITE}/compare", extra_ld=ld(crumbs(("Home", "/"), ("Pricing", "/pricing"), ("Compare", "/compare"))))
    compare = compare.replace('<button role="tab" data-view="plans" class="on">', '<button role="tab" data-view="plans">').replace('<button role="tab" data-view="compare">', '<button role="tab" data-view="compare" class="on">', 1)
    compare = "<!-- Generated by tools/build_seo.py from pricing.html. Edit pricing.html, then rebuild. -->\n" + compare
    if 'class="w-site"' not in rd("compare.html"): wr("compare.html", compare)  # tools/build_web.py writes the redesigned one

# ---------------------------------------------------------------- docs
def docs_data():
    """Guides (rendered with the same Markdown renderer as the docs site), API reference and MCP data.
    Imports the compiled dashboard modules, so it builds the site first (needs `npm install` once)."""
    subprocess.run(["node", "scripts/build.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    js = r"""
    const [{ DOCS, GROUPS }, { ALL_ENDPOINTS, samples }, { renderMarkdown }] = await Promise.all([
      import('./out/app/js/lib/docs.js'), import('./out/app/js/lib/apiref.js'), import('./out/app/js/lib/md.js')]);
    const src = (await import('fs')).readFileSync('./app/js/pages/docs.ts', 'utf8');
    const grab = (name) => { const a = src.indexOf(`const ${name} = [`); return src.slice(a + `const ${name} = `.length, src.indexOf('\n];', a) + 2); };
    const MCP_URL = "https://delivrie.io/api/mcp";
    const TOOLS = eval(grab('TOOLS')), CLIENTS = eval(grab('CLIENTS'));
    const html = Object.fromEntries(DOCS.map((d) => [d.id, renderMarkdown(d.body).html]));
    const curl = Object.fromEntries(ALL_ENDPOINTS.map((e) => [e.slug, samples(e, "https://delivrie.io/api").cURL]));
    console.log(JSON.stringify({ DOCS, GROUPS, ALL_ENDPOINTS, TOOLS, CLIENTS, html, curl }));
    """
    out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out)

def short(text, n=155):
    t = re.sub(r"\s+", " ", text.replace("`", "")).strip()
    if len(t) <= n: return t
    cut = t[:n].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"

def md_cell(v):
    return str(v).replace("|", "\\|").replace("\n", " ")

def api_md(e, curl):
    """One API endpoint as Markdown, for /docs/api/<slug>.md and llms-full.txt."""
    out = [f"# {e['title']}", "", f"`{e['m']} https://delivrie.io/api{e['path']}`", "", e.get("desc", ""), "", f"Access: {e.get('scope', 'Full access')}."]
    if e.get("tool"): out[-1] += f" MCP tool: `{e['tool']}`."
    def table(title, rows):
        if not rows: return
        out.extend(["", f"## {title}", "", "| Name | Type | Required | Description |", "| --- | --- | --- | --- |"])
        for r in rows:
            desc = md_cell(r[3] if len(r) > 3 else "") + (f" Default: `{r[4]}`." if len(r) > 4 and r[4] else "")
            out.append(f"| `{md_cell(r[0])}` | {md_cell(r[1])} | {'Yes' if len(r) > 2 and r[2] else 'No'} | {desc} |")
    table("Headers", e.get("headers") or [["Authorization", "string", True, "Bearer dlv_your_key"]])
    table("Path parameters", e.get("params"))
    table("Query parameters", e.get("query"))
    table("Body", e.get("body"))
    out.extend(["", "## Example request", "", "```bash", curl, "```"])
    if e.get("response") is not None:
        out.extend(["", "## Response", "", "```json", json.dumps(e["response"], indent=2, ensure_ascii=False), "```"])
    errs = e.get("errors") or [["401", "missing_api_key", "No Authorization header was sent."], ["404", "not_found", "Nothing with that id on this team."]]
    out.extend(["", "## Errors", "", "| Status | Name | When |", "| --- | --- | --- |"] + [f"| {a} | `{b}` | {md_cell(c)} |" for a, b, c in errs])
    return "\n".join(out).strip() + "\n"

def mcp_md(d):
    out = ["# Delivrie MCP server", "",
           "Connect AI assistants to Delivrie with the remote MCP server at `https://delivrie.io/api/mcp` (streamable HTTP).",
           "Clients that support OAuth open a Delivrie page where you pick the team and approve scopes (`send`, `read`, `manage`); revoke access under Settings → Connected apps.",
           "Clients without OAuth can send an API key as `Authorization: Bearer dlv_your_key`.", "", "## Install"]
    for c in d["CLIENTS"]:
        out.extend(["", f"### {c['name']} ({c['sub']})", "", f"{c['how']}. {c['file']}:", "", f"```{c['lang']}", c["code"], "```"])
    out.extend(["", f"## Tools ({len(d['TOOLS'])})", "", "| Tool | What it does | Scope |", "| --- | --- | --- |"] + [f"| `{n}` | {md_cell(desc)} | {sc} |" for n, desc, sc in d["TOOLS"]])
    return "\n".join(out) + "\n"

def guide_md(g):
    return f"# {g['title']}\n\n{g['description']}\n\n{g['body'].strip()}\n"

def check_tool_counts():
    """Every 'N tools' next to MCP in the built site must match the real count in mcp.ts (fails the build otherwise)."""
    sys.path.insert(0, os.path.dirname(__file__))
    from web import MCP_TOOLS
    bad = []
    walk = [(d, fs) for sub in ("pages", "docs-static", "docs-md", "app/js", "content") for d, _, fs in os.walk(os.path.join(ROOT, sub))]
    walk.append((ROOT, [f for f in os.listdir(ROOT) if f.endswith((".html", ".txt"))]))
    for root, files in walk:
        for f in files:
            if not f.endswith((".html", ".md", ".txt", ".js")) or "changelog" in f: continue  # the changelog records past counts
            t = open(os.path.join(root, f), encoding="utf-8", errors="ignore").read()
            for m in re.finditer(r"MCP[^.\n<]{0,60}?\b(\d{2,3}) tools", t):
                if m.group(1) != str(MCP_TOOLS) and "Out of date" not in t[max(0, m.start() - 200):m.start()]: bad.append(f"{f}: {m.group(0)[:80]}")
    if bad: raise SystemExit("Stale MCP tool counts (mcp.ts has %s):\n" % MCP_TOOLS + "\n".join(bad[:10]))


def check_skill_counts():
    """Every 'N skills' in the built site must match the real skill count (fails the build otherwise)."""
    sys.path.insert(0, os.path.dirname(__file__))
    from web import SKILLS
    bad = []
    walk = [(d, fs) for sub in ("pages", "docs-static", "docs-md", "app/js", "content") for d, _, fs in os.walk(os.path.join(ROOT, sub))]
    walk.append((ROOT, [f for f in os.listdir(ROOT) if f.endswith((".html", ".txt"))]))
    for root, files in walk:
        for f in files:
            if not f.endswith((".html", ".md", ".txt", ".js")) or "changelog" in f: continue  # the changelog records past counts
            t = open(os.path.join(root, f), encoding="utf-8", errors="ignore").read()
            for m in re.finditer(r"\b(\d{1,3}) skills\b", t):
                if m.group(1) != str(SKILLS) and "Out of date" not in t[max(0, m.start() - 200):m.start()]: bad.append(f"{f}: {m.group(0)[:80]}")
    if bad: raise SystemExit("Stale skill counts (the plugin has %s):\n" % SKILLS + "\n".join(bad[:10]))


def at_a_glance():
    """Current facts in one place, from the same data the site uses, so AI assistants don't repeat old prices or counts."""
    sys.path.insert(0, os.path.dirname(__file__))
    import pricing_data as P
    from web import MCP_TOOLS, SKILLS
    plans = "; ".join(f"{p['name']} ${p['monthly_usd']}/month for {p['emails_per_month']:,} emails, then ${p['overage_usd_per_1000']:.2f} per extra 1,000" for p in P.PLANS)
    tm = P.TEST_MODE
    return [f"## At a glance (updated {date.today().strftime('%-d %B %Y')})", "",
        "- What it is: one platform for transactional email, broadcasts (newsletters), automations, templates and an Inbox for receiving mail, with inboxes that AI agents can use. API, SMTP relay, MCP server and SDKs for Node.js, Python, PHP, Ruby, Go, Rust, Java and .NET.",
        f"- Pricing (USD, billed monthly or yearly with 2 months free): {plans}. Enterprise is custom (SSO, dedicated IPs, custom terms). A free sandbox (${tm['price_usd']}, no card) sends up to {tm['emails_per_month']:,} emails a month to your own team and the test addresses only. Prepaid credits are available instead of a plan ($5 buys {P.CREDITS[0]['emails']:,} emails). Full details: {SITE}/pricing.md",
        f"- MCP server: {MCP_TOOLS} tools at {SITE}/api/mcp, with OAuth sign-in and send, read and manage scopes. Agent keys can carry daily limits, allowed recipients and approval for big sends.",
        f"- Skills: {SKILLS} skills for coding agents (Claude Code, Cursor, Codex) that write email code the right way and carry the docs and API references they need; install via the plugin or the CLI. See {SITE}/docs/skills.",
        "- Inbox and agents: instant addresses on agents.delivrie.io (no DNS), inboxes on your own domains, pods to group inboxes per customer, an AI agent per inbox that drafts replies for approval or sends them automatically, IMAP and SMTP access, live events over WebSocket, semantic search, structured data extraction, label rules, prompt-injection screening of received mail, and meeting invites (accept or decline).",
        "- For platforms: sub-accounts for your customers on Starter and above, inbox- and pod-scoped API keys, SAML single sign-on on Enterprise, audit log.",
        "- Receiving: on a subdomain such as in.example.com so an existing provider (Google Workspace, Microsoft 365, Zoho) keeps working, or move all mail to Delivrie. Mail that fails DMARC goes to Spam.",
        "- Retention: email bodies and attachments are kept 30 days; delivery events and metadata are kept longer.",
        "- Not offered: SMS, WhatsApp, a CRM.",
        f"- Compared with Resend, Brevo and AgentMail: {SITE}/compare",
        "- Out of date elsewhere: older summaries may say the Scale plan is $45, that the MCP server has 64 tools, that there's a free 4,000-email production plan, or that billing is in Naira. Those are out of date; use the figures above.",
        ""]


def llms(d, api_mds, mcp):
    """/llms.txt (index) and /llms-full.txt (everything), per llmstxt.org."""
    by_id = {x["id"]: x for x in d["DOCS"]}
    idx = ["# Delivrie", "",
           "> Delivrie is an email API for developers: send transactional and marketing email from your own domain, receive replies, "
           "and get delivery events as webhooks. REST API at https://delivrie.io/api (Bearer API keys), an official Node.js/TypeScript SDK "
           "(`npm install delivrie`), an SMTP relay at smtp.delivrie.io, and a remote MCP server at https://delivrie.io/api/mcp. "
           "The API matches Resend's request and response shapes.", "",
           "Key facts: send with POST https://delivrie.io/api/emails and `Authorization: Bearer $DELIVRIE_API_KEY`, JSON `{ from, to, subject, html | text }`. "
           "`from` must be on a verified domain (or onboarding@delivrie.io for tests to your team and *@test.delivrie.io). "
           "Errors are JSON `{ statusCode, name, message }`. Send an Idempotency-Key header so retries never double-send. Never call the API from browser code.", ""]
    glance = at_a_glance()
    idx.extend(glance)
    for group, items in d["GROUPS"]:
        idx.append(f"## {group}")
        idx.append("")
        for gid, title in items:
            idx.append(f"- [{title}]({SITE}/docs/{gid}.md): {by_id[gid]['description']}")
        idx.append("")
    idx.extend(["## API reference", ""])
    for e in d["ALL_ENDPOINTS"]:
        idx.append(f"- [{e['title']}]({SITE}/docs/api/{e['slug']}.md): `{e['m']} {e['path']}`. {e.get('desc', '')}")
    from site_content import POSTS
    idx.extend(["", "## Guides on the blog", ""] + [f"- [{x['title']}]({SITE}/blog/{x['slug']}): {x['lede']}" for x in POSTS])
    idx.extend(["", "## Optional", "", f"- [MCP server]({SITE}/docs/mcp.md): install in Claude, Cursor, Codex, v0, Antigravity and VS Code, and the full tool list",
                f"- [Everything in one file]({SITE}/llms-full.txt): all guides and the full API reference", f"- [OpenAPI spec]({SITE}/openapi.json): the whole API as OpenAPI 3.1", f"- [Pricing]({SITE}/pricing.md): plans, limits, overage and contacts pricing as Markdown (JSON at {SITE}/pricing.json)", ""])
    wr("llms.txt", "\n".join(idx))
    full = ["\n".join(idx[:6 + len(glance)]), ""]
    for group, items in d["GROUPS"]:
        for gid, _ in items:
            full.append(guide_md(by_id[gid]))
    full.append("# API reference\n\nBase URL `https://delivrie.io/api`. Authenticate with `Authorization: Bearer dlv_your_key`.\n")
    full.extend(api_mds)
    full.append(mcp)
    wr("llms-full.txt", "\n\n---\n\n".join(full))

def docs():
    import build_docs
    build_docs.build()
    d = docs_data()
    shell = rd("app.html").replace('\n  <meta name="robots" content="noindex">', "")
    pages = []   # (slug_path, title, desc, body_html, crumbs)
    nav = "".join(f'<li><a href="/docs/{gid}">{E(name)}</a></li>' for _, items in d["GROUPS"] for gid, name in items)
    api_nav = "".join(f'<li><a href="/docs/api/{e["slug"]}">{E(e["title"])}</a></li>' for e in d["ALL_ENDPOINTS"])
    by_id = {x["id"]: x for x in d["DOCS"]}
    for _, items in d["GROUPS"]:
        for gid, name in items:
            g = by_id[gid]
            pages.append((f"/docs/{gid}" if gid != "getting-started" else "/docs", g["title"], short(g["description"]),
                          f"<h1>{E(g['title'])}</h1><p>{E(g['description'])}</p>{d['html'][gid]}", [("Docs", "/docs"), (g["title"], f"/docs/{gid}")]))
    pages.append(("/docs/mcp", "MCP server", "Connect Claude, ChatGPT, Cursor, Codex, Antigravity or VS Code to Delivrie with the remote MCP server at https://delivrie.io/api/mcp: 106 tools, OAuth sign-in and scoped access.",
                  "<h1>Delivrie MCP server</h1><p>Server URL: <code>https://delivrie.io/api/mcp</code> (streamable HTTP). Sign in with OAuth or use an API key. 106 tools for sending email, broadcasts, automations, contacts, domains, metrics and inbox replies.</p>", [("Docs", "/docs"), ("MCP server", "/docs/mcp")]))
    pages.append(("/docs/api", "API reference", f"The Delivrie REST API: {len(d['ALL_ENDPOINTS'])} endpoints for emails, domains, contacts, broadcasts, templates, webhooks and more, with request and response examples.",
                  "<h1>API reference</h1><p>Base URL <code>https://delivrie.io/api</code>. Authenticate with <code>Authorization: Bearer dlv_…</code>.</p><ul>" + api_nav + "</ul>", [("Docs", "/docs"), ("API reference", "/docs/api")]))
    for e in d["ALL_ENDPOINTS"]:
        fields = "".join(f"<tr><td><code>{E(str(f[0]))}</code></td><td>{E(str(f[1]))}</td><td>{'required' if len(f) > 2 and f[2] else ''}</td><td>{E(str(f[3]) if len(f) > 3 else '')}</td></tr>" for f in (e.get("body") or []) if isinstance(f, list))
        body = f"<h1>{E(e['title'])}</h1><p><code>{E(e['m'])} {E(e['path'])}</code></p><p>{E(e.get('desc', ''))}</p>" + (f"<table><thead><tr><th>Field</th><th>Type</th><th></th><th>Description</th></tr></thead><tbody>{fields}</tbody></table>" if fields else "")
        pages.append((f"/docs/api/{e['slug']}", f"{e['title']} API", short(f"{e['m']} {e['path']}: {e.get('desc', '')}"), body, [("Docs", "/docs"), ("API reference", "/docs/api"), (e["title"], f"/docs/api/{e['slug']}")]))

    out_dir = os.path.join(ROOT, "docs-static")
    for sub in ("docs-static", "docs-md"):
        p_ = os.path.join(ROOT, sub)
        if os.path.isdir(p_):
            for dp, _, fs in os.walk(p_):
                for f in fs: os.remove(os.path.join(dp, f))
    style = "max-width:760px;margin:0 auto;padding:56px 24px;font:15px/1.65 Inter,system-ui,sans-serif;color:#d0d6e0"
    # The plain copy is for crawlers and visitors without JavaScript. With JavaScript it stays invisible while the docs
    # app draws the real page (so the page doesn't jump from one layout to the other); if the app hasn't replaced it
    # after 2.5 s (a script failed to load), it shows anyway.
    PRERENDER_HIDE = ('<script src="/assets/js/js-on.js"></script>'
                      '<style>html.js-on [data-prerender]{visibility:hidden;animation:dlv-pre 0s 2.5s forwards}'
                      '@keyframes dlv-pre{to{visibility:visible}}</style>')
    for path, title, desc, body, cr in pages:
        full_title = f"{title} · Delivrie Docs"
        doc = set_head(shell, title=full_title, desc=desc)
        canon = SITE + path
        md_alt = SITE + (path if path != "/docs" else "/docs/getting-started") + ".md"
        doc = doc.replace('<meta property="og:title"', f'<link rel="canonical" href="{canon}">\n  <link rel="alternate" type="text/markdown" href="{md_alt}">\n  <meta property="og:url" content="{canon}">\n  <meta property="og:title"', 1)
        tech = {"@type": "TechArticle", "headline": title, "description": desc, "url": canon, "publisher": {"@id": f"{SITE}/#org"}, "dateModified": TODAY}
        doc = doc.replace("</head>", "  " + ld(tech, crumbs(("Home", "/"), *cr), ORG) + "\n  " + PRERENDER_HIDE + "\n</head>", 1)
        pre = f'<div data-prerender style="{style}"><nav aria-label="Breadcrumb"><a href="/docs">Docs</a></nav>{body}<h2>More guides</h2><ul>{nav}</ul></div>'
        doc = re.sub(r'<div id="app">.*?</div></div>', lambda m: f'<div id="app">{pre}</div>', doc, count=1, flags=re.S)
        rel = "index" if path == "/docs" else path[len("/docs/"):]
        wr(f"docs-static/{rel}.html", doc)
        if path == "/docs": wr("docs-static/getting-started.html", doc)  # same guide; canonical stays /docs

    # Markdown copies for AI tools: /docs/<guide>.md, /docs/api/<endpoint>.md, /docs/mcp.md, plus /llms.txt and /llms-full.txt
    for g in d["DOCS"]:
        wr(f"docs-md/{g['id']}.md", guide_md(g))
    api_mds = []
    for e in d["ALL_ENDPOINTS"]:
        m = api_md(e, d["curl"][e["slug"]])
        api_mds.append(m)
        wr(f"docs-md/api/{e['slug']}.md", m)
    wr("docs-md/api.md", "# Delivrie API reference\n\nBase URL `https://delivrie.io/api`. Authenticate with `Authorization: Bearer dlv_your_key`. JSON in, JSON out; errors are `{ statusCode, name, message }`.\n\n"
       + "\n".join(f"- [{e['title']}]({SITE}/docs/api/{e['slug']}.md): `{e['m']} {e['path']}`" for e in d["ALL_ENDPOINTS"]) + "\n")
    mcp = mcp_md(d)
    wr("docs-md/mcp.md", mcp)
    llms(d, api_mds, mcp)
    return [p[0] for p in pages]

# ---------------------------------------------------------------- routes, sitemap, robots
def routes(doc_paths):
    vj = json.load(open(os.path.join(ROOT, "vercel.json")))
    # routes this script owns are recognised by their destination, so re-running replaces them
    owned = lambda r: r["destination"].startswith(("/compare.html", "/docs-static/", "/docs-md/")) or (r["source"] in ("/compare", "/vs/resend", "/vs/brevo"))
    rw = [r for r in vj["rewrites"] if not owned(r)]
    guide = sorted({p[len("/docs/"):] for p in doc_paths if p.count("/") == 2 and p != "/docs/api"} | {"getting-started"})
    api = sorted(p[len("/docs/api/"):] for p in doc_paths if p.startswith("/docs/api/"))
    vj["rewrites"] = [
        {"source": "/compare", "destination": "/compare.html"},
        {"source": "/docs/api/:slug.md", "destination": "/docs-md/api/:slug.md"},
        {"source": "/docs/:slug.md", "destination": "/docs-md/:slug.md"},
        {"source": "/docs", "destination": "/docs-static/index.html"},
        {"source": "/docs/api", "destination": "/docs-static/api.html"},
        {"source": f"/docs/api/:slug({'|'.join(api)})", "destination": "/docs-static/api/:slug.html"},
        {"source": f"/docs/:slug({'|'.join(guide)})", "destination": "/docs-static/:slug.html"},
    ] + rw
    md_headers = [{"key": "Content-Type", "value": "text/markdown; charset=utf-8"}, {"key": "Access-Control-Allow-Origin", "value": "*"}, {"key": "Cache-Control", "value": "public, max-age=300"}]
    md_sources = ("/docs-md/(.*)", "/docs/(.*).md", "/llms.txt", "/llms-full.txt")
    vj["headers"] = [h for h in vj.get("headers", []) if h["source"] not in md_sources]
    vj["headers"] = [{"source": "/docs-md/(.*)", "headers": md_headers}, {"source": "/docs/(.*).md", "headers": md_headers},
                     {"source": "/llms.txt", "headers": [{"key": "Content-Type", "value": "text/plain; charset=utf-8"}] + md_headers[1:]},
                     {"source": "/llms-full.txt", "headers": [{"key": "Content-Type", "value": "text/plain; charset=utf-8"}] + md_headers[1:]}] + vj["headers"]
    json.dump(vj, open(os.path.join(ROOT, "vercel.json"), "w"), indent=2); open(os.path.join(ROOT, "vercel.json"), "a").write("\n")

def sitemap(doc_paths):
    pages = [("/", "1.0", "weekly"), ("/pricing", "0.9", "weekly"), ("/compare", "0.9", "monthly"), ("/product/agents", "0.9", "monthly"), ("/product/emails", "0.9", "monthly"), ("/product/templates", "0.8", "monthly"), ("/product/broadcasts", "0.8", "monthly"), ("/product/automations", "0.8", "monthly"), ("/product/inbox", "0.8", "monthly"),
             ("/signup", "0.8", "monthly"), ("/login", "0.6", "monthly"),
             # The plain-text facts AI assistants read (see llms.txt's "At a glance").
             ("/llms.txt", "0.9", "weekly"), ("/llms-full.txt", "0.6", "weekly"), ("/pricing.md", "0.8", "weekly")]
    hi = ("resend-alternative", "brevo-alternative", "agentmail-alternative", "sendgrid-alternative", "mailgun-alternative", "postmark-alternative", "loops-alternative", "amazon-ses-alternative", "mailtrap-alternative", "mailjet-alternative", "mailersend-alternative", "mailchimp-transactional-alternative", "elastic-email-alternative", "plunk-alternative", "customer-io-alternative", "smtp2go-alternative", "sparkpost-alternative", "zeptomail-alternative")
    for f in sorted(os.listdir(os.path.join(ROOT, "pages"))):
        if f.endswith(".html"): pages.append(("/" + f[:-5], "0.9" if f[:-5] in hi else "0.5" if f[:-5] in ("terms", "privacy", "dpa", "cookies", "subprocessors", "acceptable-use") else "0.7", "monthly"))
    for f in sorted(os.listdir(os.path.join(ROOT, "pages", "blog"))):
        if f.endswith(".html"): pages.append(("/blog/" + f[:-5], "0.8", "monthly"))
    for p in doc_paths: pages.append((p, "0.8" if p.count("/") <= 2 else "0.6", "monthly"))
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for p, pri, freq in pages:
        xml.append(f"  <url><loc>{SITE}{'' if p == '/' else p}</loc><lastmod>{TODAY}</lastmod><changefreq>{freq}</changefreq><priority>{pri}</priority></url>")
    xml.append("</urlset>")
    wr("sitemap.xml", "\n".join(xml) + "\n")
    wr("robots.txt", "\n".join([
        "User-agent: *", "Allow: /",
        # the dashboard and API aren't for search results
        *[f"Disallow: /{p}" for p in ("api/", "admin", "emails", "broadcasts", "templates", "contacts", "segments", "metrics", "logs", "domains",
                                      "api-keys", "webhooks", "suppressions", "billing", "settings", "profile", "inbox", "automations", "events",
                                      "onboarding", "share/", "unsubscribe", "invite", "oauth", "reset", "confirm", "verify", "mfa", "new-team")],
        "", f"Sitemap: {SITE}/sitemap.xml", ""]))
    return len(pages)

def noindex_app():
    # The app shell (dashboard, sign-in) stays out of search results; docs-static pages are built without this tag.
    s = rd("app.html")
    if 'name="robots"' not in s:
        s = re.sub(r'(<meta name="theme-color" content="[^"]*">)', r'\1\n  <meta name="robots" content="noindex">', s, count=1)
        wr("app.html", s)

# Log in and Sign up are indexable pages of their own (so Google can show them under the site), each a copy of the app
# shell with its own title, description and canonical. The app routes them the same as before.
AUTH_PAGES = {
    "login": ("Log in · Delivrie", "Log in to Delivrie to send email, manage domains and API keys, and see every delivery. Don’t have an account? Sign up free."),
    "signup": ("Create a Delivrie account", "Create a free Delivrie account: build and test with the email API, SMTP relay and MCP server in the sandbox. No card needed. Plans from $4 a month."),
}
def auth_pages():
    app = rd("app.html")
    for slug, (title, desc) in AUTH_PAGES.items():
        s = app.replace('  <meta name="robots" content="noindex">\n', "", 1)
        s = re.sub(r"<title>.*?</title>", f"<title>{E(title)}</title>", s, count=1)
        s = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m[1] + E(desc), s, count=1)
        s = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: m[1] + E(title), s, count=1)
        s = re.sub(r'(<meta property="og:description" content=")[^"]*', lambda m: m[1] + E(desc), s, count=1)
        s = s.replace('  <link rel="icon"', f'  <link rel="canonical" href="{SITE}/{slug}">\n  <meta property="og:url" content="{SITE}/{slug}">\n  <link rel="icon"', 1)
        s = s.replace("<html", "<!-- Generated by tools/build_seo.py from app.html. Edit app.html, then rebuild. -->\n<html", 1)
        wr(f"{slug}.html", s)

if __name__ == "__main__":
    noindex_app()
    auth_pages()
    marketing()
    paths = docs()
    import build_docs_ai
    build_docs_ai.main()  # the docs AI's knowledge, from the docs-md/ just written
    routes(paths)
    n = sitemap(paths)
    print(f"seo: {len(paths)} docs pages, {n} sitemap URLs")
    import build_theme
    build_theme.main()
    check_tool_counts()
    check_skill_counts()
