#!/usr/bin/env python3
"""Builds the docs guide data from content/docs/*.md.

Each guide is a Markdown file with a small front matter block:

    ---
    title: Quickstart
    group: Get started
    order: 2
    description: One sentence for search results and llms.txt.
    ---

Writes app/js/lib/docs.js (used by the docs site) and an identical copy at
supabase/functions/delivrie/docs.js (used by "Ask Delivrie" and GET /api/docs).
Run by tools/build_seo.py, or on its own: python3 tools/build_docs.py
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "content", "docs")
GROUP_ORDER = ["Get started", "SDKs and frameworks", "Integrations", "Sending", "Receiving", "Platform", "Help"]

SEARCH = r'''
export function searchDocs(q, n = 3) {
  const words = String(q || "").toLowerCase().match(/[a-z0-9_]+/g) || [];
  const stop = new Set(["the", "a", "an", "is", "my", "i", "how", "do", "to", "of", "and", "or", "what", "why", "can", "in", "for", "on", "with", "it", "does", "are"]);
  const terms = words.filter((w) => !stop.has(w) && w.length > 1);
  return DOCS.map((d) => {
    const t = d.title.toLowerCase(), b = d.body.toLowerCase();
    let score = 0;
    for (const w of terms) {
      if (t.includes(w)) score += 4;
      const hits = b.split(w).length - 1;
      score += Math.min(hits, 5);
      if (w.endsWith("s") && b.includes(w.slice(0, -1))) score += 1;
    }
    return { doc: d, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n).map((x) => x.doc);
}
'''


def parse(path):
    raw = open(path, encoding="utf-8").read()
    m = re.match(r"^---\n(.*?)\n---\n", raw, re.S)
    if not m:
        sys.exit(f"{path}: missing front matter")
    meta = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        meta[k.strip()] = v.strip()
    for k in ("title", "group", "order", "description"):
        if not meta.get(k):
            sys.exit(f"{path}: front matter needs {k}")
    if meta["group"] not in GROUP_ORDER:
        sys.exit(f"{path}: unknown group {meta['group']!r}")
    return {
        "id": os.path.splitext(os.path.basename(path))[0],
        "title": meta["title"],
        "group": meta["group"],
        "order": float(meta["order"]),
        "description": meta["description"],
        "body": raw[m.end():].strip() + "\n",
    }


SKILLS_SRC = os.path.join(ROOT, "integrations", "agent-plugin", "skills")
SKILLS_FIRST = ["delivrie", "send-email", "inbox-triage", "receive-email", "broadcasts", "domain-setup", "deliverability-check", "automations"]


def skills_page():
    """Writes content/docs/skills.md (generated: edit the skills, not that file) from the skills themselves (frontmatter, references, eval prompts), so the docs
    always match what `npx delivrie-cli init` installs."""
    if not os.path.isdir(SKILLS_SRC):
        return
    names = sorted(d for d in os.listdir(SKILLS_SRC) if os.path.isfile(os.path.join(SKILLS_SRC, d, "SKILL.md")))
    names = [n for n in SKILLS_FIRST if n in names] + [n for n in names if n not in SKILLS_FIRST]
    evals = {}
    try:
        for e in json.load(open(os.path.join(ROOT, "integrations", "agent-plugin", "evals", "evals.json")))["scenarios"]:
            evals.setdefault(e["skill"], []).append(e["prompt"])
    except Exception:
        pass
    plugin = json.load(open(os.path.join(ROOT, "integrations", "agent-plugin", ".claude-plugin", "plugin.json")))
    rows, sections, total = [], [], 0
    for n in names:
        raw = open(os.path.join(SKILLS_SRC, n, "SKILL.md")).read()
        m = re.match(r"---\n(.*?)\n---\n", raw, re.S)
        meta = dict((k.strip(), v.strip()) for k, _, v in (l.partition(":") for l in (m.group(1).splitlines() if m else [])))
        desc = meta.get("description", "")
        refdir = os.path.join(SKILLS_SRC, n, "references")
        refs = sorted(os.listdir(refdir)) if os.path.isdir(refdir) else []
        guides = [r for r in refs if r.startswith("docs-")]
        api = [r for r in refs if r.startswith("api-")]
        own = [r for r in refs if not r.startswith(("docs-", "api-"))]
        files = 1 + len(refs)
        total += files
        what = desc.split(". Use ")[0].split(" Use when")[0].rstrip(".")
        when = (desc.split("Use when", 1)[1] if "Use when" in desc else desc.split(". Use ", 1)[1] if ". Use " in desc else "").strip().rstrip(".")
        headings = [h for h in re.findall(r"^## (.+)$", raw, re.M) if h not in ("References", "Common mistakes", "Requirements")]
        rows.append(f"| [`{n}`](#{n}) | {what} | {files} |")
        sec = [f"### {n}", "", what + ".", ""]
        if when:
            sec += [f"**Use it when** {when[0].lower() + when[1:] if when[:2] != 'th' else when}.", ""]
        if headings:
            sec += ["**What it walks through:** " + ", ".join(headings[:8]) + ".", ""]
        inside = []
        if own:
            inside.append(f"{len(own)} hand-written guide{'s' if len(own) != 1 else ''} (" + ", ".join(f"`{x[:-3]}`" for x in own[:6]) + (", …" if len(own) > 6 else "") + ")")
        if guides:
            inside.append(f"{len(guides)} docs page{'s' if len(guides) != 1 else ''}")
        if api:
            inside.append(f"{len(api)} API endpoint reference{'s' if len(api) != 1 else ''}")
        if inside:
            sec += ["**Inside:** `SKILL.md`, plus " + ", ".join(inside) + ".", ""]
        ex = evals.get(n, [])[:2]
        if ex:
            sec += ["**Try asking:**", ""] + [f"- \"{p}\"" for p in ex] + [""]
        sec += [f"Read it: [SKILL.md](https://delivrie.io/skills/{n}/SKILL.md)", ""]
        sections.append("\n".join(sec))
    body = f"""---
