# Reading bounce and block messages

A bounce event carries the receiving server's response: a three-digit SMTP code, often an enhanced code (`5.1.1`), and
text. The **first digit** decides what kind of problem it is.

| First digit | Meaning | Delivrie does | You do |
| --- | --- | --- | --- |
| `5xx` (`5.x.x`) | Permanent: hard bounce | Adds the address to suppressions | Fix the source of bad addresses |
| `4xx` (`4.x.x`) | Temporary: deferral | Retries automatically (`email.delivery_delayed`) | Usually nothing; many at one provider = reputation warning |

## Common responses

| Code / phrase | Means | Usual cause | Fix |
| --- | --- | --- | --- |
| `550 5.1.1` user unknown, no such user, mailbox not found, recipient rejected | The address doesn't exist | Typos, old lists, made-up test addresses | Validate at sign-up; prune old lists; use the test addresses |
| `5.1.2` / domain not found, `NXDOMAIN` | The recipient domain has no mail server | Typo in the domain (`gmial.com`) | Validate domains at sign-up; suggest corrections |
| `550 5.7.1` / message rejected, blocked, policy, `spam` in the text | Blocked by the receiver's policy | Reputation, content, or authentication | Check auth (DMARC), content, volume; see provider notes |
| `5.7.26` (Gmail), "unauthenticated", "DMARC policy" | Failed authentication or DMARC | Missing DKIM, SPF misalignment, From domain not the verified one | domain-setup skill; send from the verified domain |
| `5.7.509` / `5.7.708` (Microsoft) | Access denied, reputation | Sender reputation at Microsoft | Microsoft SNDS/JMRP; reduce volume to engaged recipients |
| `5.7.606` (Microsoft) "banned sending IP" | IP on Microsoft's block list | Shared IP reputation | Report to support@delivrie.io with an example |
| `5.2.2` mailbox full, over quota | Inbox full | Abandoned mailbox | Soft-ish; stop after repeated failures |
| `5.2.1` mailbox disabled, account inactive | Account closed | Old address | Remove the contact |
| `5.3.4` / `552` message too large | Size limit | Big attachments | Link to files instead (40 MB is Delivrie's own limit) |
| `421` / `4.7.0` try again later, rate limited, temporarily deferred | Throttled | Volume spike, new domain | Slow down; warm up |
| `4.4.x` connection timed out, DNS failure | Network or receiver issue | Transient | Retries handle it |
| `4.2.2` mailbox full (temporary) | Temporary quota | — | Retries handle it |

## Complaints

`email.complained` comes from feedback loops (Yahoo/AOL, Microsoft, others) when someone clicks **Report spam**. Gmail
only reports aggregate rates (Postmaster Tools), so a Gmail problem can exist with few complaint events. Delivrie
suppresses complainers automatically. Causes: people who didn't expect the email (no clear opt-in, too long since they
signed up), hard-to-find unsubscribe, too frequent, or the sender name/subject didn't match what they signed up for.

## Patterns

| You see | It's probably |
| --- | --- |
| Many `5.1.1` across all providers | A list problem (import, scraped, old) or a sign-up form without validation |
| Blocks only at Microsoft | Microsoft reputation; check SNDS, send only to engaged recipients for a while |
| Gmail spam placement, few bounces | Authentication (check Show original), content, or complaints that Gmail doesn't report individually |
| Deferrals right after a launch | Volume spike on a young domain: warm up |
| Bounces only from one API key or template | That integration's data or content |
