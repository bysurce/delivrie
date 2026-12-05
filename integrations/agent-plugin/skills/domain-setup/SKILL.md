---
name: domain-setup
description: Add a sending (or receiving) domain to Delivrie and get its DNS records in place at the user's DNS provider, then verify it. Use when the user wants to send from their own domain, a domain isn't verifying, or emails fail with a domain-not-verified error.
license: MIT
version: 1.3.0
---
# Set up a domain

Needs the Delivrie MCP tools (`manage` scope to add a domain). Docs: https://delivrie.io/docs/domains.md and https://delivrie.io/docs/domain-not-verifying.md

## References

| File | When |
| --- | --- |
| `references/docs-domains.md` | Records, Cloudflare one-click, provider-specific entry, statuses, settings |
| `references/docs-domain-not-verifying.md` | Troubleshooting each failing record |
| `references/docs-dmarc.md` | DMARC policy, reports, moving from `p=none` to `p=reject` |
| `references/providers.md` | Step-by-step record entry for each DNS provider, with CLI commands |

## 1. Pick the name

Recommend a **subdomain** like `mail.acme.com` (or `notify.`, `send.`) rather than `acme.com`: app email builds its own reputation and can't hurt the team's own mail. Customers still see whatever From name and address you choose. If the user insists on the root domain, that works too.

`list_domains` first: if it's already there, skip to step 4.

## 2. Add it

`create_domain` with `name` (and `receiving_enabled: true` only if they also want to receive mail there). The response lists the records. They look like:

| Purpose | Type | Name | Value |
| --- | --- | --- | --- |
| DKIM | TXT | `<selector>._domainkey.mail.acme.com` | `p=…` (unique key) |
| Bounces | MX | `send.mail.acme.com` | `feedback-smtp.eu-west-1.amazonses.com`, priority 10 |
| SPF | TXT | `send.mail.acme.com` | `v=spf1 include:_spf.delivrie.io ~all` |
| DMARC | TXT | `_dmarc.mail.acme.com` | `v=DMARC1; p=none;` |

Always use the exact values Delivrie returned, never these examples.

## 3. Put the records in DNS

Find the DNS provider: `dig NS acme.com +short` (or `nslookup -type=NS acme.com`).

| Provider (nameservers) | How |
| --- | --- |
| Cloudflare (`*.ns.cloudflare.com`) | Easiest: the user opens the domain in Delivrie and clicks **Set up with Cloudflare** (one-click, adds records only, never changes existing ones). By hand: every record **DNS only** (grey cloud) |
| Vercel (`*.vercel-dns.com`) | If a Vercel CLI or MCP is available and the user agrees: `vercel dns add acme.com <short-name> <TYPE> <value>` (MX: add the priority). Short names, Vercel appends the domain |
| Route 53, Google Cloud DNS | Full names, TXT values in double quotes. Use their CLI only if the user asks and it's already authenticated |
| GoDaddy, Namecheap, Hostinger, others | Give the user a copy-paste table with **short** names (`send.mail`, `_dmarc.mail`, `<selector>._domainkey.mail`). Namecheap: MX goes under Mail Settings → Custom MX |

Rules:
- **Only add records.** Never delete or change existing DNS.
- A name can have **one** SPF record. If `send.mail.acme.com` already has one, merge `include:_spf.delivrie.io` into it instead of adding a second.
- If the domain already has a DMARC record, keep theirs.
- If the name already has an MX for another mail service (Google Workspace, Microsoft 365), don't touch it: tell the user, and suggest a subdomain.
- If you're also writing the app's sender, use an address on this domain, e.g. `Acme <hello@mail.acme.com>`.

## 4. Verify

`verify_domain`, then `get_domain` to see each record's status. `verified` means ready. `not_started` or `pending` usually just means DNS hasn't propagated: check with `dig TXT _dmarc.mail.acme.com +short` etc. and try again in a few minutes (up to 72 hours at some providers; Delivrie also re-checks in the background). `failed`: a record is there but wrong; compare the value character by character (a common cause is the provider appending the domain twice, e.g. `send.mail.acme.com.acme.com`).

## 5. Finish

Send a test with `send_email` from the new domain to `delivered@test.delivrie.io` and confirm it with `get_email`. Mention optional settings (`update_domain`: open/click tracking, enforced TLS) only if relevant.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Using the root domain when it already has Google Workspace/Microsoft 365 mail | A subdomain (`mail.acme.com`) |
| Typing the full name at a provider that appends the domain (`send.mail.acme.com.acme.com`) | Short name (`send.mail`) at GoDaddy, Namecheap, Hostinger, Vercel, Cloudflare |
| Proxying records through Cloudflare (orange cloud) | DNS only (grey cloud) |
| A second SPF record on the same name | Merge into one |
| Replacing an existing DMARC policy | Keep theirs |
| Touching an existing MX record | Never; report it |
| Wrapping or splitting the DKIM value wrongly (Route 53 needs quotes; some UIs add spaces) | Paste the exact value; quotes only where the provider needs them |
| Verifying once and giving up | DNS can take minutes to hours; check with `dig` and retry |
| Changing `return_path` without adding the new records | New records are needed for the new label |
| Deleting a domain to "start over" | Fix the record; deleting stops all sending from it |
