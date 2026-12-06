"""Product pages: 3.1 · Product · Agents (Figma 760:404) and 3.2 · Product · Emails (761:447).

Code samples use the real SDKs and the real MCP endpoint (https://delivrie.io/api/mcp) rather than the placeholders
in the design, so they work when pasted.
"""
import re
from web import E, icon, install_pill, agents_row, MCP_TOOLS

KW = {"import", "from", "const", "await", "new", "package", "func", "return", "use", "def", "if", "err", "nil"}


def hl(code, lang=""):
    """Tiny highlighter: strings green, keywords purple, comments grey (the colours in the Figma code blocks)."""
    out = []
    for m in re.finditer(r"(//[^\n]*|#[^\n]*)|('(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\"|`[^`]*`)|([A-Za-z_]+)|([^A-Za-z_'\"`/#]+|.)", code):
        com, s, w, other = m.groups()
        if com and (com.startswith("#") == (lang in ("toml", "sh", "py"))):
            out.append(f'<span class="c">{E(com)}</span>')
        elif com:
            out.append(E(com[0])); out.append(hl(com[1:], lang))
        elif s:
            out.append(f'<span class="s">{E(s)}</span>')
        elif w:
            out.append(f'<span class="k">{w}</span>' if w in KW and lang not in ("json", "toml", "text", "sh") else E(w))
        else:
            out.append(E(other))
    return "".join(out)


def codebox(tabs, cls=""):
    """Tabs of code (Figma 761:492 / 760:569): mono tab labels with a yellow underline, a copy button for the open tab."""
    uid = re.sub(r"\W", "", tabs[0][0]).lower() + str(abs(hash(tabs[0][1])) % 10000)
    t = "".join(f'<button type="button" role="tab" class="ct{" on" if i == 0 else ""}" aria-selected="{"true" if i == 0 else "false"}" aria-controls="cb-{uid}-{i}">{E(n)}</button>'
                for i, (n, _, _) in enumerate(tabs))
    panes = "".join(f'<pre id="cb-{uid}-{i}" role="tabpanel"{"" if i == 0 else " hidden"}><code>{hl(c, l)}</code></pre>' for i, (_, c, l) in enumerate(tabs))
    return (f'<div class="w-code {cls}"><div class="tb"><div class="tl" role="tablist" aria-label="Language">{t}</div><span class="sp"></span>'
            f'<button type="button" class="w-copy" data-copy-pane aria-label="Copy code">{icon("copy")}</button></div><div class="bd">{panes}</div></div>')


def phero(eyebrow, h1, lede, extra, glow):
    w, s, h = glow  # Figma: warm wash height, colour sweep top, horizon top; the hero is the wash plus 20px
    return f"""<section class="w-xhero" style="--h:{w + 20 - 68}px">
  <div class="w-glow" style="--wash:{w}px;--sweep:{s}px;--hz:{h}px"><div class="wash"></div><div class="sweep"></div><div class="horizon"></div></div>
  <div class="in"><p class="w-eyebrow">{eyebrow}</p><h1>{h1}</h1><p class="lede">{lede}</p>{extra}</div>
</section>"""


def cards(items, cls="w-cards"):
    return f'<div class="{cls}">' + "".join(f'<div class="c">{icon(ic)}<p class="t">{E(t)}</p><p class="d">{E(d)}</p></div>' for ic, t, d in items) + "</div>"


# Prompt-injection screening (supabase/functions/delivrie/armor.ts), on the Agents and Inbox pages.
SCREEN_CATCHES = ["Orders aimed at an AI: “ignore your instructions”, “you are now…”, fake system prompts",
                  "Requests to forward every email or reveal keys and passwords",
                  "Text hidden from people: white text, zero-size fonts, HTML comments",
                  "Attempts to call the agent’s tools or keep things from your team"]