title: Agent skills
group: Integrations
order: 1.5
description: {len(names)} skills that teach Claude Code, Cursor, Codex and other agents to do email work the way an email engineer would, with {total} reference files. What each one does and how to install them.
---
Skills are playbooks your coding agent follows: when you ask it to add password-reset emails, set up a domain or answer the support inbox, it loads the matching skill and does the job the way an email engineer would, with the right SDK, safe retries, consent rules and checks at the end. Each skill carries the docs pages and API references it needs, so the agent doesn't guess fields or invent endpoints.

There are **{len(names)} skills** with **{total} files** in all (version {plugin.get("version", "")}). They work best with the [MCP server](/docs/mcp) connected, so the agent can also act on your account: send a test, check a domain, read logs.

## Install

**Claude Code, Cursor or Codex:** install the Delivrie plugin, which brings the skills and the MCP server together. See [Claude Code, Cursor and Codex](/docs/agent-plugins).

**Any agent, with the [CLI](/docs/cli):**

```bash
npx delivrie-cli init            # installs every skill into .claude/skills/ (--dir for another folder)
npx delivrie-cli skills list     # what's installed
npx delivrie-cli skills status   # up to date, update available, or edited by you
npx delivrie-cli skills update   # refreshes them, leaving ones you've edited alone (--force to replace)
```

**By hand:** every skill is published at `https://delivrie.io/skills/<name>/SKILL.md`, with its files listed in [skills/index.json](https://delivrie.io/skills/index.json) (with SHA-256 hashes).

## All skills

| Skill | What it does | Files |
| --- | --- | --- |
{chr(10).join(rows)}

Not sure which one? The `delivrie` skill knows the whole platform and points the agent at the right specialist.

## What each skill does

{chr(10).join(sections)}
## How they're checked

Every build checks that each skill names only real MCP tools, real CLI commands and reference files that exist. Each skill also has test scenarios (prompts with what a good answer must do and which tools it may and may not call), in [evals.json](https://github.com/bysurce/delivrie/blob/main/integrations/agent-plugin/evals/evals.json). The prompts above come from those scenarios.

## Ask about a skill

Ask the docs AI (the **Ask AI** button at the top of the docs), or open a skill's `SKILL.md` and read it: they're plain Markdown, written for people as much as for agents.
"""
    open(os.path.join(SRC, "skills.md"), "w").write(body)


def load():
    skills_page()
    docs = [parse(os.path.join(SRC, f)) for f in sorted(os.listdir(SRC)) if f.endswith(".md")]
    docs.sort(key=lambda d: (GROUP_ORDER.index(d["group"]), d["order"], d["title"]))
    ids = [d["id"] for d in docs]
    if len(ids) != len(set(ids)):
        sys.exit("duplicate guide ids")
    # Every internal /docs/<id> link must point at a guide, the API reference, the MCP page or the changelog.
    known = set(ids) | {"api", "mcp", "changelog"}
    for d in docs:
        for target in re.findall(r"\]\(/docs/([a-z0-9-]+)", d["body"]):
            if target not in known:
                sys.exit(f"{d['id']}.md links to /docs/{target}, which doesn't exist")
    return docs


def build():
    docs = load()
    groups = []
    for g in GROUP_ORDER:
        items = [[d["id"], d["title"]] for d in docs if d["group"] == g]
        if items:
            groups.append([g, items])
    out = [d.copy() for d in docs]
    for d in out:
        d.pop("order")
    js = ("// Generated by tools/build_docs.py from content/docs/*.md. Edit the Markdown, not this file.\n"
          "// Used by the docs site, and by \"Ask Delivrie\" and GET /api/docs on the server.\n"
          f"export const GROUPS = {json.dumps(groups, ensure_ascii=False)};\n"
          f"export const DOCS = {json.dumps(out, ensure_ascii=False, indent=1)};\n" + SEARCH)
    for rel in ("app/js/lib/docs.js", "supabase/functions/delivrie/docs.js"):
        with open(os.path.join(ROOT, rel), "w", encoding="utf-8") as f:
            f.write(js)
    # The email renderer is shared by the dashboard and the server: keep the server copy in step.
    with open(os.path.join(ROOT, "app/js/lib/blocks.js"), encoding="utf-8") as f:
        blocks = f.read()
    with open(os.path.join(ROOT, "supabase/functions/delivrie/blocks.js"), "w", encoding="utf-8") as f:
        f.write(blocks)
    return docs


if __name__ == "__main__":
    print(f"built {len(build())} guides")
