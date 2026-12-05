# Mailbox provider notes

General rule everywhere: authenticated mail (SPF, DKIM, DMARC aligned with the From domain), to people who asked for it,
at a steady volume, with an easy unsubscribe.

## Gmail / Google Workspace

- Bulk sender rules (5,000+ a day to Gmail): SPF **and** DKIM, a DMARC record (`p=none` is enough), From domain aligned,
  one-click unsubscribe (`List-Unsubscribe` + `List-Unsubscribe-Post`) on marketing mail, and spam rate under 0.3%
  (aim under 0.1%). Delivrie broadcasts add the unsubscribe headers.
- **Postmaster Tools** (https://postmaster.google.com): add and verify the sending domain to see domain reputation,
  spam rate, authentication and delivery errors. Data appears once there's enough daily volume.
- Gmail weighs engagement heavily: opens, replies, "not spam", deletes without reading.
- Check placement: open the email, **Show original**, confirm SPF/DKIM/DMARC say PASS.

## Microsoft (Outlook.com, Hotmail, Live, Microsoft 365)

- Strict about reputation and sudden volume. Blocks show as `5.7.509`, `5.7.708`, `5.7.606`, or deferrals.
- **SNDS** (Smart Network Data Services) and **JMRP** (junk mail reporting) give IP data and complaints; on shared
  sending IPs these are managed by Delivrie, so for IP-level issues contact support@delivrie.io with examples.
- Corporate Microsoft 365 tenants also apply their own rules (quarantine): ask the recipient's IT to check the
  quarantine and allowlist the sending domain if it's a business relationship.

## Yahoo / AOL

- Same bulk sender rules as Gmail (authentication, DMARC, one-click unsubscribe, spam rate under 0.3%).
- Complaint feedback loop: complaints arrive as `email.complained` and are suppressed automatically.

## Apple (iCloud, me.com)

- Requires authentication; strict on unauthenticated mail. Mail Privacy Protection loads images automatically, so
  opens from Apple Mail are inflated: don't use open rates to judge Apple deliverability.

## Corporate filters (Proofpoint, Mimecast, Barracuda, Google/Microsoft for business)

- Mail can be quarantined without a bounce. Ask the recipient to check quarantine and allowlist the domain.
- Link rewriting and "click-through" scanners can register false clicks and opens.
- Consistent sender address, no URL shorteners, and matching link domains help.

## Engagement-based cleanup

Recipients who haven't opened or clicked in about six months (allowing for Apple's inflated opens) drag reputation down.
Move them to a re-engagement send, and stop mailing those who still don't respond.
