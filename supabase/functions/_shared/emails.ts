// Every email Delivrie sends its own customers, one builder per use case (Figma: "Email · Headers" → Email use cases).
// Copy follows the designs, with the numbers and promises that are actually true of the product (US dollars,
// the real plan allowances, the real bounce limits).
import { bar, button, callout, checks, code, digits, esc, greet, heading, items, p, quote, rating, records, renderEmail, type Rendered, rows, small, steps } from "./brand-email.ts";

const SITE = "https://delivrie.io";
const first = (n?: string | null) => String(n || "").trim().split(/\s+/)[0] || "";
const n = (x: number) => Number(x || 0).toLocaleString("en-US");
export const usd = (cents: number) => `$${(Number(cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const when = (d: string | Date) => `${new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;

// ------------------------------------------------------------ Account
/** Supabase Auth templates. `token` etc. are Go template placeholders ({{ .Token }}), filled in by Supabase. */
export const authEmails = {
  confirmation: () => renderEmail({ subject: "Your Delivrie code is {{ .Token }}", preheader: "Enter it in Delivrie to finish signing up.", illustration: "envelope", headline: "Your verification code",
    blocks: [digits("{{ .Token }}"), p("Enter this code in Delivrie to finish signing up. It expires in <b style=\"color:#ffffff;font-weight:600\">10 minutes</b>. If you didn’t sign up, you can ignore this email.", { html: true })] }),
  magic_link: () => renderEmail({ subject: "Sign in to Delivrie", preheader: "Your sign-in code is inside.", illustration: "key", headline: "Sign in to Delivrie",
    blocks: [digits("{{ .Token }}"), p("Enter this code to sign in as {{ .Email }}. It works once and expires in 10 minutes. If you didn’t try to sign in, you can ignore this email.")] }),
  recovery: () => renderEmail({ subject: "Reset your Delivrie password", preheader: "Your password reset code is inside.", illustration: "key", headline: "Reset your password",
    blocks: [digits("{{ .Token }}"), p("Enter this code to choose a new password for {{ .Email }}. It expires in 10 minutes. If you didn’t ask for this, ignore this email.")] }),
  email_change: () => renderEmail({ subject: "Confirm your new email address", preheader: "Your email change code is inside.", illustration: "envelope", headline: "Confirm your new email",
    blocks: [digits("{{ .Token }}"), p("Enter this code to change your Delivrie email from {{ .Email }} to {{ .NewEmail }}. If you didn’t ask for this, ignore this email and your address stays the same.")] }),
  reauthentication: () => renderEmail({ subject: "Your Delivrie verification code", preheader: "Confirm it’s you.", illustration: "shield", headline: "Confirm it’s you",
    blocks: [digits("{{ .Token }}"), p("Enter this code to finish the change you’re making to your Delivrie account. If this wasn’t you, change your password and contact support@delivrie.io.")] }),
  invite: () => renderEmail({ subject: "You’re invited to Delivrie", preheader: "Accept your invite to Delivrie.", illustration: "team", headline: "You’re invited to Delivrie",
    blocks: [p("You’ve been invited to a Delivrie workspace as {{ .Email }}. Accept to set your password and get started."), button("Accept invite", "{{ .SiteURL }}/confirm?token_hash={{ .TokenHash }}&type=invite")] }),
};

export const welcome = (o: { name?: string | null; domain?: string | null; plan?: string }) => renderEmail({
  subject: `Welcome to Delivrie${o.name ? `, ${first(o.name)}` : ""}`, preheader: "Three steps and you’re sending.", label: "WELCOME", illustration: "launch", headline: `Welcome to Delivrie${o.name ? `, ${first(o.name)}` : ""}`,
  blocks: [p(`Your account is ready. Three steps and you’re sending${o.domain ? ` from ${o.domain}` : " from your own domain"}:`),
    steps([["Add your domain", `Add ${o.domain || "your domain"} and copy three DNS records to your provider.`], ["Create an API key", "Store it as DELIVRIE_API_KEY. We only show it once."], ["Send your first email", "Use the SDK or a single curl call."]]),
    code("npm install delivrie"), button("Open your dashboard", `${SITE}/onboarding`), small("Free plan: 4,000 emails a month and 1 domain. No card needed.")],
});

export const teamInvite = (o: { inviter: string; inviterEmail?: string | null; team: string; role: string; link: string }) => renderEmail({
  subject: `${o.inviter || "Someone"} invited you to ${o.team}`, preheader: `Join ${o.team} on Delivrie.`, illustration: "team", headline: `You’re invited to ${o.team}`,
  blocks: [p(`${o.inviter || "A teammate"} invited you to the ${o.team} workspace on Delivrie as ${o.role === "admin" ? "an Admin" : "a Member"}. The invite expires in 7 days.`), button("Accept invite", o.link)],
});

// ------------------------------------------------------------ Security
export const newSignIn = (o: { name?: string | null; device: string; location?: string | null; time: string; ip: string }) => renderEmail({
  subject: "New sign-in to your Delivrie account", preheader: `${o.device}${o.location ? ` in ${o.location}` : ""}.`, illustration: "shield", headline: "New sign-in",
  blocks: [p(`Your account was signed in from ${o.device}${o.location ? ` in ${o.location}` : ""} at ${when(o.time)} (IP ${o.ip}). If this wasn’t you, reset your password now.`), button("Reset password", `${SITE}/reset`)],
});

export const apiKeyCreated = (o: { team: string; name: string; access: string; domain?: string | null; prefix: string; by: string }) => renderEmail({
  subject: `A new API key was created in ${o.team}`, preheader: `“${o.name}” was added by ${o.by}.`, label: "SECURITY", illustration: "key", headline: "A new API key\nwas created",
  blocks: [p(`A key was added to the ${o.team} workspace. Keys are shown once, so we never email the full value.`),
    rows([["Name", o.name], ["Access", o.access], ["Domain", o.domain || "All domains"], ["Key", `${o.prefix}••••••••`, { mono: true }], ["Created by", o.by]]),
    button("Manage API keys", `${SITE}/api-keys`), small("Didn’t create this key? Delete it now and rotate any secrets that used it.")],
});

export const twoFactorOn = (o: { name?: string | null }) => renderEmail({
  subject: "Two-factor sign-in is now on", preheader: "Your account now needs a code from your authenticator app.", link: { text: "Security settings", href: `${SITE}/profile` }, illustration: "shield", headline: "Two-factor sign-in\nis now on",
  blocks: [greet(o.name), p("From now on, signing in needs your password and a code from your authenticator app."),
    callout("Keep your authenticator safe", "If you lose your phone, reply to this email from this address and we’ll help you get back in after checking it’s you."),
    button("Open security settings", `${SITE}/profile`), small("Turned this on by mistake? You can switch it off in Security settings.")],
});

// ------------------------------------------------------------ Domains & sending
type Rec = { name: string; host: string; ok: boolean; status?: string };
export const domainVerified = (o: { domain: string; records: Rec[]; domainId: string }) => renderEmail({
  subject: `${o.domain} is verified`, preheader: `You can now send from any @${o.domain} address.`, illustration: "globe", headline: "Domain verified",
  blocks: [p(`${o.domain} is verified. You can now send from any @${o.domain} address.`), button("Send a test email", `${SITE}/domains/${o.domainId}`)],
});

/** "Sunday 6 December, 14:00 UTC": when a pause will happen. */
export const whenUtc = (t: number) => { const d = new Date(t); return `${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}, ${String(d.getUTCHours()).padStart(2, "0")}:00 UTC`; };

/** Figma 2.2 "DNS record failing": the bounce address (custom MAIL FROM) host's DNS isn't right. Sent first as a
 *  warning with the date it will be switched off (`offAt`), then once more when it is switched off. */
export const bounceAddressOff = (o: { domain: string; domainId: string; host: string; keep: string; remove: string[]; missing: boolean; offAt?: number | null }) => {
  const warn = !!o.offAt;
  const why = o.remove.length ? `${o.host} still has records from another email provider` : `${o.host} is missing its MX record`;
  const fix = o.remove.length ? "Delete these records at your DNS provider:" : "Add this record at your DNS provider:";
  return renderEmail({
    subject: warn ? `Fix ${o.host} before ${whenUtc(o.offAt!)}` : `Bounce address paused for ${o.domain}`,
    preheader: warn ? "Emails still send. One DNS change keeps your bounce address on." : "Emails still send. Fix one record and we’ll switch it back on.",
    illustration: "dns", headline: warn ? "DNS record failing" : "Bounce address paused",
    blocks: [
      p(warn
        ? `${why}, so Amazon can’t use it as the bounce address for ${o.domain}. If it isn’t fixed by ${whenUtc(o.offAt!)}, we’ll switch ${o.domain} to Amazon’s own bounce address. Emails keep sending either way, but some inboxes trust them less. ${fix}`
        : `${why}, so we’ve switched ${o.domain} to Amazon’s own bounce address. Emails still send, but some inboxes trust them less until it’s fixed. ${fix}`),
      code(o.remove.length ? o.remove.join("\n") : o.keep),
      ...(o.remove.length ? [p("Keep only this one:"), code(o.keep)] : []),
      button("Fix record", `${SITE}/domains/${o.domainId}`),
      small(warn ? "DNS changes can take a few hours to show. We check every hour." : "We check every hour and switch it back on as soon as the record is right. Nothing else to do."),
    ],
  });
};

/** An unverified domain whose records never appeared: verification is paused (taken out of Amazon), DNS still watched. */
export const domainPaused = (o: { domain: string; domainId: string; records: Rec[]; missing?: { host: string; type: string; value: string } | null }) => renderEmail({
  subject: `Verification paused for ${o.domain}`, preheader: "Add the DNS records any time and we’ll pick it back up.", illustration: "dns", headline: "Verification paused",
  blocks: [p(`We still can’t see the DNS records for ${o.domain} two days after it was added, so we’ve paused its verification. Nothing is lost: your records stay the same, and we keep checking DNS every 30 minutes.`),
    records(o.records),
    ...(o.missing ? [p(`Add this ${o.missing.type} record at your DNS provider:`), code(`${o.missing.host}   ${o.missing.type}   ${o.missing.value}`)] : []),
    button("Check DNS again", `${SITE}/domains/${o.domainId}`), small("As soon as the records show up, verification restarts on its own and we’ll email you when it passes.")],
});

export const dnsCheckFailed = (o: { name?: string | null; domain: string; domainId: string; records: Rec[]; missing?: { host: string; type: string; value: string } | null; pauseAt?: number | null }) => {
  const okCount = o.records.filter((r) => r.ok).length;
  return renderEmail({
    subject: `We couldn’t verify ${o.domain} yet`, preheader: `${okCount} of ${o.records.length} records found.`, link: { text: "Check again", href: `${SITE}/domains/${o.domainId}` }, illustration: "dns", headline: `We couldn’t verify\n${o.domain} yet`,
    blocks: [greet(o.name), p(`We found ${okCount} of the ${o.records.length} records. ${o.records.filter((r) => !r.ok).map((r) => r.name).join(" and ")} ${o.records.filter((r) => !r.ok).length === 1 ? "is" : "are"} missing or ${o.records.filter((r) => !r.ok).length === 1 ? "doesn’t" : "don’t"} match what we expect.`),
      records(o.records),
      ...(o.missing ? [p(`Add this ${o.missing.type} record at your DNS provider:`), code(`${o.missing.host}   ${o.missing.type}   ${o.missing.value}`)] : []),
      button("Check DNS again", `${SITE}/domains/${o.domainId}`), small(o.pauseAt ? `If we still can’t see them by ${whenUtc(o.pauseAt)}, we’ll pause verification for ${o.domain}. Nothing is lost: add the records later and it picks back up on its own.` : "DNS changes can take up to 48 hours. We’ll keep checking and email you when it passes.")],
  });
};

export const bounceWarning = (o: { team: string; rate: number; complaintRate: number; sent: number; bounced: number; source?: string | null; pauseAt: number }) => renderEmail({
  subject: `Bounce rate reached ${(o.rate * 100).toFixed(1)}%`, preheader: `Sending pauses at ${(o.pauseAt * 100).toFixed(0)}%.`, illustration: "envelope", headline: "Bounce rate increased",
  blocks: [p(`${(o.rate * 100).toFixed(1)}% of emails from ${o.team} hard-bounced over the last 7 days (${n(o.bounced)} of ${n(o.sent)})${o.source ? `, mostly from ${o.source}` : ""}. If it reaches ${(o.pauseAt * 100).toFixed(0)}%, sending pauses until it’s reviewed.`), button("View bounces", `${SITE}/emails?status=bounced`)],
});

export const sendingPaused = (o: { name?: string | null; team: string; reason: string; rate?: number | null; queued?: number; pausedAt: string }) => renderEmail({
  subject: `Sending is paused for ${o.team}`, preheader: "Nothing is lost: queued emails go out once sending resumes.", link: { text: "Deliverability", href: `${SITE}/docs/deliverability` }, illustration: "shield", headline: `Sending from ${o.team}\nis paused`,
  blocks: [greet(o.name), p(`${o.reason} We paused sending to protect your domain’s reputation. Nothing is lost: queued emails go out once sending resumes.`),
    rows([...(o.rate != null ? [["Bounce rate", `${(o.rate * 100).toFixed(1)}%`, { red: true }] as [string, string, { red: boolean }]] : []), ...(o.queued != null ? [["Queued emails", n(o.queued)] as [string, string]] : []), ["Paused at", when(o.pausedAt)]]),
    checks(["Remove the hard-bounced addresses", "Re-confirm contacts you haven’t emailed in 6 months", "Reply to this email to request a review when you’re ready"]),
    button("Request a review", `mailto:support@delivrie.io?subject=${encodeURIComponent(`Review request: ${o.team}`)}`), small("Most reviews are done within 1 business day.")],
});

// ------------------------------------------------------------ Billing
export const receipt = (o: { number: string; lines: [string, number][]; total: number; paidAt: string; method?: string | null; next?: string | null; invoiceUrl?: string | null }) => renderEmail({
  subject: `Your Delivrie receipt for ${usd(o.total)}`, preheader: `${usd(o.total)} paid. Thank you.`, illustration: "receipt", headline: `Receipt for ${usd(o.total)}`,
  blocks: [p(`${o.lines.filter(([, v]) => v > 0).map(([k]) => k).join(", ")}. Paid on ${day(o.paidAt)}${o.method ? ` with ${o.method}` : ""}. Receipt ${o.number}.${o.next ? ` Next payment on ${day(o.next)}.` : ""}`), ...(o.invoiceUrl ? [button("Download receipt", o.invoiceUrl)] : [button("Open billing", `${SITE}/billing`)])],
});

export const paymentFailed = (o: { amount: number; method?: string | null; plan: string; nextRetry?: string | null; graceUntil?: string | null }) => renderEmail({
  subject: "Your Delivrie payment didn’t go through", preheader: "Update your card to keep sending.", illustration: "card", headline: "Payment failed",
  blocks: [p(`We couldn’t charge ${usd(o.amount)}${o.method ? ` to your ${o.method}` : ""} for the ${o.plan} plan.${o.nextRetry ? ` We’ll retry on ${day(o.nextRetry)}.` : ""}${o.graceUntil ? ` Update your card by ${day(o.graceUntil)} to keep sending.` : " Update your card to keep sending."}`), button("Update payment", `${SITE}/billing`)],
});

export const usageAlert = (o: { name?: string | null; team: string; plan: string; used: number; limit: number; full: boolean; overPer1000?: number | null; nextPlan?: string | null; resets: string }) => renderEmail({
  subject: o.full ? `${o.team} has used all of this month’s emails` : "You’ve used 80% of this month’s emails", preheader: `${n(o.used)} of ${n(o.limit)} emails sent this month.`, illustration: "gauge",
  headline: o.full ? "Monthly emails used up" : "80% of monthly emails used",
  blocks: [p(`You’ve sent ${n(o.used)} of ${n(o.limit)} emails this month. ${o.plan === "free" ? (o.full ? "On the Free plan, sending stops until" : "On the Free plan, sending stops at the limit until") + ` the month resets on ${day(o.resets)}.` : `After the limit, emails keep sending at ${o.overPer1000 != null ? `$${o.overPer1000.toFixed(2)}` : "a small fee"} per 1,000. Your quota resets on ${day(o.resets)}.`}`), button("Manage plan", `${SITE}/billing`)],
});

export const planUpgraded = (o: { name?: string | null; team: string; plan: string; features: string[]; nextInvoice?: string | null }) => renderEmail({
  subject: `Welcome to the ${o.plan} plan`, preheader: `${o.team} is now on ${o.plan}.`, label: "BILLING", illustration: "launch", headline: `Welcome to the ${o.plan} plan`,
  blocks: [p(`Thanks${o.name ? `, ${first(o.name)}` : ""}.`), p(`${o.team} is now on ${o.plan}. Here’s what you have now:`), checks(o.features),
    button(`Explore ${o.plan}`, `${SITE}/billing`), small(o.nextInvoice ? `Your next invoice is on ${day(o.nextInvoice)}.` : "Your next invoice comes at the start of your next billing period.")],
});

// ------------------------------------------------------------ Developers
export const webhookFailing = (o: { name?: string | null; endpoint: string; event: string; status: number | null; attempts: number; since: string; nextRetry?: string | null; body?: string | null; webhookId: string }) => renderEmail({
  subject: "Your webhook endpoint is failing", preheader: `${o.endpoint} is returning errors.`, link: { text: "Open logs", href: `${SITE}/webhooks/${o.webhookId}` }, illustration: "webhook", headline: "Your webhook\nendpoint is failing",
  blocks: [greet(o.name), p(`Since ${when(o.since)}, requests to your endpoint are returning errors. We’re retrying with backoff.`),
    rows([["Endpoint", o.endpoint.replace(/^https?:\/\//, ""), { mono: true }], ["Event", o.event, { mono: true }], ["Response", o.status ? `HTTP ${o.status}` : "No response", { mono: true, red: true }], ["Failed attempts", n(o.attempts)], ...(o.nextRetry ? [["Next retry", when(o.nextRetry), { mono: true }] as [string, string, { mono: boolean }]] : [])]),
    ...(o.body ? [code(o.body.slice(0, 300))] : []), button("Open webhook logs", `${SITE}/webhooks/${o.webhookId}`), small("Fix the endpoint and we’ll deliver the queued events on the next retry.")],
});

// ------------------------------------------------------------ Support
export const supportReply = (o: { ticket: string; agent: string; initials: string; body: string; link: string; dashboard: boolean }) => renderEmail({
  subject: `${o.agent} replied to your conversation${o.ticket ? ` · ${o.ticket}` : ""}`, preheader: o.body.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").slice(0, 120), label: `SUPPORT${o.ticket ? ` · ${o.ticket}` : ""}`, illustration: "support", headline: `${o.agent} replied to\nyour conversation`,
  blocks: [quote({ initials: o.initials, who: `${o.agent} · Delivrie Support`, body: o.body }), button("Open conversation", o.link), small(o.dashboard ? `Reply from Contact support in your dashboard, or reply to this email.` : `Reply from Contact support on delivrie.io, or reply to this email.`)],
});

export const supportResolved = (o: { ticket: string; agent: string; summary?: string | null; rate: { bad: string; okay: string; great: string } }) => renderEmail({
  subject: `Your conversation is resolved${o.ticket ? ` · ${o.ticket}` : ""}`, preheader: "How did we do? One click.", label: `SUPPORT${o.ticket ? ` · ${o.ticket}` : ""}`, illustration: "support", headline: "Your conversation is resolved",
  blocks: [p(`${o.agent} marked this as resolved${o.summary ? `: ${o.summary}` : "."}`), rating(o.rate), p("Something still off? Reply in the chat and the conversation reopens.")],
});

/** Internal: a new support request, to everyone on the support team. */
export const supportNewRequest = (o: { ticket: string; who: string; org?: string | null; topic?: string | null; body: string; attachments?: string | null; link: string; fresh: boolean; accepted?: string | null }) => renderEmail({
  subject: o.fresh ? `New support request ${o.ticket} · ${o.who}${o.topic ? ` · ${o.topic}` : ""}` : `${o.ticket} ${o.who} replied${o.accepted ? "" : " · not accepted yet"}`,
  preheader: o.body.replace(/\s+/g, " ").slice(0, 120), label: `SUPPORT · ${o.ticket}`, illustration: "support", headline: o.fresh ? `New request from\n${o.who}` : `${o.who} replied`,
  blocks: [quote({ initials: (o.who.match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase(), who: `${o.who}${o.org ? ` · ${o.org}` : ""}${o.topic ? ` · ${o.topic}` : ""}`, body: o.body }),
    ...(o.attachments ? [small(`Attached: ${o.attachments}`)] : []),
    button(o.fresh || !o.accepted ? "Open and accept it" : "Reply in Delivrie", o.link), ...(o.fresh ? [small("Everyone on the support team got this. Whoever accepts it first takes it; the others see who did.")] : [])],
});

// ------------------------------------------------------------ Product (these carry an unsubscribe link)
export const whatsNew = (o: { name?: string | null; month: string; intro: string; items: { title: string; text: string }[]; link: string; signoff: [string, string]; unsubscribe: string }) => renderEmail({
  subject: `What’s new in Delivrie · ${o.month}`, preheader: o.items.map((x) => x.title).join(", "), label: o.month.toUpperCase(), illustration: "launch", headline: "What’s new in Delivrie", footer: "product", unsubscribe: o.unsubscribe,
  blocks: [greet(o.name), p(o.intro), items(o.items), button(`See ${o.month}’s updates`, o.link), p(`${esc(o.signoff[0])}<br>${esc(o.signoff[1])}`, { html: true })],
});

/**
 * The changelog email, sent as a broadcast to every user (see delivrie/changelog.ts). `name` and `unsubscribe` are
 * usually the {{first_name}} and {{{unsubscribe_url}}} placeholders, filled per person when it sends.
 */
export const changelog = (o: { name?: string | null; date: string; entries: { title: string; items: string[]; tags?: string[] }[]; link: string; unsubscribe: string }) => {
  const count = o.entries.length, lead = o.entries[0]?.title || "Updates";
  return renderEmail({
    subject: count === 1 ? `New in Delivrie: ${lead}` : `New in Delivrie: ${lead}, and ${count - 1} more`,
    preheader: o.entries.map((x) => x.title).join(" · "), label: o.date.toUpperCase(), illustration: "launch", headline: "What’s new in Delivrie", footer: "product", unsubscribe: o.unsubscribe,
    blocks: [greet(o.name), p(count === 1 ? "Here’s what we shipped:" : `Here are the ${count} things we shipped:`),
      ...o.entries.flatMap((x) => [heading(x.title, (x.tags?.[0] || "").toUpperCase()), checks(x.items)]),
      button("Read the changelog", o.link),
      p("Questions, or something you’d like us to build next? Reply to this email."),
      p("Matthew<br>Delivrie", { html: true })],
  });
};

export const survey = (o: { name?: string | null; text: string; link: string; thanks?: string | null; unsubscribe: string }) => renderEmail({
  subject: "Help us decide what to build next", preheader: "A 5-minute survey.", link: { text: "Take the survey", href: o.link }, illustration: "survey", headline: "Help us decide\nwhat to build next", footer: "product", unsubscribe: o.unsubscribe,
  blocks: [greet(o.name), p(o.text), button("Take the survey", o.link), ...(o.thanks ? [callout("As a thank you", o.thanks)] : []), p("Thank you, and happy sending.<br>The Delivrie team", { html: true })],
});

// ------------------------------------------------------------ Figma "System emails" 1.5, 2.4, 2.5, 2.6, 3.1
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

/** 1.5 Password changed: sent right after someone sets a new password (Profile, or the reset-password page). */
export const passwordChanged = (o: { email: string; time: string; device?: string | null }) => renderEmail({
  subject: "Your Delivrie password was changed", preheader: "If this wasn’t you, contact support straight away.", illustration: "shield", headline: "Password changed",
  blocks: [p(`The password for ${o.email} was changed on ${when(o.time)}${o.device ? ` from ${o.device}` : ""}. If this wasn’t you, reset your password at ${SITE.replace("https://", "")}/reset and contact support@delivrie.io.`)],
});

/** 2.4 Sending paused for spam complaints (the Figma "Broadcasts paused" email; Delivrie pauses all sending). */
export const complaintsPaused = (o: { team: string; rate: number; limit: number }) => renderEmail({
  subject: `Sending paused for ${o.team}`, preheader: `Spam complaints reached ${pct(o.rate, 2)}.`, illustration: "shield", headline: "Sending paused",
  blocks: [p(`Spam complaints reached ${pct(o.rate, 2)} for ${o.team}, above the ${pct(o.limit, 2)} limit. Sending is paused and queued emails wait until it resumes. Clean your list, then reply to this email to resume.`), button("Review list", `${SITE}/contacts`)],
});

/** 2.5 Approval needed: an API key or connected app (often an AI agent) tried to send to more people than it may without a person. */
export const approvalNeeded = (o: { who: string; subject: string; recipients: number; threshold: number }) => renderEmail({
  subject: `Approval needed: ${o.subject}`, preheader: "Nothing goes out until someone approves.", illustration: "shield", headline: "Approval needed",
  blocks: [p(`${o.who} wants to send “${o.subject}” to ${n(o.recipients)} ${o.recipients === 1 ? "person" : "people"}. Sends over ${n(o.threshold)} people need approval. Nothing goes out until someone approves.`), button("Review", `${SITE}/emails?status=held`)],
});

/** 2.6 Weekly digest: last week's numbers for one team. */
export const weeklyDigest = (o: { team: string; sent: number; delivered: number; opened: number; used: number; limit?: number | null }) => renderEmail({
  subject: `Your week on Delivrie · ${o.team}`, preheader: `${n(o.sent)} emails sent last week.`, illustration: "gauge", headline: "Your week",
  blocks: [p(`${n(o.sent)} emails sent, ${o.sent ? pct(o.delivered / o.sent) : "0%"} delivered, ${o.sent ? pct(o.opened / o.sent) : "0%"} opened.${o.limit ? ` You’ve used ${n(o.used)} of ${n(o.limit)} emails this month.` : ` ${n(o.used)} emails sent this month.`}`), button("Open Insights", `${SITE}/metrics`)],
});

/** 3.1 Daily quota exceeded: the first time in a UTC day that a team's send is refused for its daily limit. */
export const dailyQuota = (o: { team: string; limit: number; plan: string; free: boolean }) => renderEmail({
  subject: "Daily quota exceeded", preheader: "New emails won’t send until midnight UTC.", illustration: "gauge", headline: "Daily quota exceeded",
  blocks: [p(`You have reached 100% of your daily quota of ${n(o.limit)} emails for the team ${o.team}. New emails won’t be sent until midnight UTC.${o.free ? " Upgrade your plan to raise the daily limit." : " Upgrade to Pro to remove the daily limit."}`), button("Manage plan", `${SITE}/billing`)],
});

export type { Rendered };
