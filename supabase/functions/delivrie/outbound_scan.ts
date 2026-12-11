// Outbound content screening for UNPROVEN senders (accounts under a couple of weeks old). It runs in the send path,
// before an email is accepted, as pure pattern matching — no AI call, so it's fast and free and can't be argued with.
// The point is to stop the *first* phishing/scam blast from a fresh fraudulent signup before it ever reaches Amazon
// SES, because on a shared sending pool one such blast is enough to poison every customer's reputation (the November
// 2026 outage). Reactive breakers only fire after complaints come back from Amazon minutes-to-hours later, by which
// point the damage is done; this catches the content up front.
//
// The hard part is not flagging legitimate mail: "verify your email" and "reset your password" are the most common
// *legitimate* transactional emails, so they are deliberately NOT triggers. We key only on signals that effectively
// never appear in real transactional mail:
//   - crypto wallet / seed-phrase harvesting
//   - prize / lottery / gift-card scams
//   - brand IMPERSONATION: a heavily-phished brand named in the From display-name or Subject (not the body, where
//     "Sign in with Google" is normal) combined with an account-threat or verify-or-lose-it urgency lure
// A "review" verdict holds the whole account for a human look — a pause, not a rate limit, so legitimate senders are
// never throttled; they only trip this on genuinely scam-shaped content, which is rare for a real business.

export type OutboundScan = { verdict: "clean" | "review"; score: number; reasons: string[] };

// Heavily-impersonated brands. Matched only in the From display-name and Subject, so a legitimate "pay with PayPal"
// line in a body doesn't count. A sender that legitimately IS the brand (its domain contains the brand) is excused.
const BRANDS = [
  "paypal", "apple", "icloud", "apple id", "microsoft", "office 365", "office365", "outlook", "onedrive",
  "netflix", "amazon", "prime video", "coinbase", "binance", "metamask", "blockchain", "kraken", "crypto.com",
  "wells fargo", "chase", "bank of america", "citibank", "citi", "hsbc", "barclays", "lloyds", "santander", "revolut",
  "dhl", "fedex", "ups", "usps", "royal mail", "an post", "irs", "hmrc", "docusign", "geek squad", "norton", "mcafee",
  "instagram", "whatsapp", "facebook", "meta", "linkedin", "disney+", "spotify", "steam", "nintendo", "roblox",
];

