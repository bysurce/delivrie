"""The agent plugin's skills: generated references, and publishing on the website.

1. Each skill gets the docs pages it relies on as reference files, copied from the built Markdown docs (docs-md/, made by
   build_docs.py, which runs first) into integrations/agent-plugin/skills/<name>/references/docs-<page>.md. They're
   regenerated on every build, so a skill's references never drift from the docs. Hand-written references (any other
   file in references/) are left alone.
2. Every skill is published at /skills/<name>/<file>, with /skills/index.json listing each skill's files and their
   SHA-256, plus a hash over all of them, so `delivrie skills status` can tell when an installed copy is out of date.
   `sha256` stays the hash of SKILL.md alone, which is what CLI 0.3.0 compares; 0.4.0+ compares every file.
"""
import glob
import hashlib
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "integrations", "agent-plugin", "skills")
OUT = os.path.join(ROOT, "skills")
DOCS = os.path.join(ROOT, "docs-md")
# The skills shown on the site, in this order; the rest follow alphabetically.
FIRST = ["delivrie", "send-email", "inbox-triage", "broadcasts", "domain-setup", "deliverability-check", "automations"]

LANGS = ["sdks", "python", "go", "php", "ruby", "java", "dotnet", "rust", "smtp", "nextjs", "express", "cloudflare-workers", "supabase", "vercel"]
# Docs pages each skill carries as references (docs-md/<page>.md).
REFERENCES = {
    "send-email": ["send-email", "errors", "idempotency", "limits", "test-mode", "email-status", "api-keys"] + LANGS,
    "email-webhooks": ["webhooks", "email-status", "errors"],
    "receive-email": ["receiving", "webhooks", "inbox", "imap", "live-events", "smtp"],
    "inbox-triage": ["inbox"],
    "broadcasts": ["broadcasts", "contacts", "templates"],
    "domain-setup": ["domains", "domain-not-verifying", "dmarc"],
    "deliverability-check": ["deliverability", "suppressions", "email-status", "dmarc", "domain-not-verifying", "errors"],
    "automations": ["automations", "templates", "contacts"],
    "email-templates": ["templates", "ai-writing"],
    "email-content": ["templates", "ai-writing"],
    "contacts-sync": ["contacts", "webhooks"],
    "email-best-practices": ["deliverability", "dmarc", "contacts", "api-keys", "suppressions"],
    "delivrie-cli": ["cli", "test-mode"],
    "migrate-from-resend": ["migrate-from-resend", "errors", "webhooks"],
    "delivrie": "all",
}
REFERENCES["inbox-triage"] += ["receiving", "webhooks", "ai-writing", "contacts", "imap", "live-events"]
REFERENCES["domain-setup"] += ["receiving", "deliverability", "test-mode", "dedicated-ips"]
REFERENCES["email-templates"] += ["send-email", "cli", "test-mode"]
REFERENCES["email-content"] += ["broadcasts"]
REFERENCES["email-webhooks"] += ["receiving", "inbox", "live-events"]


# API reference pages (docs-md/api/<page>.md) by area; each skill carries the areas whose endpoints it uses.
def api_area(page):
    for k, a in [("webhook-events", "webhooks"), ("calendar", "inbox"), ("invite", "inbox"), ("sub-account", "keys"), ("ai-", "ai"), ("thread", "inbox"), ("inbox", "inbox"), ("draft", "inbox"), ("pod", "inbox"), ("live-events", "inbox"),
                 ("received", "receiving"), ("forward", "receiving"), ("broadcast", "broadcasts"), ("segment", "segments"),
                 ("contact", "contacts"), ("topic", "contacts"), ("suppression", "suppressions"), ("template", "templates"),
                 ("email-content", "templates"), ("automation", "automations"), ("event", "events"), ("webhook", "webhooks"),
                 ("replay", "webhooks"), ("domain", "domains"), ("api-key", "keys"), ("audit", "logs"), ("log", "logs"),
                 ("metrics", "metrics"), ("usage", "usage"), ("sending", "sending"), ("held", "sending"),
                 ("attachment", "emails"), ("email", "emails"), ("batch", "emails"), ("share", "emails")]:
        if k in page:
            return a
    raise SystemExit(f"skills_publish: no area for API page {page}")


