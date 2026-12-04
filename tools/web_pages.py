"""Customers (Figma 3.4 · Customers 763:512) and Changelog (3.5 · Changelog 763:723).

Customers: the design's case studies (Haven, Northwind, Lumen…) and their figures are placeholders, not real customers,
so the same layout shows what teams build with Delivrie and invites the first real stories.
"""
from web import E, icon

USES = [
    ("commerce", "Commerce", "O", "Order and shipping email", "Receipts, shipping updates and refunds from templates, with logs your support team can read.", "Templates"),
    ("devtools", "Developer tools", "L", "Login links over SMTP", "Send sign-in links from a CLI or framework that speaks SMTP, with the same logs and limits as the API.", "SMTP relay"),
    ("startups", "Startups", "S", "A support inbox with an agent", "Received email becomes threads. An agent drafts each reply and a person approves it.", "Inbox"),
    ("commerce", "Commerce", "A", "Abandoned-cart journeys", "Describe the journey in plain words and get an automation that starts on an event.", "Automations"),
    ("enterprise", "Enterprise", "G", "Approvals and audit logs", "Big sends wait for a person, keys have limits, and every change is logged.", "Guardrails"),
    ("devtools", "Developer tools", "D", "DNS fixed by your agent", "Claude Code checks your domains over MCP and tells you which record to fix.", "MCP server"),
]
FILTERS = [("all", "All"), ("startups", "Startups"), ("commerce", "Commerce"), ("devtools", "Developer tools"), ("enterprise", "Enterprise")]


def customers_body():
    hero = """<section class="w-chero">
  <div class="w-glow" style="--wash:520px;--sweep:370px;--hz:402px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in"><h1>Teams that ship email<br class="w-d"> with their agents</h1><p>What startups, shops and developer tools send with Delivrie.</p></div>
</section>"""
    facts = [("4,000", "free emails every month"), ("30 days", "of email history on every plan"), ("96", "MCP tools for your agents")]
    st = "".join(f'<div class="s"><b>{a}</b><span>{b}</span></div>' for a, b in facts)
    featured = f"""<section class="w-feat-story">
  <div class="story"><div class="l"><p class="w-eyebrow">Customer stories · Your team here</p>
    <p class="big">We’re featuring our first customers. If Delivrie and your agents send your email, we’d love to tell your story, with your approval on every word.</p>
    <a class="w-link" href="mailto:hello@delivrie.io?subject=Customer%20story">Share your story <span>→</span></a></div>
  <div class="r">{st}</div></div>
</section>"""
    chips = "".join(f'<button type="button" class="chip{" on" if k == "all" else ""}" aria-pressed="{"true" if k == "all" else "false"}" data-filter="{k}">{t}</button>' for k, t in FILTERS)
    cards = "".join(f"""<div class="c" data-kind="{k}"><div class="h"><span class="av">{a}</span><b>{E(t)}</b><span class="sp"></span><span class="kind">{kind}</span></div>
  <p>{E(d)}</p><span class="w-badge green"><i></i>{E(b)}</span></div>""" for k, kind, a, t, d, b in USES)
    grid = f"""<section class="w-sec w-stories" id="use-cases"><div class="chips" role="group" aria-label="Filter by team">{chips}</div><div class="grid">{cards}</div></section>"""
    return hero + featured + grid


def changelog_body():
    from site_content import CHANGELOG
    entries = ""
    for i, (d, t, tags, lis) in enumerate(CHANGELOG):
        badges = "".join(f'<span class="w-badge n">{E(x)}</span>' for x in tags) + ('<span class="w-badge">New</span>' if i == 0 else "")
        text = f"<p>{E(lis[0])}</p>" if len(lis) == 1 else "<ul>" + "".join(f"<li>{E(x)}</li>" for x in lis) + "</ul>"
        entries += f'<article class="e"{" data-older hidden" if i >= 8 else ""}><div class="d"><time>{E(d)}</time><div class="t">{badges}</div></div><div class="c"><h2>{E(t)}</h2>{text}</div></article>'
    more = '<button type="button" class="w-btn secondary" data-more-updates>Load older updates</button>' if len(CHANGELOG) > 8 else ""
    return f"""<section class="w-clhero">
  <div class="w-glow" style="--wash:460px;--sweep:310px;--hz:342px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in"><h1>Changelog</h1><p>New features and fixes, every week.</p>
    <div class="r"><a class="w-btn sm secondary" href="/signup">{icon("mail")}Subscribe</a><a class="w-btn sm ghost" href="/changelog.xml">RSS</a></div></div>
</section>
<section class="w-entries">{entries}{more}</section>"""


