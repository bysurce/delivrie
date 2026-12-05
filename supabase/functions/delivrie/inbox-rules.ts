// Per-inbox settings that apply when mail is sent from or arrives at an inbox's address: who it may email or hear
// from (allow and block lists), its display name and signature, and whether it's deactivated.
import { type Any, bad, db, emailOnly, HttpError } from "./util.ts";

export interface Rules { allow: string[]; block: string[] }
const MAX_RULES = 1000;
const DOMAIN_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const ADDR_RE = /^[^\s@<>()",;:]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** Validates { allow, block } from a request: email addresses or domains (a domain also covers its subdomains). */
export function normRules(input: Any, which: string): Rules {
  if (input == null) return { allow: [], block: [] };
  if (typeof input !== "object" || Array.isArray(input)) throw bad(`${which} must be an object like { "allow": [...], "block": [...] }`);
  const list = (v: Any, k: string) => {
    if (v == null) return [];
    if (!Array.isArray(v)) throw bad(`${which}.${k} must be a list of email addresses or domains`);
    if (v.length > MAX_RULES) throw bad(`${which}.${k} can have up to ${MAX_RULES} entries`);
    const out = [...new Set(v.map((x: Any) => String(x ?? "").trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
    for (const x of out) if (!ADDR_RE.test(x) && !DOMAIN_RE.test(x)) throw bad(`${which}.${k}: "${x}" isn't an email address or a domain`);
    return out;
  };
  return { allow: list(input.allow, "allow"), block: list(input.block, "block") };
}

const matches = (entry: string, addr: string) => {
  if (entry.includes("@")) return entry === addr;
  const dom = addr.split("@")[1] || "";
  const e = entry.replace(/^\*\./, "");
  return dom === e || dom.endsWith("." + e);
};
/** Block wins; with an allow list, only listed addresses and domains get through. */
export function allowedBy(rules: Any, address: string): boolean {
  const a = emailOnly(String(address || "")).toLowerCase();
  const allow: string[] = rules?.allow || [], block: string[] = rules?.block || [];
  if (block.some((e) => matches(e, a))) return false;
  if (allow.length && !allow.some((e) => matches(e, a))) return false;
  return true;
}

export const isDeactivated = (i: Any) => !!i && (!!i.deactivated_at || (!!i.deactivate_at && new Date(i.deactivate_at).getTime() <= Date.now()));
export const inboxStatus = (i: Any) => isDeactivated(i) ? "deactivated" : "active";

/** The team's inbox for this address, if there is one. */
export async function inboxForAddress(teamId: string, address: string) {
  const a = emailOnly(String(address || "")).toLowerCase();
  if (!a) return null;
  const { data } = await db.from("inboxes").select("*").eq("team_id", teamId).eq("address", a).maybeSingle();
  return data || null;
}

/** Sending from an inbox's address: it must be active, and every recipient must pass its send list. */
export function checkInboxSend(i: Any, recipients: string[]) {
  if (isDeactivated(i)) throw new HttpError(403, "inbox_deactivated", `${i.address} is deactivated. Reactivate it to send from it.`);
  const refused = recipients.filter((r) => !allowedBy(i.send_rules, r));
  if (refused.length) throw new HttpError(403, "recipient_not_allowed", `${i.address} isn't allowed to email ${refused.slice(0, 3).map((r) => emailOnly(r)).join(", ")}${refused.length > 3 ? ` and ${refused.length - 3} more` : ""} (the inbox's send list).`);
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Adds the inbox's signature to the text and HTML (once: not if the body already ends with it). */
export function withSignature(i: Any, html: string | null, text: string | null) {
  const st = String(i?.signature_text || "").trim(), sh = String(i?.signature_html || "").trim();
  if (!st && !sh) return { html, text };
  if (text != null && st && !text.includes(st)) text = `${text.replace(/\s+$/, "")}\n\n-- \n${st}`;
  if (html != null && (sh || st)) {
    const sig = sh || escHtml(st).replace(/\n/g, "<br>");
    if (!html.includes(sig)) {
      const block = `<div class="delivrie-signature" style="margin-top:16px">${sig}</div>`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${block}</body>`) : html + block;
    }
  }
  return { html, text };
}
/** "Name <address>" using the inbox's display name when the sender didn't give one. */
export function withDisplayName(i: Any, from: string) {
  if (!i?.display_name || /<[^>]+>/.test(from)) return from;
  const name = String(i.display_name).replace(/["\\]/g, "").trim();
  return name ? `${name} <${emailOnly(from)}>` : from;
}