API_AREAS = {
    "send-email": ["emails", "domains", "keys", "sending", "usage", "logs", "templates"],
    "inbox-triage": ["inbox", "receiving", "ai", "suppressions", "contacts"],
    "broadcasts": ["broadcasts", "segments", "contacts", "templates", "ai", "domains"],
    "domain-setup": ["domains", "emails", "sending"],
    "deliverability-check": ["metrics", "emails", "suppressions", "sending", "domains", "logs", "broadcasts"],
    "automations": ["automations", "events", "templates", "contacts", "segments", "ai"],
    "email-templates": ["templates", "ai", "emails"],
    "email-content": ["templates", "broadcasts", "ai"],
    "contacts-sync": ["contacts", "segments", "webhooks", "events", "suppressions"],
    "email-best-practices": ["suppressions", "contacts", "segments", "keys", "domains", "sending"],
    "delivrie-cli": ["emails", "domains", "keys", "webhooks", "templates", "contacts", "suppressions", "logs", "usage"],
    "receive-email": ["receiving", "inbox", "webhooks", "emails", "domains"],
    "email-webhooks": ["webhooks", "events", "emails", "receiving", "domains"],
    "migrate-from-resend": ["emails", "domains", "keys", "webhooks", "contacts", "segments", "broadcasts", "templates", "suppressions"],
    "delivrie": "all",
}


def front(md):
    m = re.match(r"---\n(.*?)\n---\n", md, re.S)
    meta = {}
    for line in (m.group(1).splitlines() if m else []):
        k, _, v = line.partition(":")
        meta[k.strip()] = v.strip()
    return meta


def references():
    head = lambda url: f"<!-- Generated from {url} by tools/skills_publish.py. Edit the docs, not this file. -->\n"
    all_docs = sorted(f[:-3] for f in os.listdir(DOCS) if f.endswith(".md"))
    all_api = sorted(f[:-3] for f in os.listdir(os.path.join(DOCS, "api")) if f.endswith(".md"))
    for name in set(REFERENCES) | set(API_AREAS):
        ref = os.path.join(SRC, name, "references")
        os.makedirs(ref, exist_ok=True)
        for old in glob.glob(os.path.join(ref, "docs-*.md")) + glob.glob(os.path.join(ref, "api-*.md")):
            os.remove(old)
        pages = all_docs if REFERENCES.get(name) == "all" else REFERENCES.get(name, [])
        for page in dict.fromkeys(pages):
            src = os.path.join(DOCS, f"{page}.md")
            if not os.path.exists(src):
                raise SystemExit(f"skills_publish: {name} references docs page {page}, which doesn't exist")
            open(os.path.join(ref, f"docs-{page}.md"), "w").write(head(f"https://delivrie.io/docs/{page}") + open(src).read())
        areas = API_AREAS.get(name, [])
        for page in all_api:
            if areas == "all" or api_area(page) in areas:
                src = os.path.join(DOCS, "api", f"{page}.md")
                open(os.path.join(ref, f"api-{page}.md"), "w").write(head(f"https://delivrie.io/docs/api/{page}") + open(src).read())


def skill_files(name):
    base = os.path.join(SRC, name)
    files = []
    for dirpath, _, names in os.walk(base):
        for f in names:
            if f.startswith("."):
                continue
            files.append(os.path.relpath(os.path.join(dirpath, f), base).replace(os.sep, "/"))
    return sorted(files, key=lambda p: (p != "SKILL.md", p))


def combined(entries):
    return hashlib.sha256("".join(f"{e['path']}:{e['sha256']}\n" for e in entries).encode()).hexdigest()


def write():
    references()
    plugin = json.load(open(os.path.join(ROOT, "integrations", "agent-plugin", ".claude-plugin", "plugin.json")))
    names = sorted(d for d in os.listdir(SRC) if os.path.isfile(os.path.join(SRC, d, "SKILL.md")))
    names = [n for n in FIRST if n in names] + [n for n in names if n not in FIRST]
    shutil.rmtree(OUT, ignore_errors=True)
    skills = []
    for n in names:
        entries = []
        for rel in skill_files(n):
            raw = open(os.path.join(SRC, n, rel), "rb").read()
            dest = os.path.join(OUT, n, rel)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            open(dest, "wb").write(raw)
            entries.append({"path": rel, "sha256": hashlib.sha256(raw).hexdigest(), "url": f"https://delivrie.io/skills/{n}/{rel}"})
        meta = front(open(os.path.join(SRC, n, "SKILL.md")).read())
        skills.append({"name": n, "description": meta.get("description", ""), "version": meta.get("version", plugin["version"]),
                       "sha256": entries[0]["sha256"], "bundle_sha256": combined(entries), "url": f"https://delivrie.io/skills/{n}/SKILL.md", "files": entries})
    index = {"object": "skills", "version": plugin["version"], "plugin": "delivrie", "install": "npx delivrie-cli init",
             "marketplace": "bysurce/delivrie", "skills": skills}
    open(os.path.join(OUT, "index.json"), "w").write(json.dumps(index, indent=2) + "\n")
    return skills
