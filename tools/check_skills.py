"""Checks the agent plugin's skills, so a skill can't point an agent at something that doesn't exist.

For every skill in integrations/agent-plugin/skills:
  - frontmatter has name (= folder), description (under 1,024 characters) and version;
  - every MCP tool it names in backticks (`list_domains`) exists in supabase/functions/delivrie/mcp.ts;
  - every `references/...` file it mentions exists;
  - every "<name> skill" it mentions is a real skill;
  - every CLI command it shows (`delivrie <command>`) is a real CLI command.
And integrations/agent-plugin/evals/evals.json has at least two scenarios per skill, each naming real tools.
Runs from build_web.py; exits non-zero with a list of problems.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILLS = os.path.join(ROOT, "integrations", "agent-plugin", "skills")
EVALS = os.path.join(ROOT, "integrations", "agent-plugin", "evals", "evals.json")

TOOLS = set(re.findall(r'^  T\("([a-z_]+)"', open(os.path.join(ROOT, "supabase", "functions", "delivrie", "mcp.ts")).read(), re.M))
CLI_SRC = open(os.path.join(ROOT, "sdk", "cli", "src", "cli.ts")).read()
CLI_CMDS = set(re.findall(r'case "([a-z]+)":', CLI_SRC)) | {"help"}
# snake_case words in backticks that aren't tools: fields, statuses, error names and the like.
NOT_TOOLS = re.compile(r"^(?:[a-z]+_(?:id|ids|at|url|to|name|key|limit|rule|domains|mode|subdomain|addresses|enabled|tracking|path|text|html|data|status|reply|over|of|plan|source|users|marketing|email|emails|count|reason|types|type|scope|secret|events|recipients|label|labels|token|value|contacts|segment|topic|period|from|day|month)|"
                       r"\w+_(?:error|exceeded|reached|required|expired|key|paused|held|scope|exists|in_use|found|configured|unavailable|draft_email)|"
                       r"daily_quota_exceeded|monthly_quota_exceeded|sending_paused|sending_held|not_started|temporary_failure|needs_reply|"
                       r"delivery_delayed|full_access|sending_access|last_event|first_name|last_name|signed_up_at|consent_source|consent_at|"
                       r"preview_text|return_path|open_tracking|click_tracking|signing_secret|application_error|network_error|status_code|"
                       r"user_id|email_id|webhook_id|thread_id|inbox_id|download_url|idempotency_key|api_token|approval_over|recipient_rule|"
                       r"recipient_domains|expires_at|daily_limit|monthly_limit|trial_ends_at|cart_url|item_count|app_url|order_id|reset_url|"
                       r"unsubscribe_url|plan_url|ai_unavailable|ai_limit_reached|ai_error|insufficient_scope|restricted_api_key|"
                       r"approval_required|domain_managed|plan_required|plan_limit_reached|address_taken|inbox_deactivated|recipient_not_allowed|pod_not_empty|send_rules|receive_rules|spending_cap_reached|key_limit_reached|rate_limit_exceeded|"
                       r"missing_api_key|invalid_api_key|api_key_expired|validation_error|contact_limit_reached|sending_not_configured|domain_exists|domain_in_use|"
                       r"invalid_from_address|not_found|email_bounced|send_holding_reply|create_ticket|add_label|add_note|draft_reply|"
                       r"verify_webhook|send_email_request|receiving_forward_to|receiving_enabled|receiving_subdomain|receiving_mode|"
                       r"receiving_addresses|segment_id|topic_id|template_id|domain_id|scheduled_at|reply_to|status_code|"
                       r"__version__)$")


def frontmatter(text):
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    out = {}
    for line in (m.group(1).splitlines() if m else []):
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip()
    return out


def check():
    problems = []
    names = sorted(d for d in os.listdir(SKILLS) if os.path.isfile(os.path.join(SKILLS, d, "SKILL.md")))
    for name in names:
        base = os.path.join(SKILLS, name)
        skill = open(os.path.join(base, "SKILL.md")).read()
        fm = frontmatter(skill)
        if fm.get("name") != name:
            problems.append(f"{name}: frontmatter name is {fm.get('name')!r}")
        if not fm.get("description") or len(fm["description"]) > 1024:
            problems.append(f"{name}: description missing or over 1,024 characters")
        if not fm.get("version"):
            problems.append(f"{name}: no version in frontmatter")
        # Hand-written files only: generated docs references describe the API, not tools.
        texts = [("SKILL.md", skill)] + [(f"references/{f}", open(os.path.join(base, "references", f)).read())
                                          for f in sorted(os.listdir(os.path.join(base, "references")))
                                          if os.path.isdir(os.path.join(base, "references")) and not f.startswith(("docs-", "api-"))] \
            if os.path.isdir(os.path.join(base, "references")) else [("SKILL.md", skill)]
        for where, text in texts:
            for tok in set(re.findall(r"`([a-z]+(?:_[a-z]+)+)`", text)):
                if tok not in TOOLS and not NOT_TOOLS.match(tok):
                    problems.append(f"{name}/{where}: `{tok}` isn't an MCP tool (add it to NOT_TOOLS if it's a field name)")
            for ref in set(re.findall(r"references/([A-Za-z0-9_<>.-]+\.md)", text)):
                if "<" in ref:
                    continue
                if not os.path.exists(os.path.join(base, "references", ref)):
                    problems.append(f"{name}/{where}: references/{ref} doesn't exist")
            for ref in set(re.findall(r"`((?:docs|api)-[a-z0-9-]+)`", text)):
                if not os.path.exists(os.path.join(base, "references", ref + ".md")):
                    problems.append(f"{name}/{where}: `{ref}` isn't in this skill's references")
            for other in set(re.findall(r"\b([a-z]+(?:-[a-z]+)+) skill\b", text)):
                if other not in names:
                    problems.append(f"{name}/{where}: mentions the {other} skill, which doesn't exist")
            for cmd in set(re.findall(r"(?:^|`|\$ |npx (?:-y )?|&& |\| )delivrie(?:-cli)? ([a-z]+)\b", text, re.M)):
                if cmd not in CLI_CMDS and cmd not in {"skills", "init"}:
                    problems.append(f"{name}/{where}: `delivrie {cmd}` isn't a CLI command")
    if not os.path.exists(EVALS):
        problems.append("evals/evals.json is missing")
    else:
        evals = json.load(open(EVALS))
        per = {}
        for e in evals["scenarios"]:
            per[e["skill"]] = per.get(e["skill"], 0) + 1
            if e["skill"] not in names:
                problems.append(f"eval {e['id']}: unknown skill {e['skill']}")
            for t in e.get("expect_tools", []) + e.get("forbid_tools", []):
                if t not in TOOLS:
                    problems.append(f"eval {e['id']}: {t} isn't an MCP tool")
        for n in names:
            if per.get(n, 0) < 2:
                problems.append(f"evals: {n} has {per.get(n, 0)} scenarios (want at least 2)")
    return problems


if __name__ == "__main__":
    p = check()
    for x in p:
        print("check_skills:", x)
    sys.exit(1 if p else 0)
