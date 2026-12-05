---
name: contacts-sync
description: Keep Delivrie contacts in step with an app's users - create and update contacts on sign-up and profile changes, store properties for personalisation and segments, honour unsubscribes in both directions, delete on account deletion, and import an existing list. Use when the user wants their users or customers available for broadcasts, segments or automations.
license: MIT
version: 1.3.0
---
# Sync contacts from an app

Docs: https://delivrie.io/docs/contacts.md

Contacts are only needed for broadcasts, segments and automations. Transactional email from code doesn't need them.

## References

| File | When |
| --- | --- |
| `references/docs-contacts.md` | Create/update, imports, properties, segments, topics, unsubscribed contacts |
| `references/docs-webhooks.md` | `contact.*` events and signature verification |

## 1. Decide what to sync

Agree with the user, before writing code:

- **Who:** usually users who agreed to product or marketing email (see email-best-practices). Don't put everyone into a marketing segment by default.
- **Properties** worth personalising or segmenting on: `plan`, `signed_up_at`, `country`, `language`, `company`. Keep it small, never secrets or sensitive data. `list_contact_properties` shows existing ones.
- **Segments** and **topics** (e.g. "Product updates", "Tips"): `list_segments`, `list_topics`.

## 2. Write-through from the app

`POST /contacts` creates or updates by email, so it's safe to call on every change. Call it server-side, after the database write, and don't fail the user's request if it fails (log and retry in a job).

```ts
// on sign-up / profile change
await delivrie.contacts.create({
  email: user.email,
  first_name: user.firstName,
  last_name: user.lastName,
  properties: { plan: user.plan, signed_up_at: user.createdAt.toISOString() },
  ...(user.marketingOptIn ? { segments: [process.env.DELIVRIE_NEWSLETTER_SEGMENT!] } : {}),
});

// on email change: create the new address with the same data, then delete the old one
// on account deletion
await delivrie.contacts.remove(user.email);
```

Other languages: the same JSON to `POST https://delivrie.io/api/contacts` (update: `PATCH /contacts/:email`, which merges `properties`; delete: `DELETE /contacts/:email`). If the app sends events for automations, `POST /events` also creates the contact.

## 3. Unsubscribes both ways

- **App → Delivrie:** when a user turns marketing email off in the app's settings, `PATCH /contacts/:email` with `{ "unsubscribed": true }` (or remove them from the segment if it's topic-specific).
- **Delivrie → app:** subscribe a webhook to `contact.updated` (and `contact.deleted`), verify its signature, and update the app's preference when `unsubscribed` changes, so the app's settings page tells the truth.
- Never re-subscribe someone who unsubscribed just because they signed in or updated their profile. Only an explicit opt-in sets `unsubscribed: false`.

## 4. Backfill an existing list

- Export users who agreed to email as CSV with an `email` column plus names and properties, then `import_contacts` (up to 50,000 rows, optionally into segments) and check progress with `get_contact_import`. Or the dashboard's import.
- Don't import bought, scraped or very old lists: they bounce and complain, and Delivrie pauses accounts over 4% bounces or 0.08% complaints. For a list older than about six months, send a re-confirmation first.
- Remember the plan's contact allowance (Basic 2,500, Starter 5,000, Pro 10,000, Scale 25,000; Growth adds 5,000, Pro marketing 10,000 with no cap). At the limit, new contacts, imports and events for new addresses fail with `403 contact_limit_reached`; existing contacts keep working. Check room before a big import with `get_pricing` and a contacts count, and tell the user if they need an add-on.

## 5. Check it

Sign up a test user, then `get_contact` by email to confirm the properties and segment, change the preference and confirm `unsubscribed`, and delete the user and confirm the contact is gone.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Adding every user to the newsletter segment | Only people who opted in |
| Setting `unsubscribed: false` on every profile save | Only on an explicit opt-in |
| Syncing from the browser | Server-side only |
| A sync failure breaking sign-up | Log, retry in a job |
| Email change creating a duplicate contact | Create the new one with the same data, delete the old |
| Keeping contacts after account deletion | `DELETE /contacts/:email` |
| Sensitive data in properties | Only what personalisation or segments need |
| Importing a stale list | Re-confirm first |
| Ignoring the plan's contact allowance | `get_usage`, `get_pricing`; add-on if needed |
