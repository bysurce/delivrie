import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// deno-lint-ignore no-explicit-any
export type Any = any;
const env = (k: string) => Deno.env.get(k) ?? "";

export const SUPABASE_URL = env("SUPABASE_URL");
export const db = createClient(SUPABASE_URL, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
export const APP_URL = (env("APP_URL") || "https://delivrie.io").replace(/\/$/, "");
export const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/delivrie`;
/** Optional platform sender used for onboarding, invites and system mail, e.g. "Delivrie <onboarding@mail.example.com>" */
export const SYSTEM_FROM = env("SYSTEM_FROM");
export const SYSTEM_REGION = env("SYSTEM_REGION") || "eu-west-1";
export const ENFORCE_LIMITS = env("ENFORCE_LIMITS") === "true";
console.log(`plan limits ${ENFORCE_LIMITS ? "enforced" : "NOT enforced (ENFORCE_LIMITS is not true)"}`);

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-team-id, idempotency-key, x-client-info, apikey, user-agent, x-support-token, x-device-id",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "access-control-max-age": "86400",
  // So browser code can read when to retry after a 429 or 503.
  "access-control-expose-headers": "retry-after",
};

export class HttpError extends Error {
  status: number; name: string;
  /** Seconds until retrying can work: sent as Retry-After. Without it, errorJson works it out from the error's name. */
  retryAfter?: number;
  constructor(status: number, name: string, message: string, retryAfter?: number) { super(message); this.status = status; this.name = name; this.retryAfter = retryAfter; }
}

// ---------------------------------------------------------------- Retry-After
/** Seconds until the current fixed window of `windowS` seconds ends (the windows rate_hit counts in). */
export const windowLeft = (windowS: number) => Math.max(1, Math.ceil(windowS - (Date.now() / 1000) % windowS));
/** Seconds until midnight UTC, when daily limits reset. */
export const untilTomorrowUtc = () => windowLeft(86400);
/** Seconds until the 1st of next month (UTC), when monthly limits reset. */
export function untilNextMonthUtc() {
  const n = new Date(), next = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
  return Math.max(1, Math.ceil((next - n.getTime()) / 1000));
}
/**
 * When a 429 or 503 can be retried, in seconds. An error that says so (retryAfter) wins; otherwise it's worked out from
 * the name, and from the message for the key limits, which are either daily or monthly. Null = waiting won't help (a
 * spending cap only a person can raise), so no header is sent.
 */
function retryAfterFor(e: HttpError): number | null {
  if (e.retryAfter) return e.retryAfter;
  if (e.status === 503) return 5;
  if (e.status !== 429) return null;
  switch (e.name) {
    case "rate_limit_exceeded": return 1;
    case "too_many_failures": return windowLeft(900);
    case "daily_quota_exceeded": case "agent_address_limit_reached": return untilTomorrowUtc();
    case "monthly_quota_exceeded": return untilNextMonthUtc();
    case "key_limit_reached": return / a month/.test(e.message) ? untilNextMonthUtc() : untilTomorrowUtc();
    case "ai_limit_reached": return untilNextMonthUtc();
    case "spending_cap_reached": return null;
    default: return 60;
  }
}
export const bad = (msg: string) => new HttpError(422, "validation_error", msg);
export const notFound = (what = "Resource") => new HttpError(404, "not_found", `${what} not found`);
export const forbidden = (msg = "This API key is restricted") => new HttpError(403, "restricted_api_key", msg);

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS, ...extra } });
}
export function errorJson(e: unknown) {
  if (e instanceof HttpError) {
    const wait = retryAfterFor(e);
    return json({ statusCode: e.status, name: e.name, message: e.message }, e.status, wait ? { "retry-after": String(wait) } : {});
  }
  console.error(e);
  return json({ statusCode: 500, name: "application_error", message: (e as Error)?.message || "Internal error" }, 500);
}

const enc = new TextEncoder();
export async function sha256(s: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function randomToken(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function hmacB64(keyBytes: Uint8Array, data: string) {
  const k = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
  return btoa(String.fromCharCode(...sig));
}
export async function hmacUrl(secret: string, data: string) {
  return (await hmacB64(enc.encode(secret), data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 32);
}

/**
 * Counts one request against a limit (`max` per `windowS` seconds, in the database). True = allowed. If the counter
 * can't be reached it retries once and then says no: a limit that switches itself off under load isn't a limit.
 */
export async function rateHit(bucket: string, windowS: number, max: number): Promise<boolean> {
  return (await rateHitStatus(bucket, windowS, max)) === "ok";
}
/** Like rateHit, but says whether a refusal is the limit or the counter being unreachable. */
export async function rateHitStatus(bucket: string, windowS: number, max: number): Promise<"ok" | "limited" | "error"> {
  for (let i = 0; i < 2; i++) {
    try {
      const { data, error } = await db.rpc("rate_hit", { p_bucket: bucket, p_window_s: windowS, p_max: max });
      if (!error) return data === false ? "limited" : "ok";
      console.error("rate limit", bucket.split(":")[0], error.message);
    } catch (e) { console.error("rate limit", bucket.split(":")[0], e); }
  }
  return "error";
}

/** How many hits a bucket has in the current window, without adding one. */
export async function rateCount(bucket: string, windowS: number): Promise<number> {
  const ws = new Date(Math.floor(Date.now() / 1000 / windowS) * windowS * 1000).toISOString();
  const { data } = await db.from("rate_hits").select("n").eq("bucket", bucket).eq("window_start", ws).maybeSingle();
  return Number(data?.n || 0);
}

// Settings are read once a minute at most: a changed or rotated value (a secret, a switch) reaches every running
// server within a minute instead of only new ones.
let _settings: Record<string, string> | null = null, _settingsAt = 0;
export async function setting(key: string): Promise<string> {
  if (!_settings || Date.now() - _settingsAt > 60_000) {
    const { data, error } = await db.from("system_settings").select("key,value");
    if (!error || !_settings) _settings = Object.fromEntries((data || []).map((r: Any) => [r.key, r.value]));
    _settingsAt = Date.now();
  }
  return _settings![key] ?? "";
}
export async function setSetting(key: string, value: string) {
  await db.from("system_settings").upsert({ key, value });
  if (_settings) _settings[key] = value;
}

export function waitUntil(p: Promise<unknown>) {
  const rt = (globalThis as Any).EdgeRuntime;
  const guarded = Promise.resolve(p).catch((e) => console.error("background task failed", e)); // query builders are thenables without .catch
  if (rt?.waitUntil) rt.waitUntil(guarded);
}

// Plan limits from the pricing page. 0 = no limit. Paid plans keep sending past `month` and pay overage.
export const LIMITS: Record<string, { month: number; day: number; domains: number; members: number; webhooks: number; retention_days: number; contacts: number; segments: number; overage: Record<string, number> | null }> = {
  // Free is a sandbox: send to your own team and the test addresses from the shared sender. Workspaces made before
  // SANDBOX_START keep the old Free plan (their own domain, anyone) until FREE_GRACE_END, then must pick a plan.
  free: { month: 4000, day: 133, domains: 1, members: 1, webhooks: 1, retention_days: 30, contacts: 1000, segments: 3, overage: null },
  basic: { month: 8000, day: 0, domains: 1, members: 1, webhooks: 1, retention_days: 30, contacts: 2500, segments: 0, overage: { USD: 45 } },
  starter: { month: 20_000, day: 0, domains: 12, members: 5, webhooks: 10, retention_days: 30, contacts: 5000, segments: 0, overage: { USD: 45 } },
  pro: { month: 60_000, day: 0, domains: 250, members: 5, webhooks: 10, retention_days: 30, contacts: 10_000, segments: 0, overage: { USD: 45 } },
  scale: { month: 100_000, day: 0, domains: 1000, members: 0, webhooks: 0, retention_days: 30, contacts: 25_000, segments: 0, overage: { USD: 40 } },
  enterprise: { month: 0, day: 0, domains: 0, members: 0, webhooks: 0, retention_days: 30, contacts: 0, segments: 0, overage: null },
};
// Marketing add-on: contacts allowed per tier.
/**
 * The shared agent domain: any team can create an instant inbox like my-agent@agents.delivrie.io with no DNS to set
 * up. Delivrie's own team owns the domain row; each inbox on it belongs to the team that made it. Inbound mail is
 * routed by the inbox's address, and only that team can send from it, within AGENT_SEND_DAILY a day per address.
 */
export const AGENT_DOMAIN = (env("AGENT_INBOX_DOMAIN") || "agents.delivrie.io").toLowerCase();
/** Emails a day each agents.delivrie.io address may send, by plan (0 = no daily limit). Your own domains have none. */
const AGENT_SEND_DAILY_BY_PLAN: Record<string, number> = { free: 100, basic: 500, starter: 1000, pro: 2500, scale: 10000, enterprise: 0 };
export const agentSendDaily = (plan: string) => AGENT_SEND_DAILY_BY_PLAN[plan] ?? AGENT_SEND_DAILY_BY_PLAN.free;
export const AGENT_SEND_DAILY = AGENT_SEND_DAILY_BY_PLAN.free;
export const RESERVED_LOCAL_PARTS = new Set(["admin", "administrator", "root", "postmaster", "hostmaster", "webmaster", "abuse", "security",
  "support", "help", "info", "billing", "sales", "legal", "privacy", "noreply", "no-reply", "mailer-daemon", "team", "hello", "contact",
  "agent", "agents", "bot", "test", "www", "mail", "api", "status", "updates", "notifications", "onboarding"]);
/** Inboxes a team can have (own domains and the agent domain together). 0 = no limit. */
const INBOX_LIMITS: Record<string, number> = { free: 3, basic: 10, starter: 50, pro: 500, scale: 5000, enterprise: 0 };
export const inboxLimit = (plan: string) => INBOX_LIMITS[plan] ?? INBOX_LIMITS.free;

/** Broadcast emails count toward the plan's monthly emails from the first day of this billing month. Before it they didn't. */
export const BROADCASTS_COUNT_FROM = "2027-01-01T00:00:00Z";
/** PostgREST filter: emails that count toward usage (API sends always; broadcast emails from BROADCASTS_COUNT_FROM). */
export const COUNTED = `broadcast_id.is.null,created_at.gte.${BROADCASTS_COUNT_FROM}`;

/**
 * How many contacts a team may keep: what its email plan includes, plus a contacts add-on on top. Pro marketing has
 * no cap (extra contacts are billed per 1,000), nor does Enterprise. Keep in step with billing/index.ts contactLimit.
 */
const ADDON_CONTACTS: Record<string, number> = { growth: 5_000, pro: 10_000 };
export function contactLimit(plan: string, marketing: string): number {
  if (plan === "enterprise" || marketing === "pro") return Infinity;
  return (LIMITS[plan]?.contacts || LIMITS.free.contacts) + (ADDON_CONTACTS[marketing] || 0);
}
/** Throws 403 contact_limit_reached if adding `adding` new contacts would take the team past its limit. */
export async function assertContactRoom(teamId: string, adding: number) {
  if (!ENFORCE_LIMITS || adding <= 0) return;
  const { data: t } = await db.from("teams").select("plan_transactional,plan_marketing").eq("id", teamId).maybeSingle();
  const limit = contactLimit(t?.plan_transactional || "free", t?.plan_marketing || "free");
  if (!Number.isFinite(limit)) return;
  const { count } = await db.from("contacts").select("id", { count: "exact", head: true }).eq("team_id", teamId);
  if ((count || 0) + adding <= limit) return;
  throw new HttpError(403, "contact_limit_reached", `Your plan includes ${limit.toLocaleString("en-US")} contacts and you have ${(count || 0).toLocaleString("en-US")}, so ${adding === 1 ? "this contact" : `these ${adding.toLocaleString("en-US")} contacts`} can't be added. Add contacts with Growth (5,000 more) or Pro marketing, or upgrade your plan, in Billing: ${APP_URL}/billing`);
}

