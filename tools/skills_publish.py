"""Publishes the agent plugin's skills on the website, for `delivrie init` and `delivrie skills status|update`.

integrations/agent-plugin/skills/<name>/SKILL.md → skills/<name>/SKILL.md, plus skills/index.json listing each skill with
its description and the SHA-256 of its content, so the CLI can tell when an installed copy is out of date.
"""
import hashlib
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "integrations", "agent-plugin", "skills")
OUT = os.path.join(ROOT, "skills")
# The skills shown on the site, in this order; the rest follow alphabetically.
FIRST = ["send-email", "inbox-triage", "broadcasts", "domain-setup", "deliverability-check", "automations"]


def front(md):
    m = re.match(r"---\n(.*?)\n---\n", md, re.S)
    meta = {}
    for line in (m.group(1).splitlines() if m else []):
        k, _, v = line.partition(":")
        meta[k.strip()] = v.strip()
    return meta


def write():
    plugin = json.load(open(os.path.join(ROOT, "integrations", "agent-plugin", ".claude-plugin", "plugin.json")))
    names = sorted(d for d in os.listdir(SRC) if os.path.isfile(os.path.join(SRC, d, "SKILL.md")))
    names = [n for n in FIRST if n in names] + [n for n in names if n not in FIRST]
    shutil.rmtree(OUT, ignore_errors=True)
    skills = []
    for n in names:
        raw = open(os.path.join(SRC, n, "SKILL.md"), "rb").read()
        meta = front(raw.decode())
        os.makedirs(os.path.join(OUT, n))
        open(os.path.join(OUT, n, "SKILL.md"), "wb").write(raw)
        skills.append({"name": n, "description": meta.get("description", ""), "sha256": hashlib.sha256(raw).hexdigest(),
                       "url": f"https://delivrie.io/skills/{n}/SKILL.md", "files": ["SKILL.md"]})
    index = {"object": "skills", "version": plugin["version"], "plugin": "delivrie", "install": "npx delivrie-cli init",
             "marketplace": "bysurce/delivrie", "skills": skills}
    open(os.path.join(OUT, "index.json"), "w").write(json.dumps(index, indent=2) + "\n")
    return skills