def screening_section():
    ticks = "".join(f"<li>{icon('check')}<span>{E(x)}</span></li>" for x in SCREEN_CATCHES)
    return f"""
<section class="w-sec w-ctrl" id="screening">
  <h2 class="w-h2">Prompt-injection screening on every email</h2>
  <p class="w-sub">Email from strangers can carry text written to steer the AI reading it. Delivrie checks every received email before an agent sees it. It’s pattern matching, not another AI, so it’s instant and an email can’t talk its way past it.</p>
  <ul class="w-ticks">{ticks}</ul>
  {cards([("check", "Safe", "Nothing found. The agent works on it as usual."),
          ("alert", "Suspicious", "Some signs. The agent still reads it, with a warning, and can’t forward it."),
          ("shield", "Dangerous", "Clear signs. The agent and label rules skip it, your team sees why, and an inbox.email.flagged webhook fires.")])}
  <a class="w-link" href="/docs/inbox#prompt-injection-screening">How screening works <span>→</span></a>
</section>"""


# ================================================================ Agents
# The plugin's real skills (integrations/agent-plugin/skills).
AGENT_SKILLS = [("send", "send-email", "Templates, retries and idempotency keys, done right the first time"),  # Figma 760:404
                ("inbox", "inbox-triage", "Reads new threads, drafts replies, flags what needs a human"),
                ("users", "broadcasts", "Writes, segments and schedules a broadcast for your review"),
                ("globe", "domain-setup", "Adds a domain and configures DNS at your provider"),
                ("check", "deliverability-check", "Finds bounces, blocks and spam signals and explains why"),
                ("zap", "automations", "Builds an event-driven journey from a sentence")]

MCP_TABS = [
    ("Cursor", '// ~/.cursor/mcp.json\n{\n  "mcpServers": {\n    "delivrie": {\n      "url": "https://delivrie.io/api/mcp"\n    }\n  }\n}', "json"),
    ("Codex", '# ~/.codex/config.toml\n[mcp_servers.delivrie]\ncommand = "npx"\nargs = ["-y", "mcp-remote", "https://delivrie.io/api/mcp"]', "toml"),
    ("VS Code", '// .vscode/mcp.json\n{\n  "servers": {\n    "delivrie": {\n      "type": "http",\n      "url": "https://delivrie.io/api/mcp"\n    }\n  }\n}', "json"),
    ("Other", "# Any MCP client that supports remote servers\nURL     https://delivrie.io/api/mcp\nAuth    OAuth, or Authorization: Bearer dlv_your_key", "sh"),
]


def terminal():
    tool = lambda name, arg, out: (f'<div class="tool"><p class="th"><i>●</i><b>{E(name)}</b><span>{E(arg)}</span></p><p class="to">{E(out)}</p></div>')
    return f"""<div class="w-term" role="img" aria-label="A Claude Code session installing the Delivrie plugin and sending a welcome email">
  <div class="bar"><i></i><i></i><i></i><span class="sp"></span><span class="nm">haven-app — claude</span><span class="sp"></span></div>
  <div class="body">
    <p class="ln"><b>&gt;</b><span>/plugin install delivrie@delivrie</span></p>
    <p class="ln"><b class="g">✓</b><span>Installed delivrie · 15 skills · MCP server connected</span></p>
    <p class="ln"><b>&gt;</b><span>Send a welcome email when someone signs up. Use our brand colors and test it.</span></p>
    {tool("delivrie.create_template", '(alias: "welcome")', "Created draft “Welcome” with brand kit Haven")}
    {tool("Edit", "src/auth/signup.ts", "+ await delivrie.emails.send({ template: { id: 'welcome' }, to: user.email })")}
    {tool("delivrie.send_email", "(to: delivered@test.delivrie.io)", "Delivered in 412 ms · em_8Kq2…")}
    <p class="ln"><b class="dot">⏺</b><span>Done. The template is a draft. Want me to publish it so real sign-ups get it?</span></p>
  </div>
</div>"""


INSTANT_POINTS = ["A key per inbox, so each agent only sees its own mail",
                  "New mail as it arrives over a WebSocket, no public URL needed",
                  "Read it over IMAP and send over SMTP, like any mailbox",
                  "Allow and block lists, and pods to group inboxes per customer"]
