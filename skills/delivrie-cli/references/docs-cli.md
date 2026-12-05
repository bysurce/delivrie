<!-- Generated from https://delivrie.io/docs/cli by tools/skills_publish.py. Edit the docs page, not this file. -->
# CLI

The Delivrie command-line tool: send email, check deliveries, add domains and manage keys, webhooks and templates from your terminal or CI.

The CLI sends email and manages your account from the terminal. It has no dependencies and needs Node.js 18 or later.

```bash
npm install -g delivrie-cli    # or put npx delivrie-cli in front of any command
delivrie login                 # paste an API key from Dashboard → API keys
```

## Send an email

```bash
delivrie send -f "Acme <hello@mail.acme.com>" -t ada@example.com -s "Hello" --text "It works"
```

The body can come from a file or from another command:

```bash
delivrie send -f hello@mail.acme.com -t ada@example.com -s "Welcome" --html-file welcome.html
cat welcome.html | delivrie send -f hello@mail.acme.com -t ada@example.com -s "Welcome" --html-file -
```

More options: `--cc`, `--bcc` and `--reply-to` (repeatable), `--template welcome --var name=Ada` to send a [template](/docs/templates), `--attach invoice.pdf`, `--tag kind=receipt`, `--header "X-Entity-Ref: 42"` and `--schedule "tomorrow at 9am"`. Every send carries an [idempotency key](/docs/idempotency), so a retried command never sends twice.

## Check what happened

```bash
delivrie emails list
delivrie emails get em_8f2k1q0a        # status and every event
delivrie emails cancel em_8f2k1q0a     # a scheduled email
```

## Domains, keys and webhooks

```bash
delivrie domains add mail.acme.com     # prints the DNS records to add
delivrie domains verify mail.acme.com  # check DNS now
delivrie keys create "CI" --sending    # a sending-only key, shown once
delivrie webhooks create https://acme.com/hooks --events email.delivered,email.bounced
delivrie webhooks test wh_123
```

Domains take a name or an id. Run `delivrie --help` for every command: `contacts`, `suppressions`, `logs` and `usage` too.

## Templates

Keep your email HTML in your repo and push it to Delivrie. `import` keeps the code exactly as written, names the template from its `<title>` (or the file name), uses the file name as the alias, and lists every `{{variable}}` it finds:

```bash
delivrie templates import emails/order-shipped.html --publish
delivrie templates update order-shipped --html-file emails/order-shipped.html
delivrie templates publish order-shipped
delivrie send -f orders@mail.acme.com -t ada@example.com --template order-shipped --var order_id=1042
```

Changes stay a draft until you publish, so code sending with the alias keeps the published version. `import` warns when the HTML links an external stylesheet or is over Gmail's 102 KB cut-off. `templates create --name` makes one without a file, and `templates delete` removes one.

## Agent skills

Give your coding agent Delivrie's skills (send-email, inbox-triage, broadcasts, domain-setup, deliverability-check, automations and more) without installing the plugin:

```bash
delivrie init                 # installs them into .claude/skills/ (or --dir <folder>)
delivrie skills status        # up to date, update available, edited by you, or not installed
delivrie skills update        # refresh; skills you've edited are kept unless you add --force
delivrie skills list          # everything that's published
```

No API key is needed. See [Claude Code, Cursor and Codex](/docs/agent-plugins) for what each skill does.

## Scripts and CI

Add `--json` to any command for the raw API response, and `-q` to `send` to print only the email id:

```bash
id=$(delivrie send -f hello@mail.acme.com -t ada@example.com -s Hi --text Hi -q)
delivrie emails get "$id" --json | jq -r .last_event
```

In CI, set `DELIVRIE_API_KEY` instead of running `login`; it always wins over a saved key. Deleting asks for confirmation; `--yes` skips it in scripts. Exit codes: `0` success, `1` the API returned an error, `2` the command was used wrongly.

`delivrie login` keeps the key in `~/.config/delivrie/config.json`, readable only by you. `delivrie logout` removes it.
