// Risk score: every workspace gets 0–100, four parts of 25 each.
//   Volume   – how much it sends against its age and its own history; bounces and spam complaints.
//   Content  – what it sends: impersonating a brand or bank, money-owed lures, phishing patterns (outbound_scan.ts).
//   Sign-up  – the sign-up email (random letters and digits, disposable), how fast it went from sign-up to a domain
//              and a bulk send, and whether it shares a browser or network with a banned account.
//   Domain   – does it make sense that this account owns its sending domain: unrelated to its name and email,
//              brand or login words, high-abuse endings, freshly registered, a known scam domain.
// 75 or more: banned automatically. 50–74: flagged for a person to look at, never banned by the score alone.
// Trusted senders and Delivrie's own workspaces are scored for the record but never acted on.
import { type Any, db, domainOf } from "./util.ts";
import type { OutboundScan } from "./outbound_scan.ts";
import { domainIsKnownScam } from "./abuse_rules.ts";

export const BAN_AT = 75, WATCH_AT = 50;

export type RiskPart = { score: number; reasons: string[] };
export type Risk = { total: number; volume: RiskPart; content: RiskPart; signup: RiskPart; domain: RiskPart; at: string };

export const RISKY_TLDS = new Set(["fit", "site", "click", "top", "xyz", "online", "shop", "store", "icu", "buzz", "cyou", "sbs", "cfd", "monster", "rest", "lol", "quest", "bond", "zip", "mov", "work", "support", "live", "life", "info", "biz", "club", "vip", "win", "loan", "bid", "today", "fun", "space", "pw", "tk", "ml", "ga", "cf", "gq"]);
export const PHISHY_WORDS = /(^|[.-])(secure|verify|verification|login|signin|account|update|support|billing|wallet|auth|confirm|security|alert|unlock|recovery|helpdesk|customer-?care|pay|payment|refund|invoice|toll|parcel|delivery|tracking)([.-]|$)/;
export const BRAND_WORDS = ["paypal", "apple", "icloud", "microsoft", "office365", "outlook", "netflix", "amazon", "google", "facebook", "instagram", "whatsapp", "coinbase", "binance", "metamask", "dhl", "fedex", "usps", "royalmail", "linkt", "ezpass", "auspost", "chase", "wellsfargo", "hsbc", "barclays", "santander", "creditagricole", "hmrc", "irs", "gtbank", "zenithbank", "opay", "palmpay"];
const FREEMAIL = /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|aol|proton|protonmail|gmx|mail|yandex|zoho|qq|163|126)\.[a-z.]+$/i;
const CELEBS = /(neymar|ronaldo|messi|mbappe|beckham|jordan|kobe|lebron|trump|elon|musk|krishna)/i;
const KEYBOARD = /(azerty|qwerty|asdf|zxcv|qwer)/i;

