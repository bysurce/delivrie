---
name: delivrie-cli
description: Use the Delivrie command-line tool in a terminal, scripts and CI/CD - send test emails, check deliveries, verify domains, sync templates from the repo on deploy, manage keys and webhooks, and keep agent skills current. Use when the user wants to do something with Delivrie from the shell or automate it in a pipeline.
license: MIT
version: 1.3.0
---
# The Delivrie CLI

Docs: https://delivrie.io/docs/cli.md. Install: `npm install -g delivrie-cli` (or `npx delivrie-cli <command>`). Node 18+.

## References

| File | When |
| --- | --- |
| `references/docs-cli.md` | Every command and option |
| `references/docs-test-mode.md` | Test addresses and how they behave |
| `references/ci-recipes.md` | GitHub Actions, GitLab CI and shell recipes: template sync, smoke tests, domain checks, skills updates |

## Sign in

- Locally: `delivrie login` (asks for the key; it's saved to `~/.config/delivrie/config.json`, readable only by the user). `delivrie whoami` shows which key and plan are in use.
- In CI and scripts: set `DELIVRIE_API_KEY` as a secret. It always wins over a saved key. Never echo it or pass it on the command line in logs.
- Use a **sending-only** key (`delivrie keys create ci --sending`) where the job only sends; it can't change domains, keys or webhooks.

## Everyday commands

| Task | Command |
| --- | --- |
| Send a test | `delivrie send -f "Acme <hi@mail.acme.com>" -t delivered@test.delivrie.io -s "Test" --text "It works"` |
| Send a template | `delivrie send -t ada@example.com --template welcome --var first_name=Ada` |
| What happened to it | `delivrie emails get <id>` (events), `delivrie emails list` |
| Domains | `delivrie domains add mail.acme.com`, `domains get mail.acme.com` (DNS records), `domains verify mail.acme.com` |
| Webhooks | `delivrie webhooks create https://acme.com/api/webhooks/delivrie --events email.delivered,email.bounced`, `webhooks test <id>` |
| Templates | `delivrie templates import emails/welcome.html --publish`, `templates update`, `templates publish` |
| Contacts | `delivrie contacts add ada@example.com --first-name Ada`, `contacts get`, `suppressions list` |
| Usage | `delivrie usage` |
| Agent skills | `delivrie init` (install into `.claude/skills/`), `delivrie skills status`, `delivrie skills update` |

`delivrie <command> --help` lists every option.

## Scripting

- `--json` on any command prints the raw API response; `-q` on `send` prints only the id.
- Exit codes: `0` ok, `1` the API returned an error, `2` the command was used wrongly.
- Destructive commands ask for confirmation; add `--yes` only in scripts that really mean it.
- `send` adds an idempotency key automatically; pass `--idempotency-key` derived from the job (e.g. the commit SHA) so a re-run doesn't send twice.

```bash
id=$(delivrie send -f hi@mail.acme.com -t delivered@test.delivrie.io -s "Smoke test $GITHUB_SHA" --text ok -q --idempotency-key "smoke-$GITHUB_SHA")
sleep 5
status=$(delivrie emails get "$id" --json | jq -r .last_event)
[ "$status" = "delivered" ] || { echo "Email smoke test: $status"; exit 1; }
```

## CI: publish templates on deploy

```yaml
# .github/workflows/email-templates.yml
on: { push: { branches: [main], paths: ["emails/**"] } }
jobs:
  templates:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: |
          for f in emails/*.html; do
            alias=$(basename "$f" .html)
            npx -y delivrie-cli templates update "$alias" --html-file "$f" \
              || npx -y delivrie-cli templates import "$f"
            npx -y delivrie-cli templates publish "$alias"
          done
        env: { DELIVRIE_API_KEY: "${{ secrets.DELIVRIE_API_KEY }}" }
```

This key needs full access (templates), so keep it in the repo's secrets and limit who can edit workflows.

## Rules

- Send real emails only when the user asked; otherwise use the test addresses.
- Don't delete domains, keys or webhooks without the user's explicit go-ahead in this conversation.
- New API keys are shown once: tell the user to store it in their secret manager, and don't print it into logs or commit it.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| `delivrie login` in CI | Set `DELIVRIE_API_KEY` as a secret |
| Passing the key with `--api-key` in logged commands | Environment variable |
| Full-access key in a job that only sends | `keys create … --sending` |
| `--yes` on deletes in scripts that don't need them | Leave confirmation on |
| A smoke test that emails real people | `delivered@test.delivrie.io` |
| Re-running a job sends the email again | `--idempotency-key` from the commit or job id |
| Parsing human output with grep | `--json` and `jq` |
| Forgetting `templates publish` after `update` | Publish, or `import --publish` |
