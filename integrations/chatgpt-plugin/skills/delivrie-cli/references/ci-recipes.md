# CLI recipes for CI and scripts

All recipes read `DELIVRIE_API_KEY` from the CI's secrets. Use `npx -y delivrie-cli` (no install step) or install once
with `npm i -g delivrie-cli`.

## GitHub Actions: publish templates when `emails/` changes

```yaml
name: Email templates
on:
  push: { branches: [main], paths: ["emails/**"] }
jobs:
  publish:
    runs-on: ubuntu-latest
    environment: production            # require approval for production secrets if the team wants it
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - name: Publish
        env: { DELIVRIE_API_KEY: "${{ secrets.DELIVRIE_API_KEY }}" }
        run: |
          set -euo pipefail
          for f in emails/*.html; do
            alias=$(basename "$f" .html)
            if npx -y delivrie-cli templates get "$alias" --json >/dev/null 2>&1; then
              npx -y delivrie-cli templates update "$alias" --html-file "$f"
            else
              npx -y delivrie-cli templates import "$f"
            fi
            npx -y delivrie-cli templates publish "$alias"
          done
```

## Post-deploy smoke test

```yaml
      - name: Email smoke test
        env: { DELIVRIE_API_KEY: "${{ secrets.DELIVRIE_SENDING_KEY }}" }    # sending-only key
        run: |
          set -euo pipefail
          id=$(npx -y delivrie-cli send -f "Acme <hello@mail.acme.com>" -t delivered@test.delivrie.io \
                -s "Deploy ${GITHUB_SHA::7}" --text "Smoke test" -q --idempotency-key "smoke-${GITHUB_SHA}")
          for i in $(seq 1 12); do
            s=$(npx -y delivrie-cli emails get "$id" --json | jq -r .last_event)
            [ "$s" = "delivered" ] && exit 0
            sleep 5
          done
          echo "Smoke test email ended as: $s"; exit 1
```

`emails get` needs a key that can read emails; if the job only has a sending key, check the result in a separate job
with a read-capable key, or drop the polling.

## Domain health check (scheduled)

```yaml
on: { schedule: [{ cron: "17 6 * * 1" }] }    # Mondays
jobs:
  domains:
    runs-on: ubuntu-latest
    steps:
      - env: { DELIVRIE_API_KEY: "${{ secrets.DELIVRIE_API_KEY }}" }
        run: |
          npx -y delivrie-cli domains list --json \
            | jq -e '[.data[] | select(.status != "verified")] | length == 0' \
            || { echo "A sending domain isn't verified"; exit 1; }
```

## Keep agent skills current in a repo

```yaml
on: { schedule: [{ cron: "41 7 * * 1" }], workflow_dispatch: {} }
jobs:
  skills:
    runs-on: ubuntu-latest
    permissions: { contents: write, pull-requests: write }
    steps:
      - uses: actions/checkout@v4
      - run: npx -y delivrie-cli skills update
      - uses: peter-evans/create-pull-request@v6
        with: { title: "Update Delivrie agent skills", branch: delivrie-skills, commit-message: "Update Delivrie agent skills" }
```

`skills update` keeps skills you've edited; the PR shows what changed. No API key needed.

## GitLab CI

```yaml
email-templates:
  image: node:22
  rules: [{ if: '$CI_COMMIT_BRANCH == "main"', changes: ["emails/**/*"] }]
  script:
    - for f in emails/*.html; do a=$(basename "$f" .html); npx -y delivrie-cli templates update "$a" --html-file "$f" || npx -y delivrie-cli templates import "$f"; npx -y delivrie-cli templates publish "$a"; done
  variables: { DELIVRIE_API_KEY: $DELIVRIE_API_KEY }
```

## Shell helpers

```bash
# Who am I using, and how much have we sent?
delivrie whoami && delivrie usage

# The last 20 emails that bounced
delivrie emails list --limit 100 --json | jq -r '.data[] | select(.last_event=="bounced") | [.id, (.to|join(",")), .subject] | @tsv' | head -20

# Add a webhook for bounces and complaints
delivrie webhooks create https://acme.com/api/webhooks/delivrie --events email.bounced,email.complained
```