export const SANDBOX_START = "2026-12-05T14:00:00Z";
export const FREE_GRACE_END = "2027-01-04T14:00:00Z";
/** Free workspaces are sandboxes, except ones made before the change while their 30 days of notice run. */
// First month free: a new Free workspace sends from its own domain to anyone for FREE_TRIAL_DAYS after it's made,
// up to FREE_TRIAL_EMAILS in that time (counted from the day it was made, not the calendar month). Then it's a sandbox.
export const FREE_TRIAL_DAYS = 30;
export const FREE_TRIAL_EMAILS = 4000;
export const FREE_TRIAL_DAILY = 1000;
export function freeTrialUntil(t: { plan_transactional?: string | null; created_at?: string | null } | null): string | null {
  if ((t?.plan_transactional || "free") !== "free" || !t?.created_at) return null;
  const end = Date.parse(t.created_at) + FREE_TRIAL_DAYS * 86400_000;
  return Date.now() < end ? new Date(end).toISOString() : null;
}
export function sandboxed(t: { plan_transactional?: string | null; created_at?: string | null } | null) {
  if ((t?.plan_transactional || "free") !== "free") return false;
  if (freeTrialUntil(t)) return false;
  const legacy = t?.created_at && t.created_at < SANDBOX_START;
  return !(legacy && Date.now() < Date.parse(FREE_GRACE_END));
}
export const SANDBOX_MSG = "Free workspaces are a sandbox: send to your team and the test addresses from the shared sender. Sending from your own domain starts on the Basic plan, $4 a month for 8,000 emails. Upgrade in Billing.";
export function asArray(v: unknown): string[] {
  if (v == null || v === "") return [];
  return (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
}
export function domainOf(addr: string) {
  const m = addr.match(/@([^>\s]+)>?\s*$/);
  return m ? m[1].toLowerCase() : "";
}
export function emailOnly(addr: string) {
  const m = addr.match(/<([^>]+)>/);
  return (m ? m[1] : addr).trim().toLowerCase();
}

/**
 * Every row of a query, fetched 1,000 at a time. The database API returns at most 1,000 rows per request, so a
 * plain .limit(50000) silently stops at 1,000. `build` makes a fresh query each time; give it a stable order.
 */
export async function allRows(build: () => Any, max = 100_000): Promise<Any[]> {
  const out: Any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new HttpError(500, "internal_error", error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Supabase-style pagination helpers for list endpoints. */
export function pageParams(url: URL) {
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "50") || 50, 1), 100);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0") || 0, 0);
  return { limit, offset };
}

// AI activity → Undo (Figma 992:32832): when an agent or API key changes a template or broadcast, the audit row keeps
// what it replaced, so someone on the team can put it back. Called just before the update.
export function noteUndo(c: Any, table: "templates" | "broadcasts", row: Any, patch: Any, afterAt: string) {
  if (!c?.app && !c?.apiKey) return;
  const before: Any = {};
  for (const k of Object.keys(patch)) if (["content", "subject", "preview_text", "variables", "name", "from", "reply_to", "alias"].includes(k)) before[k] = row[k] ?? null;
  if (Object.keys(before).length) c.undo = { table, id: row.id, before, after_at: afterAt };
}
