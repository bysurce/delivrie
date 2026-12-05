# Journey plans

Starting points to adapt, not to copy blindly. Each assumes the event is sent from the app with the data shown.
`once` = a contact goes through it one time; `always` = every time the event happens.

## Welcome series (`once`)

Event: `user.signed_up` `{ first_name, plan }`

| Step | What |
| --- | --- |
| 1 | send `welcome`: what the product does, one first action |
| 2 | wait 2 days |
| 3 | send `getting-started`: the core workflow in 3 steps |
| 4 | wait 5 days |
| 5 | send `tips`: two features most people miss, how to get help |

Add a dashboard condition after step 2 to skip step 3 for users who already activated (send `user.activated`).

## Onboarding nudge (`once`)

Event: `user.signed_up`. After 1 day, if the app hasn't sent `user.activated`, send `finish-setup`. (Condition in the
dashboard; from the API, build the send + wait and add the condition by hand.)

## Trial ending (`once` per trial)

Event: `trial.started` `{ trial_ends_at, plan }`

| Step | What |
| --- | --- |
| 1 | wait 10 days (for a 14-day trial) |
| 2 | send `trial-ending`: what they'll lose, how to upgrade, `{{trial_ends_at}}` |
| 3 | wait 3 days |
| 4 | send `trial-ended` |

Better: send `trial.ending` from the app 3 days before the real end date (the app knows the exact date), and trigger on
that.

## Abandoned cart (`always`)

Event: `cart.abandoned` `{ cart_url, item_count, total }`, sent by the app after ~1 hour of inactivity with items in
the cart, and not sent if the order completes.

| Step | What |
| --- | --- |
| 1 | send `cart-reminder` with `{{{cart_url}}}` |
| 2 | wait 1 day |
| 3 | send `cart-reminder-2` (no discount unless the policy has one) |

Marketing rules apply in many countries: only for people who agreed to marketing email.

## Post-purchase (`always`)

Event: `order.paid`. Receipts stay transactional and are sent directly from code (send-email). The automation can add
`how-to-use` after 3 days and `review-request` after 14 days, for opted-in customers.

## Win-back (`once`)

Trigger: contact joins segment "Inactive 60 days" (kept up to date by the app's sync). Send `we-miss-you`, wait 7 days,
send `last-chance`. Then the app removes them from marketing if they don't come back.

## Re-engagement before cleanup (`once`)

Trigger: segment "No opens or clicks 6 months". Send `still-interested` with a clear "Keep me subscribed" link that
sends an event or updates a property; unsubscribe those who don't respond after 14 days. Improves deliverability.

## Event payload tips

- Put what the emails need in `data`: names, URLs, amounts already formatted for the user's locale, dates in their
  time zone.
- Use `{{first_name|there}}` fallbacks for anything optional.
- URLs built by your code can go in `{{{triple}}}` braces; anything a user typed goes in `{{double}}`.
