# Entering Delivrie's records at each DNS provider

Find the provider from the nameservers: `dig NS acme.com +short`. Examples use `mail.acme.com` in the zone `acme.com`;
always use the exact values from `get_domain`. **Only add records. Never edit or delete existing ones.**

| Nameservers look like | Provider |
| --- | --- |
| `*.ns.cloudflare.com` | Cloudflare |
| `ns1.vercel-dns.com` | Vercel |
| `ns-*.awsdns-*` | Amazon Route 53 |
| `ns-cloud-*.googledomains.com` | Google Cloud DNS |
| `*.domaincontrol.com` | GoDaddy |
| `dns*.registrar-servers.com` | Namecheap |
| `ns*.dns-parking.com`, `*.hostinger.com` | Hostinger |
| `*.digitalocean.com` | DigitalOcean |
| `*.netlify.com`, `dns*.p0*.nsone.net` | Netlify (NS1) |
| `*.squarespacedns.com`, `ns-cloud-*.googledomains.com` (legacy Google Domains) | Squarespace |
| `*.azure-dns.*` | Azure DNS |
| `*.ovh.net` | OVHcloud |
| `*.porkbun.com` | Porkbun |

## Cloudflare

Easiest: open the domain in Delivrie → **Set up with Cloudflare** → create the token Cloudflare pre-fills (Zone: Read,
DNS: Edit, limited to this zone) → paste. Delivrie adds missing records only, flags conflicts, and doesn't keep the token.

By hand: DNS → Records → Add record, **Proxy status: DNS only** for every record. Name field takes the short name
(`send.mail`), Cloudflare appends the zone.

## Vercel

With the Vercel CLI (already signed in, and only if the user agrees):

```bash
vercel dns add acme.com '<selector>._domainkey.mail' TXT 'p=MIGf…'
vercel dns add acme.com send.mail MX feedback-smtp.eu-west-1.amazonses.com 10
vercel dns add acme.com send.mail TXT 'v=spf1 include:_spf.delivrie.io ~all'
vercel dns add acme.com _dmarc.mail TXT 'v=DMARC1; p=none;'
```

Dashboard: Domains → the domain → DNS Records → Add. Short names.

## Amazon Route 53

Full names, TXT values in double quotes, MX value as `10 feedback-smtp.eu-west-1.amazonses.com`. A DKIM value over 255
characters must be split into quoted strings (`"part1" "part2"`). With the AWS CLI (if configured and the user agrees),
use `aws route53 change-resource-record-sets` with `CREATE` actions only, never `UPSERT` over existing records.

## Google Cloud DNS

Full names ending in a dot (`send.mail.acme.com.`), TXT values quoted. `gcloud dns record-sets create` only (not
`update`) for new names; if the name already has a TXT set, add to it rather than replacing.

## GoDaddy

DNS → Manage → Add New Record. Short names (`send.mail`). TXT values unquoted. MX: priority 10. GoDaddy sometimes
pre-fills `@`: replace it with the short name.

## Namecheap

Domain List → Manage → Advanced DNS. TXT and other records under **Host Records** with short names. MX records under
**Mail Settings → Custom MX** (switch from "No email service" only if nothing else uses mail on the zone; with an
existing mail service, MX for the `send.mail` subdomain can still be added as a custom MX host).

## Hostinger

DNS / Nameservers → DNS records. Short names. TXT unquoted.

## DigitalOcean, Netlify, Porkbun, OVHcloud, Azure

Short names in the host field, unquoted TXT. Azure DNS uses record sets: add to an existing set rather than replacing.

## Registrar-only domains with someone else's DNS

If the nameservers point at a host (Shopify, Wix, Webflow, Squarespace), records are added there. Find their DNS page
and use short names. If the host doesn't allow MX on subdomains, use a different subdomain or move DNS.

## Checking

```bash
dig TXT <selector>._domainkey.mail.acme.com +short
dig MX send.mail.acme.com +short
dig TXT send.mail.acme.com +short
dig TXT _dmarc.mail.acme.com +short
```

Propagation is usually minutes; some providers take hours. Delivrie re-checks pending domains in the background and
sends `domain.updated` when the status changes.