const HIGH: [RegExp, string][] = [
  [/\b(seed|recovery|mnemonic|secret)\s+phrase\b/i, "Asks for a crypto seed/recovery phrase"],
  [/\bprivate\s+keys?\b/i, "Mentions a crypto private key"],
  [/\b(connect|validate|verify|restore|sync|unlock|import|activate)\b[^.\n]{0,30}\b(wallet|metamask|ledger|trezor|phantom)\b/i, "Crypto wallet-connect lure"],
  [/\bwallet\b[^.\n]{0,20}\b(validation|verification|sync|restore|recovery|suspended|frozen|locked)\b/i, "Crypto wallet security lure"],
  [/\byou(?:'ve| have| are)?\s*(been\s+)?(selected|chosen)\b[^.\n]{0,30}\b(win|won|prize|reward)\b/i, "Prize-selection scam"],
  [/\byou(?:'ve| have)\s+won\b/i, "“You have won” lure"],
  [/\bclaim\s+your\s+(prize|reward|winnings|bonus|payout|inheritance)\b/i, "“Claim your prize/reward” lure"],
  [/\b(lottery|lucky\s+draw|prize\s+draw|sweepstake|jackpot)\b/i, "Lottery/sweepstake language"],
  [/\b(redeem|claim|activate|collect)\b[^.\n]{0,30}\bgift\s*cards?\b/i, "Gift-card scam"],
];

const THREAT = /\b(your\s+)?(account|wallet|payment|card|subscription|membership|mailbox|profile)\b[^.\n]{0,30}\b(suspend|lock|disabl|restrict|limit|deactivat|clos(e|ed|ing)|terminat|on hold|compromis|unauthoriz|frozen|expir)/i;
const SUSPICIOUS = /\b(unusual|suspicious|unauthorized|unrecognized)\b[^.\n]{0,20}\b(activity|sign.?in|log.?in|login|access|transaction|attempt|device)\b/i;
const VERIFY_ACTION = /\b(verify|confirm|update|validate|reactivate|restore|re.?activate|re.?confirm)\b[^.\n]{0,40}\b(account|identity|payment|billing|card|bank|details|information|credentials|password|login)\b/i;
const URGENCY = /\b(within\s+\d+\s*(hours?|hrs?|days?|minutes?)|immediately|right\s+away|as\s+soon\s+as\s+possible|or\s+(your|the|it|this)|will\s+be\s+(suspend|lock|clos|terminat|delet|restrict|disabl)|failure\s+to|avoid\s+(suspension|closure|deactivation)|before\s+it('s| is)?\s+too\s+late|urgent(ly)?|final\s+(notice|warning|reminder))\b/i;

/** Pulls visible-ish text and the set of link host names out of an HTML body. */
function fromHtml(html: string): { text: string; linkHosts: string[] } {
  const hosts = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']?\s*(https?:\/\/[^"'>\s]+)/gi)) {
    try { hosts.add(new URL(m[1]).hostname.toLowerCase().replace(/^www\./, "")); } catch { /* skip bad url */ }
  }
  const text = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\s+/g, " ");
  return { text, linkHosts: [...hosts] };
}

const registrable = (host: string) => host.split(".").slice(-2).join(".");

/**
 * Screens one outbound email's content. `fromName` is the display name, `fromDomain` the sender's domain, and
 * `ownDomains` the account's own verified domains (links to those don't count as external). Returns "review" when the
 * content is scam-shaped enough to hold the account for a human look.
 */
export function scanOutbound(input: {
  subject?: string | null; html?: string | null; text?: string | null;
  fromName?: string | null; fromDomain?: string | null; ownDomains?: string[];
}): OutboundScan {
  const subject = (input.subject || "").toLowerCase();
  const fromName = (input.fromName || "").toLowerCase();
  const htmlParsed = input.html ? fromHtml(input.html) : { text: "", linkHosts: [] as string[] };
  const bodyText = ((input.text || "") + " " + htmlParsed.text).toLowerCase();
  const haystack = subject + " \n " + bodyText;
  const ownRegs = new Set((input.ownDomains || []).map(registrable).filter(Boolean));
  const senderReg = input.fromDomain ? registrable(input.fromDomain.toLowerCase()) : "";
  if (senderReg) ownRegs.add(senderReg);

  const reasons: string[] = [];
  let score = 0;

  for (const [re, why] of HIGH) if (re.test(haystack)) { score += 5; reasons.push(why); }

  // Brand impersonation: brand named in From-name or Subject, and the sender isn't that brand.
  const headerText = fromName + " " + subject;
  const brand = BRANDS.find((b) => headerText.includes(b) && !senderReg.includes(b.replace(/[^a-z0-9]/g, "")));
  if (brand) { score += 2; reasons.push(`Names "${brand}" in the sender/subject but isn't sent from its domain`); }

  const threat = THREAT.test(haystack) || SUSPICIOUS.test(haystack);
  if (threat) { score += 2; reasons.push("Account-security scare (suspended / unusual activity)"); }

  const verifyUrgency = VERIFY_ACTION.test(haystack) && URGENCY.test(haystack);
  if (verifyUrgency) { score += 2; reasons.push("Verify-or-lose-access urgency"); }

  // A link to a domain unrelated to the sender, next to a security lure, is the classic phishing shape.
  const external = htmlParsed.linkHosts.filter((h) => { const r = registrable(h); return r && ![...ownRegs].some((o) => r === o); });
  if (external.length && (threat || verifyUrgency)) { score += 2; reasons.push(`Links to an unrelated domain (${external[0]}) alongside a security lure`); }

  // Brand impersonation that comes with a lure is near-certain phishing: nudge it over the line.
  if (brand && (threat || verifyUrgency || external.length)) { score += 2; reasons.push("Brand impersonation combined with a security lure"); }

  return { verdict: score >= 5 ? "review" : "clean", score, reasons };
}