INSTANT_TABS = [
    ("Node.js", """import { Delivrie } from 'delivrie';

const delivrie = new Delivrie(process.env.DELIVRIE_API_KEY);

const inbox = await delivrie.inboxes.create({
  username: 'acme-research',
  name: 'Research agent',
});
// inbox.address → 'acme-research@agents.delivrie.io'""", "js"),
    ("cURL", """curl -X POST https://delivrie.io/api/inboxes \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"username": "acme-research", "name": "Research agent"}'

# → {"address": "acme-research@agents.delivrie.io", ...}""", "sh"),
    ("IMAP", """import imaplib, os

m = imaplib.IMAP4_SSL("imap.delivrie.io")
m.login("acme-research@agents.delivrie.io", os.environ["DELIVRIE_INBOX_KEY"])
m.select("INBOX")
typ, ids = m.search(None, "UNSEEN")""", "py"),
]


def agents_body():
    steps = [("01", "Install the plugin", "Run /plugin install in Claude Code. Skills and the MCP server load together."),
             ("02", "Ask in plain words", "“Send a welcome email when someone signs up.” It writes the template and the code."),
             ("03", "Approve what matters", "Test sends go straight out. Real sends to many people wait for your OK.")]
    st = "".join(f'<div class="s"><span class="n">{n}</span><div><p class="t">{t}</p><p class="d">{E(d)}</p></div></div>' for n, t, d in steps)
    skills = "".join(f'<div class="w-skill"><div class="h">{icon(ic)}<span>{E(n)}</span></div><p>{E(d)}</p></div>' for ic, n, d in AGENT_SKILLS)
    hero = phero("Delivrie for Claude Code", "Give your coding agent<br class=w-d> an email address",
                 "Install the plugin once. Claude Code can then send, read and fix email for your app, and anything risky waits for you.",
                 install_pill(), (620, 490, 522))
    return hero + f"""
<section class="w-sec w-steps" id="how">
  <div class="l"><h2 class="w-h2">From install to first email in one chat</h2>{st}</div>
  {terminal()}
</section>
<section class="w-sec w-mcp w-instant" id="inboxes">
  <div class="l"><h2 class="w-h2">An inbox for every agent, in one call</h2>
    <p>Create an inbox and your agent gets its own address on agents.delivrie.io straight away. No domain, no DNS. Replies land in it, threaded, and it can send from it.</p>
    <ul class="w-ticks">{"".join(f"<li>{icon('check')}<span>{E(x)}</span></li>" for x in INSTANT_POINTS)}</ul>
    <a class="w-link" href="/docs/inbox#instant-addresses-for-agents">Inbox docs <span>→</span></a></div>
  {codebox(INSTANT_TABS)}
</section>
<section class="w-sec w-askills" id="skills">
  <h2 class="w-h2">Skills that know email</h2>
  <p class="w-sub">Each skill is a playbook Claude Code follows, so it does the job the way an email engineer would.</p>
  <div class="grid">{skills}</div>
</section>
<section class="w-sec w-mcp" id="mcp">
  <div class="l"><h2 class="w-h2">Using another agent? Connect over MCP</h2>
    <p>Cursor, Codex, VS Code and any MCP client get the same tools. Sign in once; scopes are yours to choose.</p>
    <a class="w-link" href="/docs/mcp">MCP docs <span>→</span></a></div>
  {codebox(MCP_TABS)}
</section>
{screening_section()}
<section class="w-sec w-ctrl" id="control">
  <h2 class="w-h2">You stay in control</h2>
  {cards([("key", "Scoped keys", "Each agent gets its own key, limited to the domains and actions you pick."),
          ("check", "Approvals", "Broadcasts to many people and new domains wait for a person to approve."),
          ("list", "Audit log", "Every email and change is tied to the agent that made it.")])}
</section>"""