const cap = (p: RiskPart) => ({ score: Math.max(0, Math.min(25, Math.round(p.score))), reasons: p.reasons });
const part = (): RiskPart => ({ score: 0, reasons: [] });
const hours = (a?: string | null, b?: string | null) => a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 36e5 : null;
const tokens = (s: string) => (s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").match(/[a-z]{3,}/g) || []);
/** Do two names share something meaningful ("sellitoffnowadm" and "sellitoffnow", "tymelog" and "Tyme")? */
function related(a: string, b: string) {
  const A = a.toLowerCase().replace(/[^a-z0-9]/g, ""), B = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (A.length < 3 || B.length < 3) return false;
  if (A.includes(B) || B.includes(A)) return true;
  for (const t of tokens(a)) if (t.length >= 4 && B.includes(t)) return true;
  for (const t of tokens(b)) if (t.length >= 4 && A.includes(t)) return true;
  // a shared start of 4+ letters ("tyme" / "tymelog")
  let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
  return i >= 4;
}
const registrable = (d: string) => { const p = d.toLowerCase().split("."); return p.length > 2 && p[p.length - 2].length <= 3 ? p.slice(-3).join(".") : p.slice(-2).join("."); };

export type RiskInput = {
  stats: Any;                    // team_risk_stats()
  scan?: OutboundScan | null;    // content being sent right now, if any
  disposable?: boolean;
  registered?: Record<string, Date | null>; // domain → registration date (RDAP), when known
  knownScam?: Record<string, string | null>;
  now?: Date;
};

/** Pure scoring: no database access, so it can be tested and backtested. */
export function scoreRisk(inp: RiskInput): Risk {
  const s = inp.stats || {}, now = inp.now || new Date();
  const ageDays = s.created_at ? (now.getTime() - new Date(s.created_at).getTime()) / 864e5 : 999;
  const email = String(s.email || "").toLowerCase(), local = email.split("@")[0] || "";
  const name = String(s.name || "");
  const doms: Any[] = s.domains || [];

  // ---- Volume
  const v = part();
  const peak = Number(s.peak_hour || 0);
  const peakAgeDays = s.peak_hour_at && s.created_at ? (new Date(s.peak_hour_at).getTime() - new Date(s.created_at).getTime()) / 864e5 : null;
  if (peak >= 50 && peakAgeDays !== null && peakAgeDays < 3) {
    const pts = peak >= 500 ? 20 : peak >= 200 ? 16 : peak >= 100 ? 12 : 7;
    v.score += pts; v.reasons.push(`${peak.toLocaleString("en-US")} emails in one hour within ${peakAgeDays < 1 ? "a day" : Math.ceil(peakAgeDays) + " days"} of signing up`);
  } else if (peak >= 300 && peak > 6 * Math.max(1, Number(s.usual_hourly || 0))) {
    v.score += 8; v.reasons.push(`Sudden jump: ${peak.toLocaleString("en-US")} emails in one hour against about ${Math.round(Number(s.usual_hourly || 0))} usually`);
  }
  const n = Number(s.recent_n || 0), b = Number(s.recent_bounced || 0), c = Number(s.recent_complained || 0);
  if (n >= 20) {
    const br = b / n;
    if (br >= 0.08) { v.score += 7; v.reasons.push(`${(br * 100).toFixed(0)}% of recent emails bounced`); }
    else if (br >= 0.04) { v.score += 4; v.reasons.push(`${(br * 100).toFixed(1)}% of recent emails bounced`); }
    const cr = c / n;
    if (c >= 2 && cr >= 0.003) { v.score += 7; v.reasons.push(`${c} spam complaints in the last ${n} emails`); }
  }
  const cw1 = Number(s.complaints_week1 || 0);
  if (cw1 >= 1 && !v.reasons.some((r) => r.includes("complaint"))) { v.score += cw1 >= 5 ? 7 : 4; v.reasons.push(`${cw1} spam complaint${cw1 === 1 ? "" : "s"} in its first week`); }

  // ---- Content
  const ct = part();
  const scanScore = Math.max(Number(inp.scan?.score || 0), Number(s.max_screen || 0));
  if (scanScore > 0) {
    ct.score += Math.min(25, scanScore * 2.3);
    const why = inp.scan?.reasons?.length ? inp.scan.reasons.slice(0, 3).join("; ") : "Earlier emails were flagged by screening";
    ct.reasons.push(`Screening score ${scanScore}: ${why}`);
  }
  if (inp.scan?.rules?.length) { ct.score = 25; ct.reasons.push("Matches a known scam pattern learned from a banned account"); }
  if (Number(s.held_spam || 0) > 0) { ct.score += 5; ct.reasons.push(`${s.held_spam} email${s.held_spam === 1 ? "" : "s"} held as spam this week`); }

  // ---- Sign-up
  const su = part();
  if (inp.disposable) { su.score += 15; su.reasons.push(`Signed up with a disposable address (${email})`); }
  const digits = (local.match(/\d/g) || []).length, trailing = (local.match(/\d+$/) || [""])[0].length;
  if (digits >= 5) { su.score += 8; su.reasons.push(`Sign-up email is mostly random digits (${email})`); }
  else if (trailing >= 3) { su.score += 5; su.reasons.push(`Sign-up email ends in a string of digits (${email})`); }
  else if (trailing >= 2) { su.score += 3; su.reasons.push(`Sign-up email ends in digits (${email})`); }
  if (CELEBS.test(local) || KEYBOARD.test(local)) { su.score += 4; su.reasons.push(`Sign-up email looks made up (${email})`); }
  const ownsName = doms.some((d) => related(local, registrable(d.name))) || related(local, name) || (!FREEMAIL.test(email) && doms.some((d) => registrable(d.name) === registrable(domainOf(email) || "")));
  if (FREEMAIL.test(email) && !ownsName && (su.score > 0 || doms.length)) { su.score += 3; su.reasons.push("Free email address with no link to the workspace or its domain"); }
  const firstDomain = doms.map((d) => d.created_at).sort()[0];
  const toDomain = hours(s.created_at, firstDomain);
  if (toDomain !== null && toDomain < 0.25) { su.score += 3; su.reasons.push(`Added a sending domain ${Math.max(1, Math.round(toDomain * 60))} minutes after signing up`); }
  const toBulk = hours(s.created_at, s.first_bulk_at);
  if (toBulk !== null && toBulk < 24) { su.score += 9; su.reasons.push(`Started bulk sending ${toBulk < 1 ? "within the hour" : Math.round(toBulk) + " hours"} after signing up`); }
  else if (toBulk !== null && toBulk < 72) { su.score += 4; su.reasons.push(`Started bulk sending ${Math.round(toBulk)} hours after signing up`); }
  if (s.linked_banned) { su.score += 15; su.reasons.push("Signed in from the same browser or network as a banned account"); }
  if (name.trim().length <= 2) { su.score += 2; su.reasons.push(`Workspace has no real name ("${name}")`); }

  // ---- Domain ownership
  const dm = part();
  for (const d of doms) {
    const reg = registrable(d.name), label = reg.split(".")[0], tld = reg.split(".").pop() || "";
    if (inp.knownScam?.[d.name]) { dm.score = 25; dm.reasons.push(`${d.name} was used by a banned scammer`); continue; }
    const brand = BRAND_WORDS.find((w) => label.replace(/-/g, "").includes(w));
    if (brand) { dm.score += 15; dm.reasons.push(`${d.name} uses the name "${brand}"`); }
    if (PHISHY_WORDS.test(label)) { dm.score += 6; dm.reasons.push(`${d.name} is named like a payment, login or delivery page`); }
    if (RISKY_TLDS.has(tld)) { dm.score += 5; dm.reasons.push(`${d.name} uses a high-abuse ending (.${tld})`); }
    const r = inp.registered?.[d.name];
    if (r) { const days = (now.getTime() - r.getTime()) / 864e5; if (days < 7) { dm.score += 10; dm.reasons.push(`${reg} was registered ${Math.max(0, Math.round(days))} days ago`); } else if (days < 30) { dm.score += 6; dm.reasons.push(`${reg} was registered ${Math.round(days)} days ago`); } }
    if (!related(label, name) && !related(label, local) && !(registrable(domainOf(email) || "") === reg)) { dm.score += 8; dm.reasons.push(`${d.name} has nothing to do with the workspace name ("${name}") or the sign-up email`); }
  }
  // Sending in a brand's name from a domain that isn't the brand's (the "Linkt <Linkt@pay-city.com>" pattern).
  const imp = (inp.scan?.reasons || []).find((r) => /^Sender name says/.test(r));
  if (imp) { dm.score += 8; dm.reasons.push(imp); }
  if (!doms.length && Number(s.sent_total || 0) >= 100) { dm.score += 10; dm.reasons.push("Sends in bulk without its own verified domain"); }

  const out = { volume: cap(v), content: cap(ct), signup: cap(su), domain: cap(dm) };
  return { total: out.volume.score + out.content.score + out.signup.score + out.domain.score, ...out, at: now.toISOString() };
}

/** Score a workspace from the database (and the content being sent now, if any), and save the result on it. */
export async function computeRisk(teamId: string, scan?: OutboundScan | null, registeredLookup?: (d: string) => Promise<Date | null>): Promise<Risk | null> {
  const { data: stats } = await db.rpc("team_risk_stats", { p_team: teamId });
  if (!stats) return null;
  const { data: disposable } = stats.email ? await db.rpc("email_is_disposable", { p_email: stats.email }) : { data: false };
  const registered: Record<string, Date | null> = {}, knownScam: Record<string, string | null> = {};
  for (const d of (stats.domains || []).slice(0, 5)) {
    knownScam[d.name] = await domainIsKnownScam(d.name).catch(() => null);
    // Registration dates only matter while a domain is new to us; look them up for domains added in the last 30 days.
    if (registeredLookup && Date.now() - new Date(d.created_at).getTime() < 30 * 864e5) registered[d.name] = await registeredLookup(registrable(d.name)).catch(() => null);
  }
  const risk = scoreRisk({ stats, scan, disposable: disposable === true, registered, knownScam });
  const { volume, content, signup, domain, total, at } = risk;
  await db.from("teams").update({ risk_score: total, risk_parts: { volume, content, signup, domain }, risk_at: at }).eq("id", teamId);
  return risk;
}

/** One line for alerts and the audit log: "82/100 (volume 18, content 25, sign-up 22, domain 17)". */
export const riskLine = (r: Risk) => `${r.total}/100 (volume ${r.volume.score}, content ${r.content.score}, sign-up ${r.signup.score}, domain ${r.domain.score})`;
export const riskReasons = (r: Risk) => [...r.volume.reasons, ...r.content.reasons, ...r.signup.reasons, ...r.domain.reasons];