# ================================================================ legal (811:2768 hub, 810:2622 Privacy and the other policies)
LEGAL_HUB = [("privacy", "lock", "Privacy policy", "What we collect, why, and your choices."),
             ("terms", "info", "Terms of service", "The agreement for using Delivrie."),
             ("acceptable-use", "alert", "Acceptable use", "What you can and can’t send with Delivrie."),
             ("dpa", "layers", "Data Processing Agreement", "Our commitments when we process your customers’ data."),
             ("subprocessors", "users", "Subprocessors", "The providers that help us run Delivrie."),
             ("security", "check", "Security", "How we protect your data and your sending.")]


def _rich(t):
    return t if "<a " in t else E(t)


def _block(b):
    if isinstance(b, str):
        return f"<p>{_rich(b)}</p>"
    if isinstance(b, list):
        return "<ul>" + "".join(f"<li>{_rich(i)}</li>" for i in b) + "</ul>"
    if "table" in b:
        head, *rows = b["table"]
        return ('<div class="tbl"><table><thead><tr>' + "".join(f"<th>{E(h)}</th>" for h in head) + "</tr></thead><tbody>"
                + "".join("<tr>" + "".join(f"<td>{E(c)}</td>" for c in r) + "</tr>" for r in rows) + "</tbody></table></div>")
    if "note" in b:
        return f'<div class="note">{icon("info")}<span>{_rich(b["note"])}</span></div>'
    return ""


def legal_hero(eyebrow, title, lede):
    return f"""<section class="w-lhero"><div class="wash"></div><div class="in"><p class="w-eyebrow">{E(eyebrow)}</p><h1>{E(title)}</h1><p class="lede">{E(lede)}</p></div></section>"""


def legal_hub_body():
    from site_content import UPDATED
    cards = "".join(f"""<a class="c" href="/{slug}">{icon(ic)}<b>{E(t)}</b><span class="d">{E(d)}</span><span class="f"><span>Updated {UPDATED}</span><span class="sp"></span><span class="r">Read →</span></span></a>"""
                    for slug, ic, t, d in LEGAL_HUB)
    return legal_hero("Legal and trust", "Legal and trust", "Everything about how Delivrie handles your data, what you agree to, and how we keep email safe for everyone.") + f"""
<section class="w-lhub"><div class="grid">{cards}</div>
  <div class="ask"><div><b>Need a signed DPA or a security review?</b><span>Enterprise customers can request signed copies, our security questionnaire and a call with our team.</span></div><span class="sp"></span>
    <a class="w-btn sm secondary" href="/contact-sales" data-sales>Request documents</a></div>
</section>"""


def legal_doc_body(doc):
    from site_content import UPDATED, EFFECTIVE
    secs = doc["sections"]
    toc = "".join(f'<a href="#s{i + 1}">{i + 1}. {E(t)}</a>' for i, (t, _) in enumerate(secs))
    short = ""
    if doc.get("short"):
        short = ('<div class="short"><b>The short version</b><ul>' + "".join(f"<li>{icon('check')}<span>{E(s)}</span></li>" for s in doc["short"])
                 + '</ul><p>This summary is for convenience. The full text below is what applies.</p></div>')
    glance = ""
    if doc.get("glance"):
        glance = '<div class="glance">' + "".join(f"<div><b>{E(a)}</b><span>{E(b)}</span></div>" for a, b in doc["glance"]) + "</div>"
    body = "".join(f'<section id="s{i + 1}"><h2>{i + 1}. {E(t)}</h2>{"".join(_block(b) for b in blocks)}</section>' for i, (t, blocks) in enumerate(secs))
    contact = {"security": "security@delivrie.io", "privacy": "privacy@delivrie.io", "acceptable-use": "abuse@delivrie.io"}.get(doc["slug"], "legal@delivrie.io")
    return legal_hero("Legal", doc["title"], doc["lede"]) + f"""
<section class="w-legal">
  <aside class="toc"><p class="w-eyebrow">On this page</p><nav>{toc}</nav>
    <button type="button" class="w-btn sm secondary" data-print>{icon("download")}Print or save as PDF</button></aside>
  <article class="art"><div class="meta"><span class="w-badge n">Last updated {UPDATED}</span><span>Effective {EFFECTIVE}</span></div>
    <details class="mtoc w-m"><summary>On this page<span>{len(secs)} sections</span>{icon("chevron-down")}</summary><nav>{toc}</nav></details>{short}{glance}{body}
    <div class="ask"><div><b>Questions about this page?</b><span>Email <a href="mailto:{contact}">{contact}</a>, or write to Surce Inc., 8 The Green, Suite R, Dover, DE 19901, United States.</span></div><span class="sp"></span>
      <a class="w-btn sm secondary" href="mailto:{contact}">Contact us</a></div></article>
</section>"""