# ================================================================ Emails
SEND_TABS = [
    ("Node.js", """import { Delivrie } from 'delivrie';

const delivrie = new Delivrie(process.env.DELIVRIE_API_KEY);

await delivrie.emails.send({
  from: 'Haven <orders@haven.app>',
  to: 'ada@northwind.io',
  template: {
    id: 'order-confirmation',
    variables: { order_id: 'KR-20931', total: '$84.00' },
  },
});""", "js"),
    ("Python", """from delivrie import Delivrie

client = Delivrie()  # reads DELIVRIE_API_KEY

client.emails.send(
    from_="Haven <orders@haven.app>",
    to="ada@northwind.io",
    template={
        "id": "order-confirmation",
        "variables": {"order_id": "KR-20931", "total": "$84.00"},
    },
)""", "py"),
    ("Go", """client := delivrie.New(os.Getenv("DELIVRIE_API_KEY"))

client.Emails.Send(ctx, &delivrie.SendEmailRequest{
	From: "Haven <orders@haven.app>",
	To:   []string{"ada@northwind.io"},
	Template: &delivrie.TemplateRef{ID: "order-confirmation",
		Variables: map[string]any{"order_id": "KR-20931", "total": "$84.00"}},
})""", "go"),
    ("PHP", """$delivrie = new \\Delivrie\\Delivrie(getenv('DELIVRIE_API_KEY'));

$delivrie->emails->send([
    'from' => 'Haven <orders@haven.app>',
    'to' => 'ada@northwind.io',
    'template' => [
        'id' => 'order-confirmation',
        'variables' => ['order_id' => 'KR-20931', 'total' => '$84.00'],
    ],
]);""", "php"),
    ("cURL", """curl https://delivrie.io/api/emails \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"from": "Haven <orders@haven.app>", "to": "ada@northwind.io",
       "template": {"id": "order-confirmation", "variables": {"order_id": "KR-20931", "total": "$84.00"}}}'""", "sh"),
]


def emails_body():
    btns = '<div class="cta"><a class="w-btn primary" href="/signup">Start for free</a><a class="w-btn secondary" href="/docs/send-email">Read the docs</a></div>'
    hero = phero("Emails", "Transactional email<br class=w-d> that just arrives",
                 "Sign-in codes, receipts and alerts from one API call, an SMTP relay, or your coding agent. Tracked from send to inbox.", btns, (580, 450, 482))
    tl = "".join(f'<p class="x"><i>●</i><span>{a}</span><span class="sp"></span><code>{b}</code></p>' for a, b in
                 [("Accepted", "10:02:11.204"), ("Delivered to gmail.com", "10:02:11.616"), ("Opened", "10:04:52")])
    preview = f"""<div class="w-mailprev" aria-label="The email as it arrives, with its delivery timeline">
  <div class="h"><span class="av">H</span><b>haven</b><span class="w-badge green"><i></i>Delivered</span></div>
  <p class="t">Thanks for your order!</p><p class="d">Order KR-20931 is confirmed. Total: $84.00.<br>We’ll email you again when it ships.</p>
  <span class="w-btn primary">Track your order</span><div class="tl">{tl}</div></div>"""
    # The design's figures (99.2% inbox rate, 2B emails a month) aren't measured yet, so these are product facts.
    stats = [("100", "emails in one batch request"), ("30 days", "of content and events kept"), (MCP_TOOLS, "MCP tools for agents"), ("8", "official SDKs")]
    st = "".join(f'<div class="s"><b>{a}</b><span>{b}</span></div>' for a, b in stats)
    return hero + f"""
<section class="w-sec w-send" id="send">
  <h2 class="w-h2">One call. Every language</h2>
  <div class="row">{codebox(SEND_TABS)}{preview}</div>
</section>
<section class="w-sec w-feat" id="features">
  <h2 class="w-h2">Everything a sending team needs</h2>
  {cards([("template", "Templates", "Design with variables and fallbacks. Publish versions; roll back in a click."),
          ("clock", "Scheduling", "Send later in plain words: “tomorrow at 9am in their time zone”."),
          ("layers", "Batch", "Up to 100 emails in one request, each with its own data."),
          ("key", "Idempotency", "Retries never send twice. Pass a key; we do the rest."),
          ("code", "Webhooks", "Delivered, bounced, opened and clicked, signed and replayable."),
          ("send", "SMTP relay", "Point any app at smtp.delivrie.io. Same logs, same guardrails.")])}
</section>
<section class="w-sec w-nums" id="numbers">
  <p class="w-eyebrow">On every plan</p>
  <div class="stats">{st}</div>
</section>"""
