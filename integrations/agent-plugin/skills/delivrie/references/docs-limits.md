<!-- Generated from https://delivrie.io/docs/limits by tools/skills_publish.py. Edit the docs, not this file. -->
# Plans and limits

Email allowances, daily limits, domains, webhooks, data retention and team seats on the free sandbox, Basic, Starter, Pro and Scale, plus what happens when you reach a limit.

| | Free sandbox | Basic | Starter | Pro | Scale |
| --- | --- | --- | --- | --- | --- |
| Price | $0 | $4 a month | $10 a month | $20 a month | $80 a month |
| Who you can email | Your team and the test addresses | Anyone | Anyone | Anyone | Anyone |
| Emails a month | 4,000 test sends | 8,000 | 20,000 | 60,000 | 100,000 |
| Daily limit | 133 | None | None | None | None |
| Over the allowance | Sending pauses (or uses credits) | Keeps sending, billed per 1,000 | Keeps sending, billed per 1,000 | Keeps sending, billed per 1,000 | Keeps sending, billed per 1,000 |
| Custom domains | None (shared sender) | 1 | 12 | 250 | 1,000 |
| Broadcast contacts included | 1,000 | 2,500 | 5,000 | 10,000 | 25,000 |
| Webhook endpoints | 1 | 1 | 10 | 10 | Unlimited |
| Team members | 1 | 1 | 5 | 5 | Unlimited |
| Inboxes | 3 | 10 | 50 | 500 | 5,000 |
| Pods | 1 | 3 | 25 | 250 | 2,500 |
| Emails a day from each agents.delivrie.io address | 100 | 500 | 1,000 | 2,500 | 10,000 |
| Email content kept (sent and received) | 30 days | 30 days | 30 days | 30 days | 30 days |
| API request logs kept | 30 days | 30 days | 30 days | 30 days | 30 days |

Prices are on the [pricing page](https://delivrie.io/pricing). Enterprise plans with custom volumes, retention and support are available through [sales](https://delivrie.io/contact-sales).

## What counts as an email

Each email you send through the API or SMTP counts as one, whether it goes to one recipient or several in `to`, `cc` and `bcc`. A batch of 50 counts as 50. Sends to the [test addresses](/docs/test-mode) count too. Until 31 December 2026, broadcast emails don't count; from 1 January 2027, each email a broadcast sends counts too.

Check where you are with `GET /usage` or in [Billing](https://delivrie.io/billing):

```json
{
  "object": "usage",
  "plan": "free",
  "emails_this_month": 1840,
  "monthly_allowance": 4000,
  "emails_today": 37,
  "daily_limit": 133,
  "credits_emails": 0,
  "overage_after_allowance": false
}
```

## When you reach a limit

**Free sandbox.** The free plan is for building and testing: it sends from a shared Delivrie sender to your own team and the [test addresses](/docs/test-mode), and can't add a custom domain. Sending from your own domain or to anyone else fails with `402 plan_required`; choose a plan in Billing (Basic is $4 a month). Workspaces created before 5 December 2026 keep the old Free plan, with their own domain, until 4 January 2027. At 133 emails in a day or 4,000 in a month, sends fail with `429 daily_quota_exceeded` or `429 monthly_quota_exceeded`. If you've bought pay-as-you-go credits, Delivrie uses them instead and keeps sending. One credit is one email, and credits never expire. Daily limits reset at midnight UTC; monthly limits on the 1st (UTC).

**No daily limit on paid plans.** Basic, Starter, Pro and Scale can send their whole month in a day if they need to. Only the free sandbox has a daily limit (133).

**Basic.** 8,000 emails a month with no daily limit, one custom domain and broadcasts to 2,500 contacts.

**Paid plans.** Sending never stops at the monthly allowance. Emails over it are billed per 1,000 at the end of the month. To put a ceiling on that, set a spending cap in [Billing](https://delivrie.io/billing); a send that would go past it fails with `429 spending_cap_reached`. A team that moves from Free to a paid plan starts with a cap of twice the plan's price (Basic $8, Starter $20, Pro $40, Scale $160 of extra emails a month), which you can raise or remove. You get an email when extra emails reach 50%, 80% and 100% of the cap.

To limit one API key rather than the whole team, give it [guardrails](/docs/api-keys#guardrails-for-ai-agents): emails per day or month, who it can email, and approval for big sends.

**Domains and webhooks.** Adding more than your plan allows fails with `403 plan_limit_reached`.

> **Tip:** Treat `429` quota errors as "stop and alert someone", not "retry in a loop". Retrying won't succeed until the limit resets or the plan changes.
