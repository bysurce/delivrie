// Known scam patterns (Admin → Abuse rules), and how Delivrie learns them.
//
// Every time an account is banned for scams (abuse_guard.ts banTeam), learnFromBan reads what it sent or tried to
// send and turns the fingerprints into rules: the hosts its links point at, short links in full, its sending domains,
// and the subjects of its flagged emails. From then on a single match anywhere (an email, a draft, an AI prompt, a new
// domain) is treated as a scam and the account is banned on the spot. The same ring coming back under a new name with
// the same phishing page or the same subject line gets nowhere.
//
// Links to big, shared services (Google, Apple, Amazon's click tracking, link shorteners as a whole, …) are never
// learned as hosts; short links are learned as the exact short URL instead.

import { type AbuseRule, scanOutbound } from "./outbound_scan.ts";
import { db } from "./util.ts";

let cache: { at: number; rules: AbuseRule[] } = { at: 0, rules: [] };
export async function activeRules(): Promise<AbuseRule[]> {
  if (Date.now() - cache.at < 60_000) return cache.rules;
  const { data } = await db.from("abuse_rules").select("id,kind,value").eq("active", true).limit(5000);
  cache = { at: Date.now(), rules: (data || []) as AbuseRule[] };
  return cache.rules;
}
export function forgetRules() { cache.at = 0; }
export async function countHits(ids?: string[]) {
  if (ids?.length) await db.rpc("abuse_rule_hits", { p_ids: ids }).then(() => {}, () => {});
}

const SHARED_HOSTS = /(^|\.)(google\.com|googleapis\.com|unlayer\.com|stripo\.email|beefree\.io|bee-plugin\.com|mjml\.io|mailjet\.com|klaviyo\.com|hubspot\.com|hs-sites\.com|hubspotusercontent[a-z0-9-]*\.net|sendinblue\.com|brevo\.com|constantcontact\.com|convertkit\.com|kit\.com|beehiiv\.com|resend\.com|postmarkapp\.com|mailgun\.org|sparkpost\.com|cloudinary\.com|imgix\.net|bing\.com|bing\.net|msn\.com|yahoo\.com|yimg\.com|duckduckgo\.com|pinimg\.com|pinterest\.com|fbcdn\.net|cdninstagram\.com|twimg\.com|ggpht\.com|wikimedia\.org|akamaihd\.net|akamaized\.net|fastly\.net|jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|gmail\.com|mailchi\.mp|medium\.com|substack\.com|reddit\.com|redd\.it|spotify\.com|apple\.co|gstatic\.com|googleusercontent\.com|youtube\.com|youtu\.be|apple\.com|icloud\.com|microsoft\.com|office\.com|live\.com|outlook\.com|facebook\.com|fb\.com|instagram\.com|whatsapp\.com|wa\.me|twitter\.com|x\.com|t\.me|telegram\.org|linkedin\.com|tiktok\.com|github\.com|gitlab\.com|amazonaws\.com|awstrack\.me|amazon\.com|cloudfront\.net|cloudflare\.com|vercel\.app|netlify\.app|supabase\.co|stripe\.com|paypal\.com|w3\.org|schema\.org|gravatar\.com|wikipedia\.org|delivrie\.io|delivrie\.co|mailchimp\.com|list-manage\.com|sendgrid\.net|imgur\.com|unsplash\.com|wordpress\.com|wp\.com|shopify\.com|myshopify\.com|wix\.com|squarespace\.com|canva\.com|notion\.so|dropbox\.com|zoom\.us|calendly\.com|typeform\.com|example\.com)$/i;
const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|rb\.gy|ow\.ly|s\.id|t\.ly|tiny\.cc|buff\.ly|lnkd\.in|shorte\.st|adf\.ly|bl\.ink|v\.gd|qr\.ae|goo\.su|clck\.ru|redirise\.com|linktr\.ee|shorturl\.gg|u\.to|urlz\.fr|tiny\.one|surl\.li|short\.gy|bitly\.com|x\.gd|n9\.cl|lnk\.bio)$/i;
const normUrl = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");

function linksOf(html: string | null, text: string | null): string[] {
  const out: string[] = [];
  for (const m of `${html || ""} ${text || ""}`.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) out.push(m[0]);
  return out;
}

/** Turns a banned account's mail into rules. Returns how many new rules it added. */
export async function learnFromBan(teamId: string, teamName: string, days = 14): Promise<number> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data: mails } = await db.from("emails").select("subject,html,text,screening").eq("team_id", teamId).eq("direction", "outbound").gte("created_at", since).order("created_at", { ascending: false }).limit(300);
  const { data: doms } = await db.from("domains").select("name").eq("team_id", teamId);
  const rules = new Map<string, { kind: AbuseRule["kind"]; value: string }>();
  const put = (kind: AbuseRule["kind"], value: string) => { value = value.trim().toLowerCase(); if (value.length >= 4) rules.set(`${kind}|${value}`, { kind, value }); };
  for (const d of doms || []) if (!SHARED_HOSTS.test(d.name)) put("sender_domain", d.name);
  for (const m of mails || []) {
    for (const u of linksOf(m.html, m.text)) {
      let host = "";
      try { host = new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { continue; }
      if (SHARED_HOSTS.test(host)) continue;
      if (SHORTENERS.test(host)) { const n = normUrl(u); if (n.split("/").length > 1 && n.length > host.length + 3) put("url", n); }
      else put("link_host", host);
    }
    // Subjects only from mail that reads as a scam (flagged when sent, or scored now), so "test" or "Hello" never
    // become rules.
    const flagged = (m.screening?.verdict && m.screening.verdict !== "clean") || scanOutbound({ subject: m.subject, html: m.html, text: m.text }).verdict !== "clean";
    const subj = String(m.subject || "").replace(/\s+/g, " ").trim();
    if (flagged && subj.length >= 12 && !/^(re|fwd?):/i.test(subj)) put("subject", subj);
  }
  if (!rules.size) return 0;
  const rows = [...rules.values()].slice(0, 200).map((r) => ({ ...r, source: "auto", team_id: teamId, note: `Learned from ${teamName}` }));
  const { data } = await db.from("abuse_rules").upsert(rows, { onConflict: "kind,value", ignoreDuplicates: true }).select("id");
  forgetRules();
  return data?.length || 0;
}

/** A new sending domain that a banned account used (or that a learned rule names) is refused straight away. */
export async function domainIsKnownScam(name: string): Promise<string | null> {
  const rules = await activeRules();
  const n = name.toLowerCase();
  const r = rules.find((x) => (x.kind === "sender_domain" || x.kind === "link_host") && (n === x.value || n.endsWith("." + x.value)));
  return r ? `${r.kind.replace("_", " ")}: ${r.value}` : null;
}

