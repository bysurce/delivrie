import { safeFetch, UnsafeUrl, webhookEndpoint } from "./safefetch.ts";
import { snsProblem } from "./sns.ts";
import { mfaAccountRoute, mfaPendingResets, mfaResetCron, mfaResetPublic, mfaStaffReset } from "./mfa.ts";
import { cloudflareSetup, CloudflareError } from "./cloudflare.ts";
import { cfOauthConfigured, cfOauthRequest, CfOauthError, checkReturnTo, createCfOauthRequest, exchangeCfCode, readCfResult, storeCfResult } from "./cf_oauth.ts";
import { AUDITED, auditAction } from "./audit.ts";
import { rateCount, rateHit, rateHitStatus, windowLeft, type Any, allRows, APP_URL, asArray, bad, CORS, db, domainOf, emailOnly, ENFORCE_LIMITS, errorJson, forbidden, HttpError, json, LIMITS, notFound, pageParams, randomToken, sandboxed, freeTrialUntil, FREE_TRIAL_EMAILS, FREE_TRIAL_DAILY, SANDBOX_MSG, SANDBOX_START, FREE_GRACE_END, setting, setSetting, sha256, SYSTEM_FROM, waitUntil, COUNTED, BROADCASTS_COUNT_FROM, assertContactRoom, AGENT_DOMAIN, agentSendDaily } from "./util.ts";
import { accountStatus, createDomain, deleteDomain, doh, ensureAccountSuppression, hasAws, sesSuppress, sesUnsuppress, mailFromWatch, mailProviderName, otherMailServers, parkDomain, PARK_AFTER_MS, WARN_BEFORE_MS, regionLabel, regionStatus, REGION_CANDIDATES, sendingRegions, sesReputation, updateDomainConfig, verifyDomain } from "./ses.ts";
import { attemptDelivery, deliver, emit, handleSesEvent, setOnBadSignal, setOnInboundMail, setOnWebhookFailing, setQuotaCheck, systemDomain, validateRecipients, verifyUnsubscribeToken, verifyViewToken, VIEW_PLACEHOLDER } from "./send.ts";
import { EMAIL_RE } from "./mime.ts";
import { checkInboxSend, inboxForAddress, withDisplayName, withSignature } from "./inbox-rules.ts";
import { liveList, liveRoute } from "./live.ts";
import { docsAsk, docsSearch, searchSections } from "./docs-ai.ts";
import { registerImap } from "./imap-api.ts";
import { blocksToText, renderBlocks, renderVars, usedVars } from "./blocks.js";
import { DOCS } from "./docs.js";
import { oauthAuthorize, oauthGrantFromToken, oauthPublic, scopeAllows } from "./oauth.ts";
import { handleMcp } from "./mcp.ts";
import { registerExtra } from "./extra.ts";
import { onInboundMail, registerInbox } from "./inbox.ts";
import { embedBacklog } from "./smart.ts";
import { actAs, family, registerSubAccounts } from "./subaccounts.ts";
import { activateSso, assertSsoSession, deactivateSso, SSO_PLANS, ssoAvailable } from "./sso.ts";
import { screenEmail } from "./armor.ts";
import { scanOutbound } from "./outbound_scan.ts";
import { releaseSpam, setSpamPauseHook } from "./spam_guard.ts";
import { computeRisk } from "./risk.ts";
import { assessTeam, banEvader, guardContent, setAbuseDeps, stopForBehaviour, stopForReview, teamExempt } from "./abuse_guard.ts";
import { activeRules, domainIsKnownScam, forgetRules, learnFromBan } from "./abuse_rules.ts";
import { initAgent } from "./agent.ts";
import { registerDedicated } from "./dedicated.ts";
import { broadcastPayload, registerMore, templateFolder } from "./more.ts";
import { registerWriter } from "./writer.ts";
import { registerVercel } from "./vercel.ts";
import { loadAttachments, purgeAttachments } from "./attachments.ts";
import { checkMove, moveCron, moveState, startMove, cancelMove } from "./move.ts";
import { accountSnapshot, notify, registerSupport, sendBrand, supportCron, supportPublic } from "./support.ts";
import { computeWrapped, saveWrapped, loadWrapped, saveCard, ticketFor, checkTicket, wrappedCount, WRAPPED_YEAR } from "./wrapped.ts";
import * as Mail from "../_shared/emails.ts";
import { senderFrom } from "../_shared/brand-email.ts";
import { sharedSenderMessage, sharedSenders } from "./shared_sender.ts";
import { emailPreviews } from "../_shared/email-previews.ts";
import { publicStatus, runStatusChecks } from "./status.ts";
import { nextAccountReadiness, prepareNextAccount } from "./account_move.ts";
import { runChangelog } from "./changelog.ts";
import { MAIL_SESSION_ROUTES, registerStaffMail, staffMailPublic } from "./staff_mail.ts";
import { checkMailboxLimit, registerMailboxes } from "./mailboxes.ts";
import { applyKeyRules, checkBroadcastApproval, hasGuardrails, KEY_COLUMNS, keyRulesFrom, needPerson, releaseHeld, setSendingHeld } from "./guardrails.ts";

interface Ctx { viewOnly?: boolean; teamId: string; userId: string | null; apiKey: Any | null; permission: "full" | "sending"; via: "api" | "dashboard"; userAgent: string; email?: string; scopes?: string[]; app?: string; ip?: string; inboxScope?: string[] | null; podId?: string | null }

// ---------------------------------------------------------------- caller's address
// Supabase replaces X-Forwarded-For with the address that connected to it, so it can't be faked, but for requests
// through delivrie.io that's Vercel's server. delivrie.io (middleware.js) passes the visitor's own address in
// x-dlv-client-ip, signed with the shared DLV_PROXY_SECRET; anything else uses the address Supabase saw.
const PROXY_SECRET = (Deno.env.get("DLV_PROXY_SECRET") || "").trim();
function sameSecret(a: string, b: string) {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export function clientIp(req: Request): string | undefined {
  const viaSite = req.headers.get("x-dlv-client-ip");
  if (viaSite && PROXY_SECRET && sameSecret((req.headers.get("x-dlv-proxy") || "").trim(), PROXY_SECRET)) return viaSite.trim().slice(0, 64);
  // Cloudflare (in front of Supabase) always sets cf-connecting-ip to the real address and refuses requests that set it
  // themselves. X-Forwarded-For isn't used: its first value is whatever the caller wrote.
  return (req.headers.get("cf-connecting-ip") || "").trim().slice(0, 64) || undefined;
}

// ---------------------------------------------------------------- blocked addresses
// Addresses of banned accounts (see the ip_bans migration) can't use the API or the dashboard. Cached for a minute.
let blocked: { at: number; ips: Set<string> } = { at: 0, ips: new Set() };
async function assertNotBlocked(ip?: string) {
  if (Date.now() - blocked.at > 60_000) {
    const { data, error } = await db.from("blocked_ips").select("ip,expires_at").limit(5000);
    if (error) console.error("blocked_ips load", error.message);
    const now = Date.now();
    blocked = { at: now, ips: error ? blocked.ips : new Set((data || []).filter((r: Any) => !r.expires_at || new Date(r.expires_at).getTime() > now).map((r: Any) => String(r.ip).trim())) };
  }
  if (ip && blocked.ips.has(ip)) throw new HttpError(403, "access_blocked", "Access from this network is blocked. Contact support@delivrie.io if you think this is a mistake.");
}
// The addresses people use the dashboard from, so a ban can block them later. At most hourly per person and address.
const noted = new Map<string, number>();
function noteIp(userId: string, teamId: string, ip?: string, ua = "", country = "") {
  if (!ip) return;
  const k = `${userId}|${ip}`;
  if ((noted.get(k) || 0) > Date.now() - 3600_000) return;
  noted.set(k, Date.now());
  if (noted.size > 5000) noted.clear();
  waitUntil(db.rpc("note_ip", { p_user: userId, p_team: teamId, p_ip: ip }).then(async ({ data, error }) => {
    if (error) return console.error("note_ip", error.message);
    // The first time someone uses the dashboard from a network they haven't used before: "New sign-in".
    if (data?.new && data.others > 0) await newSignInEmail(userId, ip, ua, country).catch((e) => console.error("new sign-in email", e));
  }));
}
const deviceOf = (ua: string) => {
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
};
const maskIp = (ip: string) => ip.includes(":") ? ip.split(":").slice(0, 3).join(":") + ":••••" : ip.replace(/^(\d+\.\d+)\.\d+\.(\d+)$/, "$1.•••.$2");
async function newSignInEmail(userId: string, ip: string, ua: string, country: string) {
  const { data: u } = await db.auth.admin.getUserById(userId);
  const email = u?.user?.email;
  // Brand-new accounts sign in from several places while setting up; start a day after sign-up.
  if (!email || !u?.user?.created_at || Date.now() - new Date(u.user.created_at).getTime() < 86400e3) return;
  const { data: prof } = await db.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  let location: string | null = null;
  try { location = country && /^[A-Z]{2}$/.test(country) ? new Intl.DisplayNames(["en"], { type: "region" }).of(country) || null : null; } catch { /* unknown code */ }
  await sendBrand([email], Mail.newSignIn({ name: prof?.full_name, device: deviceOf(ua), location, time: new Date().toISOString(), ip: maskIp(ip) }), "security");
}
/** Email addresses of a team's admins. */
async function teamAdminEmails(teamId: string) {
  const { data: admins } = await db.from("team_members").select("user_id").eq("team_id", teamId).eq("role", "admin");
  const out: string[] = [];
  for (const m of admins || []) { const { data } = await db.auth.admin.getUserById(m.user_id); if (data?.user?.email) out.push(data.user.email); }
  return out;
}
// The records a domain's emails list: SPF and DKIM always, DMARC when it's set up.
function domainRecords(d: Any) {
  const recs = (d.records || []) as Any[];
  const ok = (g: string) => recs.some((r) => r.group === g) && recs.filter((r) => r.group === g).every((r) => r.status === "verified");
  const host = (r: Any) => (r?.name && r.name !== "@" ? `${r.name}.${d.name}` : d.name);
  const out = [
    { name: "SPF", host: host(recs.find((r) => r.group === "sending")) || `send.${d.name}`, ok: ok("sending") },
    { name: "DKIM", host: host(recs.find((r) => r.group === "dkim")), ok: ok("dkim") },
  ];
  const dmarc = recs.find((r) => r.group === "dmarc");
  if (dmarc && dmarc.status === "verified") out.push({ name: "DMARC", host: `_dmarc.${d.name}`, ok: true });
  const missing = recs.find((r) => (r.group === "dkim" || r.group === "sending") && r.status !== "verified");
  return { list: out, missing: missing ? { host: missing.name, type: missing.type, value: String(missing.value).length > 64 ? String(missing.value).slice(0, 64) + "…" : String(missing.value) } : null };
}
async function domainVerifiedEmail(d: Any) {
  const to = await teamAdminEmails(d.team_id);
  if (to.length) await sendBrand(to, Mail.domainVerified({ domain: d.name, domainId: d.id, records: domainRecords(d).list }), "domains");
}

// ---------------------------------------------------------------- auth
// Rate limits (fixed one-second windows, counted in the database by rate_hit). If the counter can't be reached the
// request is refused with a 429 rather than let through (rateHit in util.ts).
const RATE = { key: 20, app: 20, user: 50 };
async function rateCheck(bucket: string, perSecond: number) {
  const r = await rateHitStatus(bucket, 1, perSecond);
  if (r === "limited") throw new HttpError(429, "rate_limit_exceeded", `Too many requests: the limit is ${perSecond} per second. Wait a moment and retry.`);
  if (r === "error") throw new HttpError(503, "temporarily_unavailable", "Delivrie is busy right now. Retry in a few seconds.");
}
/** A key limited to one inbox, or to a pod (the inboxes in it, now). Null scope = every inbox in the team. */
async function keyScope(key: Any): Promise<{ inboxScope: string[] | null; podId: string | null }> {
  if (key.inbox_id) return { inboxScope: [key.inbox_id], podId: null };
  if (key.pod_id) {
    const { data } = await db.from("inboxes").select("id").eq("team_id", key.team_id).eq("pod_id", key.pod_id);
    return { inboxScope: (data || []).map((r: Any) => r.id), podId: key.pod_id };
  }
  return { inboxScope: null, podId: null };
}
async function scopeAddresses(c: Ctx): Promise<string[]> {
  if (!c.inboxScope?.length) return [];
  const { data } = await db.from("inboxes").select("address").in("id", c.inboxScope);
  return (data || []).map((r: Any) => String(r.address).toLowerCase());
}
const BAD_KEYS = 100;
/** The SMTP or IMAP client's address, when the request comes from our mail relay (signed with mail_relay_secret). */
async function relayClientIp(req: Request): Promise<string | null> {
  const sig = req.headers.get("x-dlv-relay"), ip = req.headers.get("x-dlv-relay-ip");
  if (!sig || !ip) return null;
  const secret = await setting("mail_relay_secret");
  return secret && sameSecret(sig, secret) ? ip.trim().slice(0, 64) : null;
}
async function authenticate(req: Request): Promise<Ctx> {
  const h = req.headers.get("authorization") || "";
  const token = h.replace(/^Bearer\s+/i, "").trim();
  const ua = req.headers.get("user-agent") || "";
  const ip = clientIp(req);
  await assertNotBlocked(ip);
  if (!token) throw new HttpError(401, "missing_api_key", "Missing API key in the Authorization header. Use Authorization: Bearer dlv_xxx");
  // Failed keys are counted per network address, in the database (shared by every server and both mail relays).
  // Mail clients (their real address, passed by the SMTP and IMAP relays and signed with a shared secret) are shut out
  // completely after 20 failures in 15 minutes. Direct API callers often share a cloud provider's address with other
  // customers, so there only the failures turn into 429s past 100, and valid keys from that address keep working.
  // Without the relay secret, relay requests aren't counted here: they keep their own per-machine count.
  const relayed = await relayClientIp(req);
  const failIp = relayed || (/^Delivrie-(SMTP|IMAP)\//.test(ua) ? null : ip);
  const maxBad = relayed ? 20 : BAD_KEYS; // mail clients: 20 failed logins in 15 minutes, as one person typing
  const tooMany = () => new HttpError(429, "too_many_failures", "Too many requests with invalid API keys from your network. Wait 15 minutes, then check the key you're using.");
  const badKey = async (name: string, message: string) => {
    if (failIp && !(await rateHit(`badkey:${failIp}`, 900, maxBad))) return tooMany();
    return new HttpError(401, name, message);
  };
  if (relayed && (await rateCount(`badkey:${relayed}`, 900)) >= maxBad) throw tooMany();
  if (token.startsWith("dlv_")) {
    const { data: key } = await db.from("api_keys").select("*").eq("key_hash", await sha256(token)).maybeSingle();
    if (!key) throw await badKey("invalid_api_key", "API key is invalid");
    if (key.expires_at && new Date(key.expires_at).getTime() <= Date.now()) throw new HttpError(401, "api_key_expired", `This API key expired on ${new Date(key.expires_at).toUTCString()}. Create a new one in API keys.`);
    await rateCheck(`key:${key.id}`, RATE.key);
    const { data: owner } = await db.from("teams").select("closed_at").eq("id", key.team_id).maybeSingle();
    if (owner?.closed_at) throw new HttpError(401, "account_closed", "This account is closed. Its keys no longer work.");
    waitUntil(db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", key.id));
    // Delivrie-Account: a parent account's key acting inside one of its sub-accounts (subaccounts.ts).
    return await actAs({ teamId: key.team_id, userId: null, apiKey: key, permission: key.permission, via: "api", userAgent: ua, ip, ...(await keyScope(key)) }, req.headers.get("delivrie-account"));
  }
  // Connected apps (OAuth access tokens for MCP clients)
  if (token.startsWith("dlvo_")) {
    const g = await oauthGrantFromToken(token).catch(async (e) => { throw e instanceof HttpError && e.status === 401 ? await badKey(e.name, e.message) : e; });
    await rateCheck(`app:${g.id || g.user_id}`, RATE.app);
    return { teamId: g.team_id, userId: g.user_id, apiKey: null, permission: "full", via: "api", userAgent: ua || g.client_name, scopes: g.scopes, app: g.client_name || "Connected app", ip };
  }
  const { data: u, error } = await db.auth.getUser(token);
  if (error || !u?.user) throw new HttpError(401, "invalid_api_key", "Session expired. Log in again.");
  await rateCheck(`user:${u.user.id}`, RATE.user);
  const teamId = req.headers.get("x-team-id") || "";
  if (!teamId) throw new HttpError(400, "missing_team", "x-team-id header is required");
  const { data: m } = await db.from("team_members").select("role").eq("team_id", teamId).eq("user_id", u.user.id).maybeSingle();
  if (!m) {
    // Delivrie staff viewing a workspace as its customer sees it (Admin → Workspaces → View as customer): read-only.
    const { data: v } = await db.from("admin_view_sessions").select("team_id,expires_at").eq("user_id", u.user.id).eq("team_id", teamId).gt("expires_at", new Date().toISOString()).maybeSingle();
    const { data: st } = v ? await db.from("platform_admins").select("role").eq("user_id", u.user.id).in("role", ["owner", "admin"]).maybeSingle() : { data: null };
    if (v && st) return { teamId, userId: u.user.id, apiKey: null, permission: "full", via: "dashboard", userAgent: "Dashboard (staff view)", email: u.user.email, ip, viewOnly: true };
    throw new HttpError(403, "forbidden", "You are not a member of this team");
  }
  await assertSsoSession(teamId, u.user.email, token); // "Require SSO" (sso.ts)
  // Only addresses that really are the visitor's: signed by delivrie.io, or a direct call (not one of our proxies).
  if (req.headers.get("x-dlv-client-ip") ? ip === req.headers.get("x-dlv-client-ip")?.trim() : true) noteIp(u.user.id, teamId, ip, ua, req.headers.get("x-dlv-country") || "");
  const dash: Ctx = { teamId, userId: u.user.id, apiKey: null, permission: "full", via: "dashboard", userAgent: "Dashboard", email: u.user.email, ip };
  await checkDevice(dash, req.headers.get("x-device-id") || "");
  return dash;
}
// The browser's device id (kept in the dashboard's storage). One that belonged to a banned account bans whoever uses it:
// the same person coming back with a new email (abuse_guard.ts banEvader). Checked once per browser per 10 minutes.
const devicesSeen = new Map<string, number>();
async function checkDevice(c: Ctx, device: string) {
  if (!c.userId || !/^[a-z0-9-]{16,80}$/i.test(device)) return;
  const k = `${c.userId}|${device}`;
  if ((devicesSeen.get(k) || 0) > Date.now() - 600_000) return;
  devicesSeen.set(k, Date.now());
  if (devicesSeen.size > 5000) devicesSeen.clear();
  const { data: banned } = await db.rpc("note_device", { p_user: c.userId, p_device: device });
  if (banned) await banEvader(c, "Same browser as a banned account");
}
const needFull = (c: Ctx) => { if (c.permission !== "full") throw forbidden("This API key can only send emails"); };

// ---------------------------------------------------------------- audit log
// Changes made through the API are recorded here, with who made them (a dashboard user, an API key or a connected
// app). Changes the dashboard makes directly in the database are recorded by triggers (see the audit_logs
// migration). Sending email isn't a change to the account, so sends are in the request logs, not here.
async function audit(c: Ctx, method: string, path: string, body: Any, out: Any) {
  if (method === "GET" || !AUDITED.test(path)) return;
  const { action, targetId, resource } = auditAction(method, path);
  const actor = c.app ? { actor_type: "app", actor_id: c.userId, actor_label: c.app }
    : c.apiKey ? { actor_type: "api_key", actor_id: c.apiKey.id, actor_label: `${c.apiKey.name || "API key"} (${c.apiKey.prefix || "dlv_"}…)` }
    : { actor_type: "user", actor_id: c.userId, actor_label: c.email || null };
  const label = out?.name || out?.email || out?.endpoint || out?.url || body?.name || body?.email || body?.endpoint || null;
  // Only the names of the fields that were sent, never their values (they can hold secrets or personal data).
  const fields = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).filter((k) => !/token|secret|password|key|html|content/i.test(k)).slice(0, 20) : [];
  await db.from("audit_logs").insert({
    team_id: c.teamId, ...actor, action, target_type: resource, target_id: targetId || out?.id || null, target_label: label ? String(label).slice(0, 200) : null,
    metadata: { ...(fields.length ? { fields } : {}), ...((c as Any).undo ? { undo: (c as Any).undo } : {}) }, ip: c.ip || null, user_agent: c.via === "dashboard" ? "Dashboard" : (c.userAgent || "").slice(0, 200) || null,
  }).then(({ error }) => { if (error) console.error("audit insert", error.message); });
}

/** AI activity → Blocked (Figma 992:32832): an agent or key tried something its guardrails don't allow. */
async function agentBlocked(c: Ctx, method: string, path: string, why: string) {
  const actor = c.app ? { actor_type: "app", actor_id: c.userId, actor_label: c.app } : { actor_type: "api_key", actor_id: c.apiKey?.id || null, actor_label: `${c.apiKey?.name || "API key"} (${c.apiKey?.prefix || "dlv_"}…)` };
  await db.from("audit_logs").insert({ team_id: c.teamId, ...actor, action: "agent.blocked", target_type: "request", target_label: `${method} ${path}`.slice(0, 200), metadata: { reason: String(why || "").slice(0, 300) }, ip: c.ip || null, user_agent: (c.userAgent || "").slice(0, 200) || null })
    .then(({ error }) => { if (error) console.error("blocked audit", error.message); });
}

async function logRequest(c: Ctx, endpoint: string, method: string, status: number, reqBody: unknown, resBody: unknown) {
  const clean = (b: Any) => {
    if (!b || typeof b !== "object") return b ?? null;
    const s = JSON.stringify(b, (k, v) => (k === "content" && typeof v === "string" && v.length > 200 ? `<${v.length} bytes base64>` : k === "token" ? "dlv_••••" : /(^|_)(api_token|secret|password)$|^api_token$/i.test(k) && typeof v === "string" ? "••••" : v));
    return s.length > 20000 ? { truncated: true, preview: s.slice(0, 2000) } : JSON.parse(s);
  };
  await db.from("request_logs").insert({ team_id: c.teamId, api_key_id: c.apiKey?.id ?? null, endpoint, method, status, user_agent: c.via === "dashboard" ? "Dashboard" : c.userAgent, request_body: clean(reqBody), response_body: clean(resBody) });
}

// ---------------------------------------------------------------- emails
async function resolveTemplate(teamId: string, ref: Any) {
  const id = String(ref?.id || ref?.alias || "");
  if (!id) throw bad("template.id is required");
  const q = db.from("templates").select("*").eq("team_id", teamId);
  const { data: t } = /^[0-9a-f-]{36}$/i.test(id) ? await q.eq("id", id).maybeSingle() : await q.eq("alias", id).maybeSingle();
  if (!t) throw notFound("Template");
  if (t.status !== "published" || !t.published_version) throw bad(`Template ${t.alias || t.name} has no published version`);
  const { data: v } = await db.from("template_versions").select("snapshot").eq("template_id", t.id).eq("version", t.published_version).single();
  return { t, snap: v.snapshot };
}

async function checkFrom(c: Ctx, from: string, recipients: string[]) {
  const fromDomain = domainOf(from);
  if (!fromDomain || !EMAIL_RE.test(emailOnly(from))) throw bad("Invalid `from` field. Use \"Name <you@yourdomain.com>\" or you@yourdomain.com");
  // An inbox or pod key sends only from its inboxes' addresses.
  if (c.inboxScope && !(await scopeAddresses(c)).includes(emailOnly(from).toLowerCase()))
    throw new HttpError(403, "restricted_api_key", c.podId ? "This API key can only send from the addresses of inboxes in its pod" : "This API key can only send from its inbox's address");
  // Sending from an inbox's address: it must be active and the recipients must pass its send list.
  const fromInbox = await inboxForAddress(c.teamId, from);
  if (fromInbox) checkInboxSend(fromInbox, recipients);
  if (fromDomain === AGENT_DOMAIN) return await checkAgentFrom(c, from, recipients);
  const { data: doms } = await db.from("domains").select("*").eq("team_id", c.teamId);
  const owned = (doms || []).find((x: Any) => x.name === fromDomain) || (doms || []).find((x: Any) => fromDomain.endsWith("." + x.name));
  if (fromDomain === await systemDomain() && owned?.status !== "verified") {
    // the shared onboarding sender may only email the team's own members (and the test addresses),
    // unless this team owns and has verified the domain itself
    if (!sharedSenders(SYSTEM_FROM).includes(emailOnly(from).toLowerCase())) throw bad(sharedSenderMessage(SYSTEM_FROM));
    recipients = recipients.filter((r) => !/@test\.delivrie\.io$/i.test(emailOnly(r)));
    if (!recipients.length) return null;
    const { data: members } = await db.from("team_members").select("user_id").eq("team_id", c.teamId);
    const emails = new Set<string>();
    for (const m of members || []) { const { data } = await db.auth.admin.getUserById(m.user_id); if (data?.user?.email) emails.add(data.user.email.toLowerCase()); }
    if (recipients.some((r) => !emails.has(emailOnly(r)))) throw bad(`${fromDomain} can only send to members of your team. Verify your own domain to send to anyone.`);
    return null;
  }
  const d = owned;
  if (ENFORCE_LIMITS && await teamSandboxed(c.teamId)) throw new HttpError(402, "plan_required", SANDBOX_MSG);
  if (!d) throw bad(`The from domain ${fromDomain} is not verified. Add it in Domains.`);
  if (d.status !== "verified") throw bad(`The from domain ${fromDomain} is not verified yet (status: ${d.status}).`);
  if (!d.sending_enabled) throw bad(`Sending is turned off for ${d.name}.`);
  if (c.apiKey?.domain_id && c.apiKey.domain_id !== d.id) throw forbidden(`This API key can only send from its assigned domain`);
  return d;
}

/**
 * Sending from an instant agent address (name@agents.delivrie.io): only the team that owns that inbox, at most
 * AGENT_SEND_DAILY emails a day from the address, and a free sandbox only to its own team and the test addresses.
 * Returns the shared domain row, so the email is signed and sent as agents.delivrie.io.
 */
async function checkAgentFrom(c: Ctx, from: string, recipients: string[]) {
  const address = emailOnly(from).toLowerCase();
  const { data: ib } = await db.from("inboxes").select("id").eq("team_id", c.teamId).eq("address", address).maybeSingle();
  if (!ib) throw bad(`${address} isn't one of your inboxes. Create it with POST /inboxes first.`);
  if (c.inboxScope && !c.inboxScope.includes(ib.id)) throw forbidden("This API key can only send from its own inboxes");
  const { data: d } = await db.from("domains").select("*").eq("name", AGENT_DOMAIN).limit(1).maybeSingle();
  if (!d || d.status !== "verified" || d.sending_enabled === false) throw new HttpError(503, "agent_domain_unavailable", `Sending from ${AGENT_DOMAIN} isn't available right now`);
  if (ENFORCE_LIMITS && await teamSandboxed(c.teamId)) {
    const outside = recipients.filter((r) => !/@test\.delivrie\.io$/i.test(emailOnly(r)));
    if (outside.length) {
      const { data: members } = await db.from("team_members").select("user_id").eq("team_id", c.teamId);
      const emails = new Set<string>();
      for (const m of members || []) { const { data } = await db.auth.admin.getUserById(m.user_id); if (data?.user?.email) emails.add(data.user.email.toLowerCase()); }
      if (outside.some((r) => !emails.has(emailOnly(r).toLowerCase()))) throw new HttpError(402, "plan_required", SANDBOX_MSG);
    }
  }
  const { data: t } = await db.from("teams").select("plan_transactional").eq("id", c.teamId).maybeSingle();
  const daily = agentSendDaily(t?.plan_transactional || "free");
  if (daily) {
    const since = new Date(Date.now() - 86400_000).toISOString();
    const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", c.teamId).eq("direction", "outbound").eq("domain_id", d.id).ilike("from", `%${address}%`).gte("created_at", since);
    if ((count || 0) + Math.max(1, recipients.length) > daily)
      throw new HttpError(429, "agent_address_limit_reached", `${address} can send ${daily.toLocaleString("en-US")} emails a day on your plan. Upgrade for more, or send from an address on your own domain.`);
  }
  return d;
}

async function teamSandboxed(teamId: string) {
  const { data: t } = await db.from("teams").select("plan_transactional,created_at").eq("id", teamId).maybeSingle();
  return sandboxed(t);
}
async function checkQuota(c: Ctx, n: number) {
  if (!ENFORCE_LIMITS) return;
  // A sub-account sends on its parent's plan: the allowance, cap and credits are the parent's, shared by all of them.
  const fam = await family(c.teamId);
  const { data: t } = await db.from("teams").select("plan_transactional,billing,credits,created_at").eq("id", fam.root).single();
  const plan = t?.plan_transactional || "free";
  const L = LIMITS[plan] || LIMITS.free;
  const name = plan.charAt(0).toUpperCase() + plan.slice(1);
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const count = async (from: string) => (await db.from("emails").select("id", { count: "exact", head: true }).in("team_id", fam.ids).or(COUNTED).eq("direction", "outbound").not("tags", "cs", JSON.stringify([{ name: "system" }])).gte("created_at", from)).count || 0;

  // Paid plans never hard-stop at the monthly allowance: emails over it are billed as overage at month end,
  // unless the team set a spending cap in Billing. A paid plan with a daily limit (none today) stops for the day
  // when it's reached; credits don't lift it.
  if (L.overage) {
    if (L.day && (await count(day)) + n > L.day) { quotaHit(fam.root); throw new HttpError(429, "daily_quota_exceeded", `You've reached the ${name} plan's daily limit of ${L.day.toLocaleString("en-US")} emails. It resets at midnight UTC, or upgrade to Pro for no daily limit.`); }
    const cap = Number(t?.billing?.spend_cap || 0);
    if (!cap || !L.month) return;
    // The cap and the overage price are both in US cents.
    const cur = "USD";
    const over = Math.max(0, (await count(month)) + n - L.month);
    const cost = Math.ceil(over / 1000) * L.overage[cur];
    if (cost > cap) throw new HttpError(429, "spending_cap_reached", `This send would take overage past your spending cap. Raise or remove the cap in Billing.`);
    return;
  }

  // First month free: up to FREE_TRIAL_EMAILS since the workspace was made, at most FREE_TRIAL_DAILY a day, then credits.
  if (freeTrialUntil(t)) {
    const used = await count(t!.created_at), today = await count(day);
    if (used + n <= FREE_TRIAL_EMAILS && today + n <= FREE_TRIAL_DAILY) return;
    if (Number(t?.credits || 0) >= n) {
      const { data: ok } = await db.rpc("use_credits", { p_team: fam.root, p_n: n });
      if (ok) return;
    }
    if (today + n > FREE_TRIAL_DAILY) { quotaHit(fam.root); throw new HttpError(429, "daily_quota_exceeded", `Your free first month allows ${FREE_TRIAL_DAILY.toLocaleString("en-US")} emails a day. It resets at midnight UTC, or upgrade to Basic for no daily limit.`); }
    throw new HttpError(429, "monthly_quota_exceeded", `You've used the ${FREE_TRIAL_EMAILS.toLocaleString("en-US")} free emails in your first month. Upgrade to Basic ($4 a month for 8,000) or buy credits in Billing.`);
  }

  // Free plan: daily and monthly allowance first, then pay-as-you-go credits.
  let within = true;
  if (L.day && (await count(day)) + n > L.day) within = false;
  if (within && L.month && (await count(month)) + n > L.month) within = false;
  if (within) return;
  if (Number(t?.credits || 0) >= n) {
    const { data: ok } = await db.rpc("use_credits", { p_team: fam.root, p_n: n });
    if (ok) return;
  }
  const which = L.day && (await count(day)) + n > L.day ? `daily limit of ${L.day.toLocaleString("en-US")}` : `monthly limit of ${L.month.toLocaleString("en-US")}`;
  if (which.startsWith("daily")) quotaHit(fam.root);
  throw new HttpError(429, L.day && which.startsWith("daily") ? "daily_quota_exceeded" : "monthly_quota_exceeded", `You've reached the ${name} plan's ${which} emails. Upgrade or buy credits in Billing.`);
}

// "Daily quota exceeded" (Figma 3.1): the first refusal of the UTC day emails the team's admins.
async function dailyQuotaNotice(teamId: string) {
  const key = `quota_notice:${teamId}`, today = new Date().toISOString().slice(0, 10);
  const { data: last } = await db.from("system_settings").select("value").eq("key", key).maybeSingle();
  if (String(last?.value || "") === today) return;
  await db.from("system_settings").upsert({ key, value: today });
  const { data: t } = await db.from("teams").select("name,plan_transactional").eq("id", teamId).maybeSingle();
  const plan = t?.plan_transactional || "free", L = LIMITS[plan] || LIMITS.free;
  if (!L.day) return;
  const to = await teamAdminEmails(teamId);
  if (to.length) await sendBrand(to, Mail.dailyQuota({ team: t?.name || "your team", limit: L.day, plan, free: plan === "free" }), "billing");
}
const quotaHit = (teamId: string) => waitUntil(dailyQuotaNotice(teamId).catch((e) => console.error("quota notice", e)));

// After saving a send: is a paid plan with a daily limit (Starter) now over it? Returns the error message if so.
async function overDailyLimit(teamId: string): Promise<string | null> {
  if (!ENFORCE_LIMITS) return null;
  const fam = await family(teamId);
  const { data: t } = await db.from("teams").select("plan_transactional").eq("id", fam.root).single();
  const plan = t?.plan_transactional || "free";
  const L = LIMITS[plan];
  if (!L?.overage || !L.day) return null;
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const { count } = await db.from("emails").select("id", { count: "exact", head: true }).in("team_id", fam.ids).or(COUNTED).eq("direction", "outbound").not("tags", "cs", JSON.stringify([{ name: "system" }])).gte("created_at", day);
  if ((count || 0) <= L.day) return null;
  return `You've reached the ${plan.charAt(0).toUpperCase() + plan.slice(1)} plan's daily limit of ${L.day.toLocaleString("en-US")} emails. It resets at midnight UTC, or upgrade to Pro for no daily limit.`;
}

// Automatic forwards of received mail are sends too, so they count against the same allowance.
// A sandbox has no domain of its own to forward from.
setQuotaCheck(async (teamId, n) => { if (ENFORCE_LIMITS && await teamSandboxed(teamId)) throw new HttpError(402, "plan_required", SANDBOX_MSG); return checkQuota({ teamId } as Ctx, n); });
setOnBadSignal((teamId) => bounceBreaker(teamId));

async function checkLimit(c: Ctx, table: "domains" | "webhooks", key: "domains" | "webhooks", label: string) {
  if (!ENFORCE_LIMITS) return;
  const fam = await family(c.teamId);
  const { data: t } = await db.from("teams").select("plan_transactional").eq("id", fam.root).single();
  const max = (LIMITS[t?.plan_transactional || "free"] || LIMITS.free)[key];
  if (!max) return;
  const { count } = await db.from(table).select("id", { count: "exact", head: true }).in("team_id", fam.ids);
  if ((count || 0) >= max) throw new HttpError(403, "plan_limit_reached", `Your plan includes ${max} ${label}${max === 1 ? "" : "s"}. Upgrade in Billing to add more.`);
}

// "in 2 hours", "in 30 minutes", "tomorrow at 9am", "tomorrow 14:30" (UTC), or any ISO 8601 date.
export function parseWhen(v: unknown): Date | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  const iso = new Date(String(v));
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && !isNaN(iso.getTime())) return iso;
  const rel = s.match(/^in\s+(\d+(?:\.\d+)?|an?|one)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?)$/);
  if (rel) {
    const k = /^(a|an|one)$/.test(rel[1]) ? 1 : Number(rel[1]);
    const u = rel[2][0], unit = u === "m" ? 60e3 : u === "h" ? 3600e3 : u === "d" ? 86400e3 : 7 * 86400e3;
    return new Date(Date.now() + k * unit);
  }
  const at = s.match(/^(today|tomorrow)(?:\s+at)?\s*(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?(?:\s*utc)?$/);
  if (at) {
    const d = new Date(); d.setUTCSeconds(0, 0);
    if (at[1] === "tomorrow") d.setUTCDate(d.getUTCDate() + 1);
    let h = at[2] ? Number(at[2]) : 9; const m = at[3] ? Number(at[3]) : 0;
    if (at[4] === "pm" && h < 12) h += 12; if (at[4] === "am" && h === 12) h = 0;
    if (h > 23 || m > 59) return null;
    d.setUTCHours(h, m);
    return d;
  }
  return isNaN(iso.getTime()) ? null : iso;
}

// Attachments sent as { path: "https://…" } are downloaded when the email is accepted (up to 40 MB, 20 s).
// Only public https URLs, checked on every redirect (safefetch.ts).
async function fetchAttachment(path: string) {
  let u: URL;
  try { u = new URL(path); } catch { throw bad(`Attachment path isn't a URL: ${path.slice(0, 200)}`); }
  let res: Response | null = null;
  try { res = await safeFetch(u, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Delivrie attachment fetcher (+https://delivrie.io/docs/send-email)" } }, { what: "The attachment path" }); }
  catch (e) { if (e instanceof UnsafeUrl) throw bad(e.message); throw bad(`Couldn't download the attachment at ${u.origin}${u.pathname}: ${(e as Error).message}`); }
  if (!res) throw bad("Couldn't download the attachment");
  if (!res.ok) throw bad(`Couldn't download the attachment at ${u.origin}${u.pathname}: the server answered ${res.status}`);
  if (Number(res.headers.get("content-length") || 0) > 40 * 1024 * 1024) throw bad("Attachments are limited to 40 MB per email");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 40 * 1024 * 1024) throw bad("Attachments are limited to 40 MB per email");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const cd = res.headers.get("content-disposition") || "";
  const fromHeader = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)?.[1];
  let filename = fromHeader || u.pathname.split("/").pop() || "attachment";
  try { filename = decodeURIComponent(filename) || "attachment"; } catch { /* not percent-encoded; keep as is */ }
  return { content: btoa(bin), content_type: (res.headers.get("content-type") || "").split(";")[0] || undefined, filename };
}

async function prepareEmail(c: Ctx, b: Any, idempotencyKey?: string | null) {
  if (!b || typeof b !== "object") throw bad("Request body must be a JSON object");
  let { subject, html, text, from, reply_to } = b;
  let templateId: string | null = null;
  if (b.template) {
    const { t, snap } = await resolveTemplate(c.teamId, b.template);
    const vars = b.template.variables || {};
    const defs = snap.variables || [];
    from = from || snap.from;
    reply_to = reply_to || snap.reply_to;
    subject = renderVars(subject || snap.subject || "", vars, defs, false);
    html = renderVars(snap.html || renderBlocks(snap.content, { subject }), vars, defs);
    text = renderVars(snap.text || blocksToText(snap.content), vars, defs, false);
    templateId = t.id;
  }
  const to = asArray(b.to), cc = asArray(b.cc), bcc = asArray(b.bcc), replyTo = asArray(reply_to);
  if (!from) throw bad("Missing `from` field");
  if (!to.length) throw bad("Missing `to` field");
  if (!subject && !b.template) throw bad("Missing `subject` field");
  if (!html && !text) throw bad("Provide `html` or `text`");
  validateRecipients(to, "to"); validateRecipients(cc, "cc"); validateRecipients(bcc, "bcc"); validateRecipients(replyTo, "reply_to");
  const d = await checkFrom(c, from, [...to, ...cc, ...bcc]);
  // From an inbox's address: its display name (when the sender gave none) and its signature (unless signature: false).
  const ib = await inboxForAddress(c.teamId, from);
  if (ib) {
    from = withDisplayName(ib, String(from));
    if (b.signature !== false) ({ html, text } = withSignature(ib, html || null, text || null));
  }
  let scheduledAt: string | null = null;
  if (b.scheduled_at) {
    const t = parseWhen(b.scheduled_at);
    if (!t) throw bad("scheduled_at must be an ISO 8601 date or a phrase like \"in 1 hour\" or \"tomorrow at 9am\"");
    if (t.getTime() > Date.now() + 30 * 86400e3) throw bad("scheduled_at can be at most 30 days in the future");
    if (t.getTime() > Date.now() + 30e3) scheduledAt = t.toISOString();
  }
  if ((b.attachments || []).length > 20) throw bad("An email can have up to 20 attachments");
  const attachments = await Promise.all((b.attachments || []).map(async (a: Any) => {
    if (!a?.content && !a?.path) throw bad("Each attachment needs base64 `content` or a `path` (an https URL to fetch it from)");
    if (a.path && !a.content) {
      const f = await fetchAttachment(String(a.path));
      return { filename: String(a.filename || f.filename), content: f.content, content_type: a.content_type || f.content_type, content_id: a.content_id };
    }
    if (!a?.filename) throw bad("Each attachment needs a filename");
    return { filename: String(a.filename), content: String(a.content), content_type: a.content_type, content_id: a.content_id };
  }));
  const totalAtt = attachments.reduce((s: number, a: Any) => s + a.content.length * 0.75, 0);
  if (totalAtt > 40 * 1024 * 1024) throw bad("Attachments are limited to 40 MB per email");
  const tags = (b.tags || []).map((t: Any) => {
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(String(t?.name)) || !/^[A-Za-z0-9_-]{1,256}$/.test(String(t?.value))) throw bad("Tag names and values can only contain ASCII letters, numbers, underscores and dashes");
    return { name: String(t.name), value: String(t.value) };
  });
  return {
    team_id: c.teamId, api_key_id: c.apiKey?.id ?? null, domain_id: d?.id ?? null, template_id: templateId,
    from, to, cc: cc.length ? cc : null, bcc: bcc.length ? bcc : null, reply_to: replyTo.length ? replyTo : null,
    subject: subject || "", html: html || null, text: text || null, headers: b.headers || {}, tags, attachments,
    status: scheduledAt ? "scheduled" : "queued", scheduled_at: scheduledAt, idempotency_key: idempotencyKey || null,
  };
}

// Idempotency keys as stored on each email: the key itself for a single send, key:0, key:1, ... for a batch.
const idemKeys = (idem: string, n: number, batch: boolean) => batch ? Array.from({ length: n }, (_, i) => `${idem}:${i}`) : [idem];
async function previousSend(c: Ctx, keys: string[]) {
  const { data } = await db.from("emails").select("id,idempotency_key").eq("team_id", c.teamId).in("idempotency_key", keys);
  if (!data?.length) return null;
  const byKey = new Map(data.map((e: Any) => [e.idempotency_key, e.id]));
  return keys.filter((k) => byKey.has(k)).map((k) => ({ id: byKey.get(k) }));
}

async function sendEmails(c: Ctx, bodies: Any[], idem: string | null, batch = false) {
  const keys = idem ? idemKeys(idem, bodies.length, batch) : null;
  if (keys) {
    const prev = await previousSend(c, keys);
    if (prev) return prev;
  }
  await assertNotPaused(c);
  // Email sent through the API goes out freely: no new-account caps, holds or content screening, at any volume.
  // Those apply to broadcasts only.
  await checkQuota(c, bodies.length);
  const rows = [];
  for (let i = 0; i < bodies.length; i++) rows.push(await prepareEmail(c, bodies[i], keys ? keys[i] : null));
  // The key's own limits, recipient rule and approval threshold (see guardrails.ts).
  await applyKeyRules(c.apiKey, c.teamId, rows);
  const { data, error } = await db.from("emails").insert(rows).select("id,status,team_id");
  if (error?.code === "23505" && keys) {
    // The same idempotency key arrived twice at once: the other request won, so return its emails.
    const prev = await previousSend(c, keys);
    if (prev) return prev;
  }
  if (error) throw new HttpError(422, "validation_error", error.message);
  // Two sends at the same moment can both pass the daily check above. Count again now the emails are saved, and
  // take these back if together they went over (nothing has been delivered yet).
  const over = await overDailyLimit(c.teamId);
  if (over) {
    await db.from("emails").delete().in("id", (data || []).map((e: Any) => e.id));
    quotaHit(c.teamId);
    throw new HttpError(429, "daily_quota_exceeded", over);
  }
  await db.from("email_events").insert((data || []).filter((e: Any) => e.status === "scheduled" || e.status === "held").map((e: Any) => ({ email_id: e.id, team_id: c.teamId, type: e.status, data: e.status === "held" ? { reason: "approval" } : {} })));
  // Held for approval: tell the team's admins who wants to send what (Figma "Approval needed").
  if ((data || []).some((e: Any) => e.status === "held") && c.apiKey?.approval_over) {
    const held = rows.filter((r: Any) => r.status === "held");
    const recipients = held.reduce((n: number, r: Any) => n + asArray(r.to).length + asArray(r.cc).length + asArray(r.bcc).length, 0);
    const ai = aiOf({ actor_type: c.app ? "app" : "api_key", actor_label: c.app || c.apiKey?.name, user_agent: c.userAgent });
    const who = ai ? `${ai} (${c.app ? "MCP" : `API key “${c.apiKey?.name || "unnamed"}”`})` : c.app || `The API key “${c.apiKey?.name || "unnamed"}”`;
    waitUntil(teamAdminEmails(c.teamId).then((to) => to.length ? sendBrand(to, Mail.approvalNeeded({ who, subject: String(held[0]?.subject || "(no subject)"), recipients, threshold: Number(c.apiKey.approval_over) }), "notifications") : false).catch((e) => console.error("approval notice", e)));
  }
  const queued = (data || []).filter((e: Any) => e.status === "queued");
  if (queued.length) waitUntil((async () => { for (const e of queued) await deliver(e.id); })());
  // Held emails say so, so the caller (often an agent) knows a person has to approve them.
  return (data || []).map((e: Any) => (e.status === "held" ? { id: e.id, status: "held" } : { id: e.id }));
}

async function getEmail(c: Ctx, id: string) {
  const { data: e } = await db.from("emails").select("*").eq("team_id", c.teamId).eq("id", id).maybeSingle();
  if (!e) throw notFound("Email");
  if (c.inboxScope) {
    // An inbox or pod key sees only email sent from or to its inboxes' addresses.
    const mine = await scopeAddresses(c);
    const all = [e.from, ...(Array.isArray(e.to) ? e.to : [e.to]), ...(e.cc || [])].map((x: Any) => emailOnly(String(x || "")).toLowerCase());
    if (!all.some((a) => mine.includes(a))) throw notFound("Email");
  }
  const { data: events } = await db.from("email_events").select("type,data,created_at").eq("email_id", id).order("created_at");
  return { object: "email", id: e.id, from: e.from, to: e.to, cc: e.cc, bcc: e.bcc, reply_to: e.reply_to, subject: e.subject, ...(e.direction === "inbound" ? { screening: e.screening ? { verdict: e.screening.verdict, reasons: e.screening.reasons || [] } : null } : {}), html: e.html, text: e.text, last_event: e.status, created_at: e.created_at, scheduled_at: e.scheduled_at, tags: e.tags, error: e.error, events };
}

// ---------------------------------------------------------------- contacts
// Create contacts that don't exist yet; for ones that do, change only the fields that were passed. Properties are
// merged, and a contact's subscription only changes when `unsubscribed` is passed, so adding someone who
// unsubscribed to a segment never quietly re-subscribes them.
async function upsertContacts(c: Ctx, list: Any[], segmentIds: string[] = []) {
  const byEmail = new Map<string, Any>();
  for (const x of list) {
    const email = String(x?.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw bad(`Invalid email: ${x?.email}`);
    byEmail.set(email, { ...(byEmail.get(email) || {}), ...x, email });
  }
  const emails = [...byEmail.keys()];
  const existing = new Map<string, Any>();
  for (let i = 0; i < emails.length; i += 200) {
    const { data, error } = await db.from("contacts").select("*").eq("team_id", c.teamId).in("email", emails.slice(i, i + 200));
    if (error) throw bad(error.message);
    for (const ct of data || []) existing.set(ct.email, ct);
  }
  const fresh = emails.filter((e) => !existing.has(e)).map((email) => {
    const x = byEmail.get(email);
    return { team_id: c.teamId, email, first_name: x.first_name ?? null, last_name: x.last_name ?? null, unsubscribed: x.unsubscribed === true, properties: x.properties || {} };
  });
  let created: Any[] = [];
  if (fresh.length) {
    await assertContactRoom(c.teamId, fresh.length);
    // ignoreDuplicates: a contact created by a concurrent request since the lookup is left untouched.
    const { data, error } = await db.from("contacts").upsert(fresh, { onConflict: "team_id,email", ignoreDuplicates: true }).select("*");
    if (error) throw bad(error.message);
    created = data || [];
  }
  const updated: Any[] = [];
  for (const [email, ct] of existing) {
    const x = byEmail.get(email), patch: Any = {};
    if (x.first_name !== undefined) patch.first_name = x.first_name;
    if (x.last_name !== undefined) patch.last_name = x.last_name;
    if (typeof x.unsubscribed === "boolean") patch.unsubscribed = x.unsubscribed;
    if (x.properties && typeof x.properties === "object") patch.properties = { ...(ct.properties || {}), ...x.properties };
    if (!Object.keys(patch).length) { updated.push(ct); continue; }
    const { data, error } = await db.from("contacts").update(patch).eq("id", ct.id).select("*").single();
    if (error) throw bad(error.message);
    updated.push(data);
    await emit(c.teamId, "contact.updated", { id: data.id, email: data.email, first_name: data.first_name ?? null, last_name: data.last_name ?? null, unsubscribed: data.unsubscribed });
  }
  // Anything created concurrently (skipped by ignoreDuplicates) still needs its row for the response and segments.
  const have = new Set([...created, ...updated].map((ct) => ct.email));
  const missing = emails.filter((e) => !have.has(e));
  let raced: Any[] = [];
  if (missing.length) raced = (await db.from("contacts").select("*").eq("team_id", c.teamId).in("email", missing)).data || [];
  const all = new Map([...created, ...updated, ...raced].map((ct) => [ct.email, ct]));
  const data = emails.map((e) => all.get(e)).filter(Boolean);
  if (segmentIds.length && data.length) await db.from("segment_contacts").upsert(data.flatMap((ct: Any) => segmentIds.map((sid) => ({ segment_id: sid, contact_id: ct.id, team_id: c.teamId }))), { onConflict: "segment_id,contact_id", ignoreDuplicates: true });
  for (const ct of created) await emit(c.teamId, "contact.created", { id: ct.id, email: ct.email, first_name: ct.first_name, last_name: ct.last_name, unsubscribed: ct.unsubscribed, created_at: ct.created_at });
  return data;
}
async function findContact(c: Ctx, idOrEmail: string) {
  const q = db.from("contacts").select("*").eq("team_id", c.teamId);
  const { data } = idOrEmail.includes("@") ? await q.eq("email", idOrEmail.toLowerCase()).maybeSingle() : await q.eq("id", idOrEmail).maybeSingle();
  if (!data) throw notFound("Contact");
  return data;
}

// ---------------------------------------------------------------- broadcasts
async function compileBroadcast(b: Any) {
  const html = renderBlocks(b.content, { subject: b.subject, previewText: b.preview_text });
  const text = blocksToText(b.content);
  return { html, text };
}
async function recipientsFor(teamId: string, b: Any) {
  if (!b.segment_id) throw bad("Choose a segment before sending");
  const sc = await allRows(() => db.from("segment_contacts").select("contact_id, contacts!inner(id,email,unsubscribed)").eq("segment_id", b.segment_id).eq("team_id", teamId).order("contact_id"));
  let list = sc.map((r: Any) => r.contacts).filter((ct: Any) => ct && !ct.unsubscribed);
  let topicOptOut = 0;
  if (b.topic_id) {
    const { data: topic } = await db.from("topics").select("*").eq("id", b.topic_id).single();
    const prefs = await allRows(() => db.from("contact_topics").select("contact_id,subscription").eq("topic_id", b.topic_id).order("contact_id"));
    const map = new Map(prefs.map((p: Any) => [p.contact_id, p.subscription]));
    const before = list.length;
    list = list.filter((ct: Any) => (map.get(ct.id) || topic?.default_subscription || "opt_in") === "opt_in");
    topicOptOut = before - list.length;
  }
  const sup = await allRows(() => db.from("suppressions").select("email").eq("team_id", teamId).order("email"));
  const s = new Set(sup.map((x: Any) => String(x.email).toLowerCase()));
  const total = sc.length;
  list = list.filter((ct: Any) => !s.has(ct.email));
  return { list, total, topicOptOut };
}
async function scheduleBroadcast(c: Ctx, id: string, when?: string | null) {
  await assertNotPaused(c);
  const { data: b } = await db.from("broadcasts").select("*").eq("team_id", c.teamId).eq("id", id).maybeSingle();
  if (!b) throw notFound("Broadcast");
  if (!["draft", "scheduled"].includes(b.status)) throw bad(`This broadcast is already ${b.status}`);
  if (!b.from) throw bad("Choose a sender before sending");
  if (!b.subject) throw bad("Add a subject before sending");
  // checkFrom only returns no domain for the shared onboarding sender, which may only email the team's own members.
  if (domainOf(b.from) === AGENT_DOMAIN) throw bad(`Broadcasts need your own verified domain; ${AGENT_DOMAIN} addresses are for one-to-one email.`);
  if (!(await checkFrom(c, b.from, []))) throw bad(`Broadcasts need your own verified domain. ${domainOf(b.from)} can only send test emails to your team.`);
  const { list } = await recipientsFor(c.teamId, b);
  await assertNewAccountVolume(c, list.length);
  checkBroadcastApproval(c.apiKey, list.length);
  if (!list.length) throw bad("This segment has no subscribed contacts");
  // From BROADCASTS_COUNT_FROM, broadcast emails use the monthly allowance: a spending cap (or the free allowance) applies.
  if (Date.now() >= Date.parse(BROADCASTS_COUNT_FROM) || (when && Date.parse(when) >= Date.parse(BROADCASTS_COUNT_FROM))) await checkQuota(c, list.length);
  const { html, text } = await compileBroadcast(b);
  const at = when ? new Date(when) : new Date();
  if (isNaN(at.getTime())) throw bad("scheduled_at must be an ISO 8601 date");
  const { count } = await db.from("broadcasts").select("id", { count: "exact", head: true }).eq("team_id", c.teamId).not("stamp_no", "is", null);
  const { data } = await db.from("broadcasts").update({ status: "scheduled", scheduled_at: at.toISOString(), html, text, recipients: list.length, stamp_no: b.stamp_no || (count || 0) + 1 }).eq("id", id).select().single();
  await emit(c.teamId, "broadcast.scheduled", broadcastPayload(data));
  if (at.getTime() <= Date.now() + 5000) waitUntil(startBroadcast(data));
  return data;
}
async function startBroadcast(b: Any) {
  const { data: claimed } = await db.from("broadcasts").update({ status: "sending" }).eq("id", b.id).eq("status", "scheduled").select("*");
  if (!claimed?.length) return;
  const { list } = await recipientsFor(b.team_id, b);
  await emit(b.team_id, "broadcast.sending", { ...broadcastPayload(claimed[0]), recipients: list.length });
  for (let i = 0; i < list.length; i += 500) {
    const rows = list.slice(i, i + 500).map((ct: Any) => ({ team_id: b.team_id, broadcast_id: b.id, contact_id: ct.id, from: b.from, to: [ct.email], reply_to: b.reply_to ? [b.reply_to] : null, subject: b.subject, status: "queued", tags: [{ name: "broadcast_id", value: b.id }] }));
    await db.from("emails").insert(rows);
  }
  await db.from("broadcasts").update({ recipients: list.length }).eq("id", b.id);
  await drainQueue(25_000, b.id);
}

// ---------------------------------------------------------------- queue worker (cron)
async function drainQueue(budgetMs: number, broadcastId?: string) {
  const start = Date.now();
  const rate = parseInt(Deno.env.get("SES_MAX_SEND_RATE") || "10");
  while (Date.now() - start < budgetMs) {
    let q = db.from("emails").select("id").eq("status", "queued").or(`scheduled_at.is.null,scheduled_at.lte.${new Date().toISOString()}`).order("created_at").limit(rate);
    if (broadcastId) q = q.eq("broadcast_id", broadcastId);
    const { data } = await q;
    if (!data?.length) break;
    const t0 = Date.now();
    await Promise.all(data.map((e: Any) => deliver(e.id)));
    const spent = Date.now() - t0;
    if (spent < 1000) await new Promise((r) => setTimeout(r, 1000 - spent));
  }
}
async function runCron() {
  const now = new Date().toISOString();
  // 1. scheduled transactional emails
  const { data: due } = await db.from("emails").update({ status: "queued" }).eq("status", "scheduled").lte("scheduled_at", now).select("id");
  // 2. scheduled broadcasts
  const { data: bc } = await db.from("broadcasts").select("*").eq("status", "scheduled").lte("scheduled_at", now);
  for (const b of bc || []) await startBroadcast(b);
  // 2b. the daily changelog email to every user (see changelog.ts)
  const changelogBroadcast = await runChangelog().catch((e) => { console.error("changelog", e); return null; });
  if (changelogBroadcast) await startBroadcast(changelogBroadcast);
  // 2c. inboxes whose deactivate_at has passed are marked deactivated (they already act deactivated), and the
  // WebSocket event log keeps 3 days.
  await db.from("inboxes").update({ deactivated_at: now }).is("deactivated_at", null).lte("deactivate_at", now).then(() => {}, (e: Any) => console.error("inbox deactivation", e));
  await db.from("live_events").delete().lt("created_at", new Date(Date.now() - 3 * 86400e3).toISOString()).then(() => {}, (e: Any) => console.error("live events cleanup", e));
  // 3. queue (retries + broadcast batches)
  await drainQueue(25_000);
  // 3a. screen received mail that arrived before screening existed (a few hundred a run until none are left)
  try {
    const { data: unscreened } = await db.from("emails").select("id,subject,text,html").eq("direction", "inbound").is("screening", null).order("created_at", { ascending: false }).limit(200);
    for (const e of unscreened || []) await db.from("emails").update({ screening: screenEmail(e) }).eq("id", e.id);
  } catch (e) { console.error("screen backlog", e); }
  // 3a''. abuse monitor (behaviour, any age), and the daily abuse digest for Delivrie's admins
  await abuseMonitor().catch((e) => console.error("abuse monitor", e));
  await abuseDigest().catch((e) => console.error("abuse digest", e));
  // 3a'. a spam-screening dry run requested by setting system_settings.spam_backtest = "run" (result stored beside it)
  const { data: bt } = await db.from("system_settings").select("key,value").in("key", ["spam_backtest", "spam_backtest_state"]);
  const btv = Object.fromEntries((bt || []).map((r: Any) => [r.key, r.value]));
  if (btv.spam_backtest === "run" || btv.spam_backtest === "running") {
    try {
      const prev = btv.spam_backtest === "running" ? JSON.parse(btv.spam_backtest_state || "null") : null;
      const st = await spamBacktest(30, prev);
      await setSetting("spam_backtest_state", JSON.stringify(st));
      await setSetting("spam_backtest", st.done ? "done" : "running");
      if (st.done) await setSetting("spam_backtest_result", JSON.stringify({ at: new Date().toISOString(), ...(await backtestReport(st)) }));
    } catch (e) { await setSetting("spam_backtest", "error"); await setSetting("spam_backtest_result", JSON.stringify({ error: String(e) })); }
  }
  // 3b. make recent conversation emails searchable by meaning (new mail is embedded as it arrives; this catches the rest)
  await embedBacklog(40, Date.now() + 15_000).catch((e) => console.error("embed backlog", e));
  // 4. finish broadcasts with nothing left to send
  const { data: sending } = await db.from("broadcasts").select("id,team_id").eq("status", "sending");
  for (const b of sending || []) {
    const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("broadcast_id", b.id).eq("status", "queued");
    if (!count) {
      const { data: done } = await db.from("broadcasts").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", b.id).eq("status", "sending").select("*");
      if (done?.length) {
        const { data: stats } = await db.rpc("broadcast_stats", { p_broadcast: b.id });
        await emit(done[0].team_id, "broadcast.sent", { ...broadcastPayload(done[0]), stats: stats ?? null });
      }
    }
  }
  // 5. webhook retries
  const { data: retries } = await db.from("webhook_deliveries").select("*").eq("delivered", false).not("next_attempt_at", "is", null).lte("next_attempt_at", now).limit(100);
  await Promise.all((retries || []).map((d: Any) => attemptDelivery(d)));
  // 6. poll pending domains every few minutes
  if (hasAws()) {
    const stale = new Date(Date.now() - 4 * 60e3).toISOString();
    const { data: pend } = await db.from("domains").select("*").in("status", ["pending", "not_started", "temporary_failure", "failed"]).is("ses_parked_at", null).or(`last_checked_at.is.null,last_checked_at.lt.${stale}`).limit(20);
    // Parked domains (taken out of SES while their DNS records are missing) only need a DNS look every 30 minutes.
    const { data: parked } = await db.from("domains").select("*").not("ses_parked_at", "is", null).lt("last_checked_at", new Date(Date.now() - 30 * 60e3).toISOString()).limit(20);
    for (const d of [...(pend || []), ...(parked || [])]) {
      let u = await verifyDomain(d).catch(() => null);
      // Still no DNS records two days in: take it out of SES before Amazon starts emailing about it.
      // Only after the warning email (sent at day 1 with the pause time) has had a day to be read.
      if (u && u.status !== "verified" && !u.ses_parked_at && Date.now() - new Date(u.created_at).getTime() > PARK_AFTER_MS && u.dns_nudged_at && Date.now() - new Date(u.dns_nudged_at).getTime() > WARN_BEFORE_MS - 3600e3 && !(u.records || []).some((r: Any) => r.group === "dkim" && r.status === "verified")) {
        const before = u;
        u = await parkDomain(u).catch((e) => { console.error("park failed", d.name, e); return before; });
        if (u?.ses_parked_at && !before.ses_parked_at) {
          const to = await teamAdminEmails(u.team_id), r = domainRecords(u);
          if (to.length) await sendBrand(to, Mail.domainPaused({ domain: u.name, domainId: u.id, records: r.list, missing: r.missing }), "domains").catch((e) => console.error("domain paused email", e));
        }
      }
      if (u && u.status !== d.status) await emit(d.team_id, "domain.updated", { id: u.id, name: u.name, status: u.status, region: u.region });
      if (u && u.status === "verified" && d.status !== "verified") await domainVerifiedEmail(u).catch((e) => console.error("domain verified email", e));
    }
    // Domains whose mail is being moved to Delivrie: check DNS and tell the admins at each stage.
    await moveCron(async (teamId, subject, text) => { const to = await teamAdminEmails(teamId); if (to.length) await notify(to, subject, "", text, "domains"); }, APP_URL).catch((e) => console.error("move cron", e));
    // A day after adding a domain that still doesn't verify, one email showing which records are missing.
    const day = new Date(Date.now() - 86400e3).toISOString();
    const { data: stuck } = await db.from("domains").select("*").neq("status", "verified").is("dns_nudged_at", null).is("ses_parked_at", null).lt("created_at", day).limit(10);
    for (const d of stuck || []) {
      await db.from("domains").update({ dns_nudged_at: new Date().toISOString() }).eq("id", d.id);
      const to = await teamAdminEmails(d.team_id);
      const { data: m } = await db.from("team_members").select("user_id").eq("team_id", d.team_id).eq("role", "admin").limit(1);
      const { data: prof } = m?.[0] ? await db.from("profiles").select("full_name").eq("id", m[0].user_id).maybeSingle() : { data: null };
      const r = domainRecords(d);
      if (to.length) await sendBrand(to, Mail.dnsCheckFailed({ name: to.length === 1 ? prof?.full_name : null, domain: d.name, domainId: d.id, records: r.list, missing: r.missing, pauseAt: Math.max(new Date(d.created_at).getTime() + PARK_AFTER_MS, Date.now() + WARN_BEFORE_MS) + 1800e3 }), "domains").catch((e) => console.error("dns nudge", e));
    }
  }
  // 7. reputation check, once an hour
  if (new Date().getUTCMinutes() === 23) {
    await reputationWatch().catch((e) => console.error("reputation watch failed", e));
    await platformBounceAlert().catch((e) => console.error("bounce alert failed", e));
  }
  // 9. support replies left unread for 5 minutes go out by email
  await mfaResetCron().catch((e) => console.error("mfa reset cron", e)); // two-factor resets whose 72 hours are up
  await supportCron().catch((e) => console.error("support email copies failed", e));
  // 10. welcome email, once a new account has confirmed its address
  await welcomeEmails().catch((e) => console.error("welcome emails failed", e));
  await weeklyDigests().catch((e) => console.error("weekly digests failed", e));
  if (new Date().getUTCMinutes() === 41) await bounceWatch().catch((e) => console.error("bounce watch failed", e));
  if (new Date().getUTCMinutes() % 10 === 3) await purgeAttachments().catch((e) => console.error("attachment purge failed", e));
  if (new Date().getUTCMinutes() === 47) await ensureAccountSuppression().catch((e) => console.error("account suppression failed", e));
  // 8. custom MAIL FROM records on verified domains, once an hour (see mailFromWatch)
  if (new Date().getUTCMinutes() === 37) await mailFromWatch().catch((e) => console.error("mail-from watch failed", e));

  return { scheduled_released: due?.length || 0, broadcasts_started: bc?.length || 0 };
}

// ---------------------------------------------------------------- reputation
// Pauses a team whose mail hurts our shared reputation: over the last 7 days, a bounce rate above 4% (at least
// 100 emails) or a complaint rate above 0.08% (at least 1,000 emails). Test addresses and system emails don't count.
// Team admins get an email saying why; a platform admin resumes the team from Admin → Teams.
const REPUTATION = { bounce: 0.04, bounceMin: 100, complaint: 0.0008, complaintMin: 300, days: 7 };

// Bounce breaker: runs as each hard bounce or complaint arrives (send.ts), so a bad sender is paused within seconds
// of the signal reaching us, not throttled up front. This is the primary abuse control — we don't cap how fast a
// legitimate account can send; we stop a bad one fast.
// Bounces: a team under 14 days old is paused at 5+ hard bounces over 5% of its last 50 emails; an older team at
// 10+ over 8% of its last 100.
// Complaints are the signal Amazon pauses whole accounts over (the November 2026 outage), so they're caught hard and
// at any age: a team under 14 days old is paused on its FIRST spam complaint, and ANY team at 2+ complaints making
// over 0.1% of its last 200 sends. A single abusive account can poison the shared pool well under the hourly 7-day
// check's 300-send floor, so this realtime rule sits in front of it. (reputationWatch still applies on top.)
async function bounceBreaker(teamId: string) {
  const { data: t } = await db.from("teams").select("id,name,created_at,sending_paused_at").eq("id", teamId).maybeSingle();
  if (!t || t.sending_paused_at) return;
  const young = Date.now() - new Date(t.created_at).getTime() < 14 * 864e5;
  const n = young ? 50 : 100;
  const { data } = await db.rpc("team_recent_bounces", { p_team: teamId, p_n: n });
  const sent = Number(data?.[0]?.sent || 0), bounced = Number(data?.[0]?.bounced || 0);
  let reason = "";
  if (young ? bounced >= 5 && bounced / sent > 0.05 : bounced >= 10 && bounced / sent > 0.08) {
    reason = `${bounced} of your last ${sent} emails bounced because the addresses don't exist (${(bounced / sent * 100).toFixed(0)}%). Sending a list with this many bad addresses hurts delivery for everyone, so we paused it straight away.`;
  } else if (young) {
    // A brand-new account has no track record, so a single spam complaint is enough to pause it on the spot.
    const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", teamId).eq("status", "complained").gte("created_at", new Date(Date.now() - 7 * 864e5).toISOString());
    if ((count || 0) >= 1) reason = `A recipient marked your email as spam in your first days on Delivrie. We paused sending so we can check the list was collected with permission.`;
  }
  // Complaint breaker for a team of any age: a low absolute count plus a rate well under Amazon's own review line.
  if (!reason) {
    const { data: cp } = await db.rpc("team_recent_complaints", { p_team: teamId, p_n: 200 });
    const cSent = Number(cp?.[0]?.sent || 0), complained = Number(cp?.[0]?.complained || 0);
    if (complained >= 2 && cSent > 0 && complained / cSent > 0.001) {
      reason = `${complained} of your last ${cSent} emails were marked as spam (${(complained / cSent * 100).toFixed(1)}%). Spam complaints above a fraction of a percent put every Delivrie sender's delivery at risk, so we paused sending while we check how this list was collected.`;
    }
  }
  if (!reason) return;
  // Trusted or staff workspace: never paused. Delivrie's admins get told instead, since this affects Amazon's view of us.
  if (await teamExempt(teamId)) { if (await rateHit(`trusted-bounce:${teamId}`, 86400, 1)) await alertAdmins(`Trusted sender ${t.name || teamId}: high bounces or complaints`, `${reason}\n\nThis workspace is a trusted sender, so it was NOT paused. Check it in Admin -> Workspaces.`).catch(() => {}); return; }
  // In its first 30 days an account has no track record to weigh this against: stopped for review like scam content.
  // Bounces and complaints feed the risk score (a ban only at 75). The pause below still applies: it protects every
  // customer's deliverability, and it's lifted when the list is cleaned.
  if (Date.now() - new Date(t.created_at).getTime() < 30 * 864e5 && (await stopForBehaviour(teamId, "Bounces or spam complaints in its first 30 days", reason)) === "banned") return;
  const { data: p } = await db.from("teams").update({ sending_paused_at: new Date().toISOString(), sending_paused_reason: reason }).eq("id", teamId).is("sending_paused_at", null).select("id,name").maybeSingle();
  if (!p) return;
  console.log("bounce breaker paused", teamId, sent, bounced);
  await notifyPaused(p, reason).catch((e) => console.error("pause notice failed", e));
  await alertAdmins(`Paused ${p.name}: bounces`, `Delivrie paused ${p.name} automatically.\n\n${reason}\n\nReview it in Admin -> Teams.`).catch(() => {});
}

// An account under 3 days old (free or paying: scam rings pay with stolen cards) that suddenly mails lots of different domains looks like a bought or scraped list
// (the pattern of the phishing accounts in November). Its sending is held until someone reviews it.
const NEW_ACCOUNT_DOMAINS = 30;
async function holdNewListBlast(c: Ctx, bodies: Any[]) {
  if (await teamExempt(c.teamId)) return; // trusted or staff workspace
  const { data: t } = await db.from("teams").select("id,name,created_at,plan_transactional").eq("id", c.teamId).maybeSingle();
  if (!t || Date.now() - new Date(t.created_at).getTime() > 3 * 864e5) return;
  const fresh = new Set<string>();
  for (const b of bodies) for (const a of asArray(b?.to)) { const d = domainOf(a); if (d && !/test\.delivrie\.io$/.test(d)) fresh.add(d); }
  const { data: seen } = await db.rpc("team_recent_domains", { p_team: c.teamId, p_hours: 24 });
  if (Number(seen || 0) + fresh.size <= NEW_ACCOUNT_DOMAINS) return;
  // Not a pause on its own any more: a signal for the risk score (risk.ts), which bans at 75.
  const r = await assessTeam(c.teamId, { event: `New account emailing ${Number(seen || 0) + fresh.size} different domains in its first days` });
  if (r.action === "banned") throw new HttpError(403, "account_suspended", "Your account is under review. We've emailed you; if it's legitimate we'll restore it.");
}

// A sending domain that looks made for phishing stops the account for review before it's even added:
//   - a bank, post office, tax office or big brand in the name (credit-agricole-secure.com, paypal-help.net);
//   - words like secure/verify/login/account/update in the name;
//   - registered in the last 30 days (public RDAP record) on a high-abuse ending (.fit, .site, .click, .top, …).
// Every scam ring so far used domains like ijcionline.my, drutgams.site, birdreseb.fit registered days before.
const RISKY_DOMAIN_TLDS = new Set(["fit", "site", "click", "top", "xyz", "online", "shop", "store", "icu", "buzz", "cyou", "sbs", "cfd", "monster", "rest", "lol", "quest", "bond", "zip", "mov", "work", "support", "live", "fun", "beauty", "hair", "skin", "my", "today", "life", "world", "space", "website", "pw", "cc", "ws", "tk", "ml", "ga", "cf", "gq"]);
const PHISHY_DOMAIN_WORDS = /(^|[.-])(secure|verify|verification|login|signin|account|update|support|billing|wallet|auth|confirm|security|alert|unlock|recovery|helpdesk|customer-?care)([.-]|$)/;
const DOMAIN_BRANDS = ["paypal", "apple", "icloud", "microsoft", "office365", "outlook", "netflix", "amazon", "google", "facebook", "instagram", "whatsapp", "coinbase", "binance", "metamask", "dhl", "fedex", "usps", "royalmail", "chronopost", "colissimo", "laposte", "creditagricole", "credit-agricole", "bnpparibas", "societegenerale", "labanquepostale", "ameli", "impots", "santander", "hsbc", "barclays", "lloyds", "natwest", "chase", "wellsfargo", "bankofamerica", "citibank", "gtbank", "opay", "moniepoint", "kuda", "zenithbank", "accessbank", "firstbank", "irs", "hmrc", "docusign", "dropbox"];
async function domainRegistered(name: string): Promise<Date | null> {
  try {
    const r = await fetch(`https://rdap.org/domain/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(4000), headers: { accept: "application/rdap+json" } });
    if (!r.ok) return null;
    const j = await r.json();
    const ev = (j?.events || []).find((e: Any) => e?.eventAction === "registration");
    return ev?.eventDate ? new Date(ev.eventDate) : null;
  } catch { return null; }
}
async function checkNewDomain(c: Ctx, name: string) {
  if (!name || !c.userId && !c.apiKey) return;
  const { data: staff } = c.userId ? await db.from("platform_admins").select("user_id").eq("user_id", c.userId).maybeSingle() : { data: null };
  if (staff || await teamExempt(c.teamId)) return;
  const label = name.split(".").slice(0, -1).join(".");
  const compactName = label.replace(/[^a-z0-9]/g, "");
  const brand = DOMAIN_BRANDS.find((b) => compactName.includes(b.replace(/-/g, "")));
  let why = "";
  const known = await domainIsKnownScam(name);
  if (known) why = `Domain ${name} was used by a banned scammer (${known})`;
  else if (brand) why = `Domain ${name} uses the name "${brand}"`;
  else if (PHISHY_DOMAIN_WORDS.test(label)) why = `Domain ${name} is named like a login or security page`;
  else if (RISKY_DOMAIN_TLDS.has(name.split(".").pop() || "")) {
    const reg = await domainRegistered(name);
    if (reg && Date.now() - reg.getTime() < 30 * 864e5) why = `Domain ${name} was registered ${Math.max(0, Math.round((Date.now() - reg.getTime()) / 864e5))} day(s) ago on a high-abuse ending (.${name.split(".").pop()})`;
  }
  if (!why) return;
  // A known scam domain or a brand's name is refused outright (refusing a domain isn't a ban). Anything else is
  // allowed and counts in the risk score's domain part once it's added (POST /domains scores the workspace).
  if (known || brand) {
    waitUntil(stopForBehaviour(c.teamId, why, "Refused when the domain was added.").then(() => {}, () => {}));
    throw new HttpError(422, "domain_not_allowed", known ? `${name} can't be used on Delivrie.` : `${name} uses the name of a well-known brand ("${brand}"), so it can't be added. Use your own domain.`);
  }
}

// The monitor: runs every minute from the cron and looks at behaviour, at any account age, even after the new-account
// limit has lifted or an admin approved more volume. What's off stops the account for review (banned, addresses
// blocked, owners emailed) just like scam content (abuse_guard.ts):
//   - a sudden jump in volume: over 300 emails in the last hour and more than 6x its usual hourly rate for the past week;
//   - linked to a banned account: signed in from a browser or network address of someone banned (ban evasion).
async function abuseMonitor() {
  // The risk score (risk.ts), refreshed for every workspace under 30 days old that sent mail in the last 10 minutes,
  // at most once per 10 minutes each: volume, bounces and complaints build up as it sends.
  const { data: active } = await db.from("emails").select("team_id").eq("direction", "outbound").gte("created_at", new Date(Date.now() - 6e5).toISOString()).limit(2000);
  const ids = [...new Set((active || []).map((r: Any) => r.team_id))];
  if (ids.length) {
    const { data: young } = await db.from("teams").select("id").in("id", ids).gte("created_at", new Date(Date.now() - 30 * 864e5).toISOString()).is("sending_paused_at", null).is("trusted_at", null);
    for (const t of young || []) if (await rateHit(`risk-tick:${t.id}`, 600, 1)) await assessTeam(t.id, { event: "Routine check while sending" }).catch((e) => console.error("risk tick", t.id, e));
  }
  const { data: spikes } = await db.rpc("monitor_volume_spikes");
  for (const r of (spikes || []) as Any[]) await stopForBehaviour(r.team_id, "Sudden jump in sending volume", `${r.last_hour} emails in the last hour against a usual ${Number(r.usual_hourly).toFixed(0)} an hour over the past week.`);
  const { data: linked } = await db.rpc("monitor_linked_to_banned");
  for (const r of (linked || []) as Any[]) {
    const { data: mem } = await db.from("team_members").select("team_id").eq("user_id", r.user_id);
    if (!mem?.length) { await db.auth.admin.updateUserById(r.user_id, { ban_duration: "87600h" } as Any); continue; }
    for (const m of mem) await banEvader({ userId: r.user_id, teamId: m.team_id, via: "monitor" }, r.why).catch(() => {});
  }
}

// New accounts get a daily limit for their first week, whatever plan they pay for: 200 emails a day for the first 3
// days, 1,000 a day until day 7. The phishing rings of Nov–Dec 2026 paid for plans and sent 1,700+ emails within hours
// of signing up. A Delivrie admin can lift it early (Admin → Workspaces → Approve volume).
const NEW_ACCOUNT_CAPS: [number, number][] = [[3, 200], [7, 1000]];
async function assertNewAccountVolume(c: Ctx, adding: number) {
  if (await teamExempt(c.teamId)) return; // trusted or staff workspace
  const { data: t } = await db.from("teams").select("created_at,volume_approved_at").eq("id", c.teamId).maybeSingle();
  if (!t || t.volume_approved_at) return;
  // Delivrie's own workspaces (a staff member belongs to them) aren't limited.
  const { data: mem } = await db.from("team_members").select("user_id").eq("team_id", c.teamId);
  const { data: staff } = mem?.length ? await db.from("platform_admins").select("user_id").in("user_id", mem.map((m: Any) => m.user_id)).limit(1) : { data: [] };
  if (staff?.length) return;
  const days = (Date.now() - new Date(t.created_at).getTime()) / 864e5;
  const cap = NEW_ACCOUNT_CAPS.find(([d]) => days < d)?.[1];
  if (!cap) return;
  const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", c.teamId).eq("direction", "outbound").gte("created_at", new Date(Date.now() - 864e5).toISOString()).not("status", "in", "(canceled,failed)");
  if ((count || 0) + adding <= cap) return;
  throw new HttpError(429, "new_account_limit", `New accounts can send ${cap.toLocaleString("en-US")} emails a day for their first ${days < 3 ? "3 days" : "week"}; you've sent ${(count || 0).toLocaleString("en-US")} in the last 24 hours. It lifts automatically as the account ages. Need more sooner? Email support@delivrie.io.`);
}

// A new account opened with a disposable (throwaway) inbox is a strong abuse signal, so its sending is held for a
// quick human review the moment it tries to send — a pause, not a rate limit. Legitimate senders never see this
// (freemail like gmail.com is not treated as disposable). We don't cap how fast a legitimate new account can send;
// abuse is stopped by pausing bad accounts within seconds of the first spam/bounce signal (see bounceBreaker), not
// by throttling everyone. Runs on the API/SMTP send path next to holdNewListBlast.
async function holdDisposableSignup(c: Ctx) {
  if (await teamExempt(c.teamId)) return; // trusted or staff workspace
  const { data: t } = await db.from("teams").select("id,name,created_at,created_by,sending_paused_at").eq("id", c.teamId).maybeSingle();
  if (!t || t.sending_paused_at || !t.created_by) return;
  // Only worth checking while the account is new; an aged account was already screened on its first sends.
  if (Date.now() - new Date(t.created_at).getTime() > 14 * 864e5) return;
  const { data: u } = await db.auth.admin.getUserById(t.created_by);
  const email = u?.user?.email;
  if (!email) return;
  const { data: bad } = await db.rpc("email_is_disposable", { p_email: email });
  if (bad !== true) return;
  // Not a pause on its own any more: a signal for the risk score (risk.ts), which bans at 75.
  const r = await assessTeam(c.teamId, { event: `Signed up with a disposable address (${email})` });
  if (r.action === "banned") throw new HttpError(403, "account_suspended", "Your account is under review. We've emailed you; if it's legitimate we'll restore it.");
}

// Outbound content screening for unproven senders (under 14 days old): a pure pattern matcher (outbound_scan.ts) that
// catches phishing/scam content before it reaches SES, so a fresh fraudulent signup can't land its first pool-
// poisoning blast while we wait for complaints to come back. A "review" verdict holds the whole account for a human
// look — a pause, not a rate limit, so legitimate senders are never throttled; the rules key on scam-shaped content
// (crypto/seed-phrase harvesting, prize/gift-card scams, brand impersonation + a security lure) and deliberately
// ignore plain "verify your email" / "reset your password". Established accounts skip it entirely.
function displayNameOf(from: string): string { return displayName(from); }
function displayName(from: string): string { const m = String(from || "").match(/^\s*"?([^"<]*?)"?\s*</); return m ? m[1].trim() : ""; }
async function holdPhishingContent(c: Ctx, bodies: Any[]) {
  if (await teamExempt(c.teamId)) return; // trusted or staff workspace
  const { data: t } = await db.from("teams").select("id,name,created_at,sending_paused_at").eq("id", c.teamId).maybeSingle();
  if (!t || t.sending_paused_at) return;
  if (Date.now() - new Date(t.created_at).getTime() > 14 * 864e5) return; // only unproven accounts
  const { data: doms } = await db.from("domains").select("name").eq("team_id", c.teamId).eq("status", "verified");
  const ownDomains = (doms || []).map((d: Any) => String(d.name).toLowerCase());
  let hit: { reasons: string[]; score: number } | null = null;
  for (const b of bodies) {
    const r = scanOutbound({ subject: b?.subject, html: b?.html, text: b?.text, fromName: displayName(b?.from), fromDomain: domainOf(b?.from || ""), ownDomains, rules: await activeRules() });
    if (r.verdict !== "clean") { hit = r; break; }
  }
  if (!hit || (await setting("spam_guard")) === "observe") return;
  // Not a pause on its own any more: a signal for the risk score (risk.ts), which bans at 75.
  const r = await assessTeam(c.teamId, { scan: hit as Any, event: `Phishing-shaped content from a new account: ${hit.reasons.slice(0, 2).join("; ")}` });
  if (r.action === "banned") throw new HttpError(403, "account_suspended", "Your account is under review. We've emailed you; if it's legitimate we'll restore it.");
}

setAbuseDeps({
  alertAdmins: (s, t) => alertAdmins(s, t).catch(() => {}),
  onIpBlocked: (ip) => { blocked.ips.add(ip); },
  domainRegistered: (name) => domainRegistered(name),
  // Every stopped account is told it's under review, whoever they are (genuine customers get their account back).
  notifyReview: async (t) => {
    const to = await teamAdminEmails(t.id);
    if (to.length) await sendBrand(to, Mail.notice(`We're reviewing ${t.name}'s sending`, `Something written in ${t.name} on Delivrie reads like spam or a scam, so we stopped its sending straight away and signed everyone out while a person on our team reviews it. Nothing else was sent.\n\nIf it's legitimate, we'll restore the account and tell you what triggered the check, usually within 24 hours. If it isn't, the account stays closed.\n\nAsk for a review here, with what you were sending and who it was going to: https://delivrie.io/review`), "deliverability");
  },
});
// Content screening at send time (spam_guard.ts) stops accounts the same way abuse_guard.ts does at write time.
setSpamPauseHook(async (t, _reason, scan, sample) => {
  // Same policy as abuse_guard.ts: stopped, banned and told it's under review, whoever the account is.
  const { data: full } = await db.from("teams").select("id,name,created_at,plan_transactional").eq("id", t.id).maybeSingle();
  if (full) await stopForReview({ userId: null, teamId: full.id, via: "send" }, full, scan, sample.subject, "send").catch(() => {});
});

// Emails Delivrie's own admins (owners and admins in Admin -> Admins).
async function alertAdmins(subject: string, text: string) {
  const { data: rows } = await db.from("platform_admins").select("user_id,role");
  const to: string[] = [];
  for (const r of (rows || []) as Any[]) {
    if (r.role !== "owner" && r.role !== "admin") continue; // not usage viewers or support people
    const { data } = await db.auth.admin.getUserById(r.user_id);
    if (data?.user?.email) to.push(data.user.email);
  }
  const html = text.split("\n\n").map((x) => `<p>${x.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("");
  await notify(to, subject, html, text);
}

// Platform bounce rate across all teams, last 7 days. Amazon reviews accounts at 5%; this warns at 3%, once a day.
async function platformBounceAlert() {
  const { data } = await db.rpc("platform_bounce_stats", { p_days: 7 });
  const sent = Number(data?.[0]?.sent || 0), bounced = Number(data?.[0]?.bounced || 0);
  if (sent < 200 || bounced / sent <= 0.03) return;
  const { data: last } = await db.from("system_settings").select("value").eq("key", "bounce_alert_at").maybeSingle();
  if (last?.value && Date.now() - new Date(String(last.value)).getTime() < 864e5) return;
  await db.from("system_settings").upsert({ key: "bounce_alert_at", value: new Date().toISOString() });
  await alertAdmins(`Bounce rate is ${(bounced / sent * 100).toFixed(1)}%`, `Delivrie's hard-bounce rate over the last 7 days is ${(bounced / sent * 100).toFixed(1)}% (${bounced} of ${sent} emails). Amazon SES starts reviewing accounts at 5% and pauses them at 10%.\n\nCheck which teams the bounces come from in Admin -> Teams, and pause any that are sending to a bad list.`);
}
async function reputationWatch() {
  const { data: stats } = await db.rpc("reputation_stats", { p_days: REPUTATION.days });
  const paused: string[] = [];
  for (const r of (stats || []) as Any[]) {
    const sent = Number(r.sent), b = Number(r.bounced) / sent, c = Number(r.complained) / sent;
    let reason = "";
    if (sent >= REPUTATION.bounceMin && b > REPUTATION.bounce) reason = `Bounce rate of ${(b * 100).toFixed(1)}% over the last ${REPUTATION.days} days (${Number(r.bounced)} of ${sent} emails). The limit is 4%.`;
    else if (sent >= REPUTATION.complaintMin && c > REPUTATION.complaint) reason = `Spam complaint rate of ${(c * 100).toFixed(2)}% over the last ${REPUTATION.days} days (${Number(r.complained)} of ${sent} emails). The limit is 0.08%.`;
    if (!reason) {
      // Close to the limit: one warning a week, before we have to pause.
      if (sent >= REPUTATION.bounceMin && b > REPUTATION.bounce * 0.75) {
        const { data: w } = await db.from("teams").update({ bounce_warned_at: new Date().toISOString() }).eq("id", r.team_id).is("sending_paused_at", null).or(`bounce_warned_at.is.null,bounce_warned_at.lt.${new Date(Date.now() - 7 * 86400e3).toISOString()}`).select("id,name").maybeSingle();
        if (w) {
          const { data: src } = await db.from("emails").select("broadcast_id").eq("team_id", w.id).eq("status", "bounced").not("broadcast_id", "is", null).gte("created_at", new Date(Date.now() - 7 * 86400e3).toISOString()).limit(200);
          const counts = new Map<string, number>(); for (const e of src || []) counts.set(e.broadcast_id, (counts.get(e.broadcast_id) || 0) + 1);
          const top = [...counts].sort((a, b2) => b2[1] - a[1])[0];
          const { data: bc } = top && top[1] >= Number(r.bounced) / 2 ? await db.from("broadcasts").select("name").eq("id", top[0]).maybeSingle() : { data: null };
          const to = await teamAdminEmails(w.id);
          if (to.length) await sendBrand(to, Mail.bounceWarning({ team: w.name, rate: b, complaintRate: c, sent, bounced: Number(r.bounced), source: bc?.name ? `the “${bc.name}” broadcast` : null, pauseAt: REPUTATION.bounce }), "deliverability").catch((e) => console.error("bounce warning", e));
        }
      }
      continue;
    }
    if (await teamExempt(r.team_id)) { if (await rateHit(`trusted-rep:${r.team_id}`, 86400, 1)) await alertAdmins(`Trusted sender over the bounce/complaint line`, `${reason}\n\nWorkspace ${r.team_id} is a trusted sender, so it was NOT paused. Check it in Admin -> Workspaces.`).catch(() => {}); continue; }
    const { data: t } = await db.from("teams").update({ sending_paused_at: new Date().toISOString(), sending_paused_reason: reason }).eq("id", r.team_id).is("sending_paused_at", null).select("id,name").maybeSingle();
    if (!t) continue; // already paused
    paused.push(t.id);
    await notifyPaused(t, reason).catch((e) => console.error("pause notice failed", e));
  }
  return { paused };
}
// "Your webhook endpoint is failing": once a delivery has failed 4 times, at most once a day per webhook.
setOnWebhookFailing(async (hook, d, status, body, next) => {
  const dayAgo = new Date(Date.now() - 86400e3).toISOString();
  const { data: claimed } = await db.from("webhooks").update({ failing_alerted_at: new Date().toISOString() }).eq("id", hook.id).or(`failing_alerted_at.is.null,failing_alerted_at.lt.${dayAgo}`).select("id").maybeSingle();
  if (!claimed) return;
  const [{ count: failed }, { data: firstFail }, to] = await Promise.all([
    db.from("webhook_deliveries").select("id", { count: "exact", head: true }).eq("webhook_id", hook.id).eq("delivered", false).gte("created_at", dayAgo),
    db.from("webhook_deliveries").select("created_at").eq("webhook_id", hook.id).eq("delivered", false).gte("created_at", new Date(Date.now() - 3 * 86400e3).toISOString()).order("created_at").limit(1),
    teamAdminEmails(hook.team_id),
  ]);
  if (to.length) await sendBrand(to, Mail.webhookFailing({ endpoint: hook.endpoint, event: d.event_type, status: status || null, attempts: Math.max(failed || 0, d.attempts + 1), since: firstFail?.[0]?.created_at || d.created_at, nextRetry: next, body: body ? body.slice(0, 300) : null, webhookId: hook.id }), "developers");
});

// "Your week" (Figma 2.6): Mondays from 08:00 UTC, to the admins of every team that sent email last week.
// Claimed per team and ISO week in system_settings, so overlapping cron runs never send it twice.
async function weeklyDigests() {
  const now = new Date();
  // Each team picks its day and hour (Metrics → Weekly digest); the default is Monday 08:00 UTC.
  const week = (() => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); const y = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return `${d.getUTCFullYear()}-W${Math.ceil(((d.getTime() - y.getTime()) / 864e5 + 1) / 7)}`; })();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 7)).toISOString();
  const { data: active } = await db.from("emails").select("team_id").eq("direction", "outbound").gte("created_at", since).not("tags", "cs", JSON.stringify([{ name: "system" }])).limit(5000);
  const teams = [...new Set((active || []).map((r: Any) => r.team_id))];
  let sent = 0;
  for (const teamId of teams) {
    if (sent >= 20) break; // a few per minute; the next runs pick up the rest
    const key = `digest:${teamId}`;
    const cfg = (await insightsSettings(teamId)).digest;
    if (!cfg.enabled || now.getUTCDay() !== cfg.day || now.getUTCHours() < cfg.hour) continue;
    const { data: last } = await db.from("system_settings").select("value").eq("key", key).maybeSingle();
    if (String(last?.value || "") === week) continue;
    await db.from("system_settings").upsert({ key, value: week });
    const [{ data: days }, { data: t }] = await Promise.all([db.rpc("email_metrics", { p_team: teamId, p_since: since }), db.from("teams").select("name,plan_transactional").eq("id", teamId).maybeSingle()]);
    const tot = (k: string) => (days || []).reduce((n: number, d: Any) => n + Number(d[k] || 0), 0);
    if (!tot("sent")) continue;
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const { count: used } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", teamId).eq("direction", "outbound").gte("created_at", month);
    const L = LIMITS[t?.plan_transactional || "free"] || LIMITS.free;
    const to = cfg.to.length ? cfg.to : await teamAdminEmails(teamId);
    if (to.length && await sendBrand(to, Mail.weeklyDigest({ team: t?.name || "Your team", sent: tot("sent"), delivered: tot("delivered"), opened: tot("opened"), used: used || 0, limit: L.month || null }), "updates")) sent++;
  }
}

async function welcomeEmails() {
  const { data: rows } = await db.from("profiles").select("id,full_name,last_team_id,created_at").is("welcome_sent_at", null).gt("created_at", new Date(Date.now() - 7 * 86400e3).toISOString()).limit(10);
  for (const pr of rows || []) {
    const { data: u } = await db.auth.admin.getUserById(pr.id);
    if (!u?.user?.email || !u.user.email_confirmed_at) continue;
    // Claim it first so two overlapping runs can't both send.
    const { data: claimed } = await db.from("profiles").update({ welcome_sent_at: new Date().toISOString() }).eq("id", pr.id).is("welcome_sent_at", null).select("id").maybeSingle();
    if (!claimed) continue;
    const { data: dom } = pr.last_team_id ? await db.from("domains").select("name").eq("team_id", pr.last_team_id).limit(1) : { data: null };
    await sendBrand([u.user.email], Mail.welcome({ name: pr.full_name, domain: dom?.[0]?.name || null }), "welcome");
  }
}
async function notifyPaused(t: Any, reason: string) {
  const to = await teamAdminEmails(t.id);
  if (!to.length) return;
  const { count: queued } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", t.id).in("status", ["queued", "scheduled"]);
  const m = reason.match(/Bounce rate of ([\d.]+)%/);
  const { data: adm } = await db.from("team_members").select("user_id").eq("team_id", t.id).eq("role", "admin").limit(1);
  const { data: prof } = adm?.[0] && to.length === 1 ? await db.from("profiles").select("full_name").eq("id", adm[0].user_id).maybeSingle() : { data: null };
  const spam = reason.match(/Spam complaint rate of ([\d.]+)%/);
  if (spam) { await sendBrand(to, Mail.complaintsPaused({ team: t.name, rate: Number(spam[1]) / 100, limit: REPUTATION.complaint }), "deliverability"); return; }
  await sendBrand(to, Mail.sendingPaused({ name: prof?.full_name, team: t.name, reason, rate: m ? Number(m[1]) / 100 : null, queued: queued ?? undefined, pausedAt: new Date().toISOString() }), "deliverability");
}
async function assertNotPaused(c: Ctx) {
  const { data: t } = await db.from("teams").select("sending_paused_at,sending_paused_reason,sending_held_at").eq("id", c.teamId).single();
  if (t?.sending_held_at) throw new HttpError(403, "sending_held", "Your team paused all sending. A person on the team can resume it in Settings → Sending.");
  if (t?.sending_paused_at) throw new HttpError(403, "sending_paused", `Sending is paused for this account. ${t.sending_paused_reason || ""} Contact support@delivrie.io to resume.`.replace(/\s+/g, " ").trim());
}

// ---------------------------------------------------------------- router
type Handler = (req: Request, c: Ctx, p: Record<string, string>, url: URL, body: Any) => Promise<Response | unknown>;
const routes: [string, RegExp, string[], Handler][] = [];
function route(method: string, path: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp("^" + path.replace(/:([a-z_]+)/g, (_m, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push([method, re, keys, h]);
}
const list = (data: unknown[], extra: Any = {}) => ({ object: "list", data, ...extra });
// inboxes and the Inbox, then automations, events, usage, received mail (registered first so /emails/received wins over /emails/:id)
registerMore(route, { needFull, upsertContacts, recipientsFor });
registerWriter(route, { needFull });
registerVercel(route);
registerInbox(route, { needFull, sendEmails });
registerSubAccounts(route, needFull);
registerImap(route, { needFull });
route("GET", "/events/live", async (_r, c, _p, url) => await liveList(c, url));
registerDedicated(route, { needFull });
registerExtra(route, { needFull, sendEmails });
initAgent({ sendEmails });
setOnInboundMail(onInboundMail);
registerSupport(route);

// emails
route("POST", "/emails", async (req, c, _p, _u, b) => (await sendEmails(c, [b], req.headers.get("idempotency-key")))[0]);
route("POST", "/emails/batch", async (req, c, _p, _u, b) => {
  if (!Array.isArray(b)) throw bad("Body must be an array of emails");
  if (b.length > 100) throw bad("A batch can contain at most 100 emails");
  if (b.some((x: Any) => x.attachments?.length || x.scheduled_at)) throw bad("Batch emails don't support attachments or scheduled_at");
  return { data: await sendEmails(c, b, req.headers.get("idempotency-key"), true) };
});
route("GET", "/emails", async (_r, c, _p, url) => {
  needFull(c);
  const { limit, offset } = pageParams(url);
  const { data } = await db.from("emails").select("id,from,to,subject,status,created_at,scheduled_at").eq("team_id", c.teamId).eq("direction", url.searchParams.get("direction") || "outbound").order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  return list((data || []).map((e: Any) => ({ ...e, last_event: e.status })), { has_more: (data || []).length === limit });
});
// Emails held for approval (a key's approval_over), and the team-wide pause. Approving and resuming need a person
// in the dashboard; any full access key may pause, so a script or an agent can stop sending in an emergency.
route("GET", "/emails/held", async (_r, c) => {
  needFull(c);
  const { data } = await db.from("emails").select("id,from,to,cc,bcc,subject,created_at,scheduled_at,held_reason,api_key_id").eq("team_id", c.teamId).eq("status", "held").order("created_at", { ascending: false }).limit(500);
  const keyIds = [...new Set((data || []).map((e: Any) => e.api_key_id).filter(Boolean))];
  const { data: ks } = keyIds.length ? await db.from("api_keys").select("id,name,prefix").in("id", keyIds) : { data: [] };
  const names = new Map((ks || []).map((k: Any) => [k.id, `${k.name} (${k.prefix}…)`]));
  return list((data || []).map((e: Any) => ({ object: "email", ...e, status: "held", recipients: (e.to?.length || 0) + (e.cc?.length || 0) + (e.bcc?.length || 0), api_key: e.api_key_id ? names.get(e.api_key_id) || "Deleted key" : null })));
});
route("POST", "/emails/held/approve", async (_r, c, _p, _u, b) => {
  needFull(c); needPerson(c);
  const r = await releaseHeld(c.teamId, b?.all === true ? "all" : asArray(b?.ids), "approve", c.email || c.userId || "dashboard");
  for (let i = 0; i < r.ids.length; i += 50) waitUntil(Promise.all(r.ids.slice(i, i + 50).map((id) => deliver(id))));
  return { object: "list", approved: r.count, ids: r.ids };
});
route("POST", "/emails/held/discard", async (_r, c, _p, _u, b) => {
  needFull(c); needPerson(c);
  const r = await releaseHeld(c.teamId, b?.all === true ? "all" : asArray(b?.ids), "discard", c.email || c.userId || "dashboard");
  return { object: "list", discarded: r.count, ids: r.ids };
});
route("GET", "/sending", async (_r, c) => {
  const { data: t } = await db.from("teams").select("sending_held_at,sending_held_by,sending_paused_at,sending_paused_reason").eq("id", c.teamId).single();
  const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", c.teamId).eq("status", "held");
  return { object: "sending", paused: !!t?.sending_held_at, paused_at: t?.sending_held_at || null, paused_by: t?.sending_held_by || null, held: count || 0, paused_by_delivrie: t?.sending_paused_at ? { at: t.sending_paused_at, reason: t.sending_paused_reason } : null };
});
route("POST", "/sending/pause", async (_r, c) => {
  needFull(c);
  const by = c.app ? `${c.app} (connected app)` : c.apiKey ? `API key ${c.apiKey.name || c.apiKey.prefix}` : c.email || "A team member";
  await setSendingHeld(c.teamId, true, by);
  return { object: "sending", paused: true, paused_by: by };
});
route("POST", "/sending/resume", async (_r, c) => {
  needFull(c); needPerson(c);
  const r = await setSendingHeld(c.teamId, false, c.email || "dashboard");
  for (let i = 0; i < (r.ids || []).length; i += 50) waitUntil(Promise.all(r.ids!.slice(i, i + 50).map((id) => deliver(id))));
  return { object: "sending", paused: false, released: r.released };
});
route("GET", "/emails/:id", (_r, c, p) => { needFull(c); return getEmail(c, p.id); });
route("PATCH", "/emails/:id", async (_r, c, p, _u, b) => {
  const { data: e } = await db.from("emails").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!e) throw notFound("Email");
  if (e.status !== "scheduled") throw bad("Only scheduled emails can be updated");
  const t = parseWhen(b?.scheduled_at);
  if (!t) throw bad("scheduled_at must be an ISO 8601 date or a phrase like \"in 1 hour\"");
  await db.from("emails").update({ scheduled_at: t.toISOString() }).eq("id", e.id);
  return { object: "email", id: e.id };
});
route("POST", "/emails/:id/cancel", async (_r, c, p) => {
  const { data } = await db.from("emails").update({ status: "canceled" }).eq("team_id", c.teamId).eq("id", p.id).eq("status", "scheduled").select("id,team_id");
  if (!data?.length) throw bad("Only scheduled emails can be canceled");
  await db.from("email_events").insert({ email_id: p.id, team_id: c.teamId, type: "canceled", data: {} });
  return { object: "email", id: p.id };
});

route("POST", "/emails/:id/forward", async (_r, c, p, _u, b) => {
  needFull(c); // forwarding reads the email, received mail included, which a sending-only key can't do
  const { data: e } = await db.from("emails").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!e) throw notFound("Email");
  const to = asArray(b?.to);
  if (!to.length) throw bad("Add who to forward it to");
  if (!b?.from) throw bad("Choose a From address on a verified domain");
  const note = String(b?.note || "").trim();
  const escH = (x: string) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const head = [`From: ${e.from}`, `Date: ${new Date(e.sent_at || e.created_at).toUTCString()}`, `Subject: ${e.subject}`, `To: ${(e.to || []).join(", ")}`];
  const original = e.html || (e.text ? `<pre style="white-space:pre-wrap;font:inherit">${escH(e.text)}</pre>` : "");
  const html = `${note ? `<p>${escH(note).replace(/\n/g, "<br>")}</p>` : ""}<div style="color:#6b6f76">---------- Forwarded message ----------<br>${head.map(escH).join("<br>")}</div><br>${original}`;
  const text = `${note ? note + "\n\n" : ""}---------- Forwarded message ----------\n${head.join("\n")}\n\n${e.text || ""}`;
  const subject = /^fwd?:/i.test(e.subject || "") ? e.subject : `Fwd: ${e.subject || ""}`;
  // Stored files go along (sent and received mail keeps them for 30 days); pass attachments: false to leave them out.
  const attachments = b?.attachments === false ? [] : await loadAttachments(e);
  const [out] = await sendEmails(c, [{ from: b.from, to, subject, html, text, tags: [{ name: "forwarded_from", value: e.id }], ...(attachments.length ? { attachments } : {}) }], null);
  return { object: "email", id: out.id, forwarded_from: e.id, attachments: attachments.length };
});

// claim a domain another team added, by proving DNS control (TXT _delivrie-claim)
const CLAIM_HOST = "_delivrie-claim";
const claimOut = (cl: Any) => ({ object: "domain_claim", id: cl.id, name: cl.name, status: cl.status, expires_at: cl.expires_at, record: { type: "TXT", name: CLAIM_HOST, value: `delivrie-claim=${cl.token}` } });
route("POST", "/domains/claims", async (_r, c, _p, _u, b) => {
  needFull(c);
  const name = String(b?.name || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const { data: existing } = await db.from("domains").select("id,team_id").eq("name", name).maybeSingle();
  if (!existing) throw bad(`${name} isn't on Delivrie yet. Add it as a new domain instead.`);
  if (name === AGENT_DOMAIN) notAgentDomain({ name });
  await checkNewDomain(c, name); // same risky-domain and known-scam checks as adding a new domain
  if (existing.team_id === c.teamId) throw bad(`${name} is already in this team.`);
  await checkLimit(c, "domains", "domains", "custom domain");
  const { data: open } = await db.from("domain_claims").select("*").eq("team_id", c.teamId).eq("name", name).eq("status", "pending").gt("expires_at", new Date().toISOString()).maybeSingle();
  if (open) return claimOut(open);
  const token = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: cl } = await db.from("domain_claims").insert({ team_id: c.teamId, name, region: b?.region || "eu-west-1", token, created_by: c.userId }).select().single();
  return claimOut(cl);
});
route("POST", "/domains/claims/:id/verify", async (_r, c, p) => {
  needFull(c);
  const { data: cl } = await db.from("domain_claims").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!cl) throw notFound("Claim");
  if (cl.status === "claimed") return { ...claimOut(cl), claimed: true };
  if (new Date(cl.expires_at) < new Date()) { await db.from("domain_claims").update({ status: "expired" }).eq("id", cl.id); throw bad("This claim expired. Start a new one."); }
  const answers = await doh(`${CLAIM_HOST}.${cl.name}`, "TXT");
  if (!answers.some((a) => a.replace(/\s+/g, "") === `delivrie-claim=${cl.token}`)) {
    return { ...claimOut(cl), claimed: false, message: `We couldn't find the TXT record at ${CLAIM_HOST}.${cl.name} yet. DNS changes can take up to an hour.` };
  }
  const { data: d } = await db.from("domains").select("*").eq("name", cl.name).maybeSingle();
  if (!d) throw bad(`${cl.name} was removed from Delivrie. Add it as a new domain.`);
  const from = d.team_id;
  if (from !== c.teamId) {
    await db.from("api_keys").update({ domain_id: null }).eq("domain_id", d.id);
    await db.from("domains").update({ team_id: c.teamId }).eq("id", d.id);
    await emit(from, "domain.updated", { id: d.id, name: d.name, status: "claimed_by_another_team", region: d.region });
    await emit(c.teamId, "domain.created", { id: d.id, name: d.name, status: d.status, region: d.region });
  }
  const { data: done } = await db.from("domain_claims").update({ status: "claimed", claimed_at: new Date().toISOString(), claimed_from: from }).eq("id", cl.id).select().single();
  return { ...claimOut(done), claimed: true, domain_id: d.id };
});

// domains
const domainOut = (d: Any) => ({ object: "domain", id: d.id, name: d.name, status: d.status, region: d.region, region_label: regionLabel(d.region), records: d.records, created_at: d.created_at, click_tracking: d.click_tracking, open_tracking: d.open_tracking, tls: d.tls, return_path: d.return_path, receiving_enabled: d.receiving_enabled, receiving_subdomain: d.receiving_subdomain, receiving_mode: d.receiving_mode, receiving_addresses: d.receiving_addresses, receiving_forward_to: d.receiving_forward_to || [], receiving_move: d.receiving_move || null, receiving_verified_at: d.receiving_verified_at });
async function getDomain(c: Ctx, id: string) {
  const q = db.from("domains").select("*").eq("team_id", c.teamId);
  const { data } = id.includes(".") ? await q.eq("name", id).maybeSingle() : await q.eq("id", id).maybeSingle();
  if (!data) throw notFound("Domain");
  return data;
}
route("GET", "/domains", async (_r, c) => { needFull(c); const { data } = await db.from("domains").select("*").eq("team_id", c.teamId).order("created_at", { ascending: false }); return list((data || []).map(domainOut)); });
route("POST", "/domains", async (_r, c, _p, _u, b) => {
  needFull(c);
  if (ENFORCE_LIMITS && await teamSandboxed(c.teamId)) throw new HttpError(402, "plan_required", "Custom domains start on the Basic plan, $4 a month for 8,000 emails. Upgrade in Billing, then add your domain.");
  await checkLimit(c, "domains", "domains", "custom domain");
  const want = String(b?.name || "").trim().toLowerCase();
  const { data: taken } = await db.from("domains").select("team_id").eq("name", want).maybeSingle();
  if (taken && taken.team_id !== c.teamId) throw new HttpError(409, "domain_in_use", `${want} is already added to another Delivrie team. If it's yours, claim it by proving you control its DNS.`);
  await checkNewDomain(c, want);
  const d = await createDomain(c.teamId, String(b?.name || ""), b?.region || "eu-west-1", b || {});
  waitUntil(stopForBehaviour(c.teamId, `Added the domain ${d.name}`, "").then(() => {}, () => {}));
  await emit(c.teamId, "domain.created", { id: d.id, name: d.name, status: d.status, region: d.region });
  return domainOut(d);
});
route("GET", "/domains/:id", async (_r, c, p, url) => {
  needFull(c);
  const d = await getDomain(c, p.id);
  // ?include=mail_provider: who receives the root domain's mail today (shown when setting up receiving).
  if (url.searchParams.get("include") === "mail_provider") {
    const servers = await otherMailServers(d.name);
    return { ...domainOut(d), mail_provider: servers.length ? { name: mailProviderName(servers), servers } : null };
  }
  return domainOut(d);
});
route("POST", "/domains/:id/verify", async (_r, c, p) => {
  needFull(c);
  const d = await getDomain(c, p.id);
  const u = await verifyDomain(d);
  if (u.status !== d.status) await emit(c.teamId, "domain.updated", { id: u.id, name: u.name, status: u.status, region: u.region });
  if (u.status === "verified" && d.status !== "verified") waitUntil(domainVerifiedEmail(u));
  return domainOut(u);
});
// One-click DNS on Cloudflare: the customer's own Cloudflare token (Zone: Read + DNS: Edit) is used for this request
// only, never stored, and blanked out of request logs. Records are only ever added, never changed or deleted.
// Adds the domain's missing records on Cloudflare with the given token (a pasted API token, or an OAuth access token
// from "Sign in with Cloudflare"), then verifies. Add-only; the token is used once and never stored.
async function applyCloudflare(teamId: string, d: Any, token: string) {
  const result = await cloudflareSetup(token, d.name, d.records || []);
  const u = result.created.length ? await verifyDomain(d) : d;
  if (u.status !== d.status) await emit(teamId, "domain.updated", { id: u.id, name: u.name, status: u.status, region: u.region });
  if (u.status === "verified" && d.status !== "verified") waitUntil(domainVerifiedEmail(u));
  return { result, domain: u };
}
route("POST", "/domains/:id/cloudflare", async (_r, c, p, _u, b) => {
  needFull(c);
  const d = await getDomain(c, p.id);
  try { const { result, domain } = await applyCloudflare(c.teamId, d, String(b?.api_token || "")); return { ...domainOut(domain), cloudflare: result }; }
  catch (e) {
    if (e instanceof CloudflareError) throw new HttpError(e.code === "cloudflare_unreachable" || e.code === "cloudflare_error" ? 502 : 422, e.code, e.message);
    throw e;
  }
});
// Whether "Sign in with Cloudflare" is available (both OAuth secrets set). The dashboard shows the button if so.
route("GET", "/domains/cloudflare/oauth", async () => ({ configured: cfOauthConfigured() }));
// Start the OAuth flow for a domain: returns the Cloudflare authorize URL for the browser to open.
route("POST", "/domains/:id/cloudflare/authorize", async (_r, c, p, _u, b) => {
  needFull(c);
  const d = notAgentDomain(await getDomain(c, p.id));
  return await createCfOauthRequest(c.teamId, c.userId, d.id, checkReturnTo(b?.return_to));
});
// The dashboard reads the outcome of an OAuth setup for its own team after Cloudflare sends the browser back.
route("GET", "/domains/cloudflare/result", async (_r, c, _p, url) => {
  const r = await readCfResult(c.teamId, url.searchParams.get("state") || "");
  if (!r) throw notFound("Setup");
  return r;
});
/** agents.delivrie.io carries every team's instant agent addresses: nobody changes or deletes it through the API. */
function notAgentDomain(d: Any) {
  if (d?.name === AGENT_DOMAIN) throw new HttpError(403, "domain_managed", `${AGENT_DOMAIN} is managed by Delivrie: it serves every team's instant agent addresses, so it can't be changed or deleted here.`);
  return d;
}
route("PATCH", "/domains/:id", async (_r, c, p, _u, b) => { needFull(c); return domainOut(await updateDomainConfig(notAgentDomain(await getDomain(c, p.id)), b || {})); });
// Moving all of a domain's mail to Delivrie from its current provider (see move.ts).
route("POST", "/domains/:id/receiving/move", async (_r, c, p, _u, b) => {
  needFull(c);
  const d = notAgentDomain(await getDomain(c, p.id));
  const action = String(b?.action || "start");
  if (action === "start") return domainOut(await startMove(d));
  if (action === "check") return domainOut((await checkMove(d)).domain);
  if (action === "cancel") { const out = await cancelMove(d); return { ...domainOut(out), restore: out.restore }; }
  throw bad("action is start, check or cancel");
});
route("DELETE", "/domains/:id", async (_r, c, p) => { needFull(c); const d = notAgentDomain(await getDomain(c, p.id)); await deleteDomain(d); return { object: "domain", id: d.id, deleted: true }; });

// audit log, every plan: newest first, filter by action prefix or actor, cursor with ?before=<id>. Enterprise sees
// the full history; other plans see the last AUDIT_DAYS days (everything is recorded, so upgrading shows it all).
const AUDIT_DAYS = 30;
// The AI behind a change, for the dashboard's AI activity tab (same rules as app/js/pages/audit.ts).
const AI_CLIENTS: [RegExp, string][] = [[/claude|anthropic/i, "Claude"], [/codex/i, "Codex"], [/chatgpt|openai/i, "ChatGPT"], [/cursor/i, "Cursor"], [/windsurf|codeium/i, "Windsurf"], [/\bv0\b/i, "v0"], [/antigravity|gemini/i, "Gemini"], [/copilot|vscode|visual studio code/i, "GitHub Copilot"]];
function aiOf(r: Any): string | null {
  if (r.actor_type !== "app" && r.actor_type !== "api_key") return null;
  const hay = `${r.actor_label || ""} ${r.user_agent || ""}`;
  for (const [re, name] of AI_CLIENTS) if (re.test(hay)) return name;
  return r.actor_type === "app" ? (r.actor_label || "AI assistant") : null;
}
route("GET", "/audit-logs", async (_r, c, _p, url) => {
  needFull(c);
  const { data: t } = await db.from("teams").select("plan_transactional").eq("id", c.teamId).single();
  const full = t?.plan_transactional === "enterprise";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);
  let q = db.from("audit_logs").select("id,created_at,actor_type,actor_id,actor_label,action,target_type,target_id,target_label,metadata,ip,user_agent").eq("team_id", c.teamId).order("id", { ascending: false }).limit(limit + 1);
  if (!full) q = q.gte("created_at", new Date(Date.now() - AUDIT_DAYS * 86400e3).toISOString());
  const before = Number(url.searchParams.get("before"));
  if (before) q = q.lt("id", before);
  const action = url.searchParams.get("action");
  if (action) q = q.like("action", `${action.replace(/[%_]/g, "")}%`);
  const actor = url.searchParams.get("actor");
  if (actor) q = q.eq("actor_id", actor);
  const { data, error } = await q;
  if (error) throw new HttpError(500, "internal_error", error.message);
  const rows = (data || []).slice(0, limit);
  return { object: "list", has_more: (data || []).length > limit, history_days: full ? null : AUDIT_DAYS, data: rows.map((r: Any) => ({ object: "audit_log", ...r, id: String(r.id), ai: aiOf(r) })) };
});

// api keys
route("GET", "/api-keys", async (_r, c) => { needFull(c); const { data } = await db.from("api_keys").select(KEY_COLUMNS).eq("team_id", c.teamId).eq("mail_session", false).order("created_at", { ascending: false }); return list(data || []); });
route("POST", "/api-keys", async (_r, c, _p, _u, b) => {
  needFull(c);
  const name = String(b?.name || "").trim();
  if (!name) throw bad("Missing `name`");
  const permission = b?.permission === "sending_access" || b?.permission === "sending" ? "sending" : "full";
  const token = "dlv_" + randomToken(24);
  // A key with guardrails can't mint a key without them.
  if (hasGuardrails(c.apiKey)) needPerson(c);
  const rules = keyRulesFrom(b);
  if (rules.recipient_rule === "domains" && !rules.recipient_domains?.length) throw bad("Add at least one domain to `recipient_domains`, or choose another `recipient_rule`");
  // An inbox key (inbox: id or address) only sees and acts on that inbox: its threads, drafts and replies, and sending
  // from its address. Only a person or an unscoped key can make one.
  let inboxId: string | null = null, podId: string | null = null;
  if (b?.pod || b?.pod_id) {
    if (b?.inbox || b?.inbox_id) throw bad("A key can be limited to an inbox or to a pod, not both");
    if (c.inboxScope) needPerson(c);
    const ref = String(b.pod_id || b.pod).trim();
    const { data: pd } = await db.from("pods").select("id").eq("team_id", c.teamId).eq(/^[0-9a-f-]{36}$/i.test(ref) ? "id" : "client_id", ref).maybeSingle();
    if (!pd) throw notFound("Pod");
    podId = pd.id;
  }
  if (b?.inbox || b?.inbox_id) {
    if (c.apiKey?.inbox_id) needPerson(c);
    const ref = String(b.inbox_id || b.inbox).trim().toLowerCase();
    const { data: ib } = await db.from("inboxes").select("id").eq("team_id", c.teamId).eq(/^[0-9a-f-]{36}$/.test(ref) ? "id" : "address", ref).maybeSingle();
    if (!ib) throw notFound("Inbox");
    inboxId = ib.id;
  }
  const { data, error } = await db.from("api_keys").insert({ team_id: c.teamId, name, prefix: token.slice(0, 8), key_hash: await sha256(token), permission: inboxId || podId ? "full" : permission, domain_id: b?.domain_id || null, inbox_id: inboxId, pod_id: podId, created_by: c.userId, ...rules }).select("id").single();
  if (error) throw bad(error.message);
  waitUntil((async () => {
    const [to, { data: team }, { data: dom }, { data: prof }] = await Promise.all([teamAdminEmails(c.teamId), db.from("teams").select("name").eq("id", c.teamId).single(), b?.domain_id ? db.from("domains").select("name").eq("id", b.domain_id).maybeSingle() : Promise.resolve({ data: null }), c.userId ? db.from("profiles").select("full_name,email").eq("id", c.userId).maybeSingle() : Promise.resolve({ data: null })]);
    const by = prof?.full_name || prof?.email || (c.apiKey ? `API key ${c.apiKey.name || c.apiKey.prefix}` : c.app || "Someone");
    if (to.length) await sendBrand(to, Mail.apiKeyCreated({ team: team?.name || "your", name, access: permission === "sending" ? "Sending only" : "Full access", domain: dom?.name || null, prefix: token.slice(0, 8), by }), "security");
  })());
  return { id: data.id, token };
});
route("DELETE", "/api-keys/:id", async (_r, c, p) => { needFull(c); await db.from("api_keys").delete().eq("team_id", c.teamId).eq("id", p.id); return { object: "api_key", id: p.id, deleted: true }; });

// contacts
route("GET", "/contacts", async (_r, c, _p, url) => {
  needFull(c);
  const { limit, offset } = pageParams(url);
  let q = db.from("contacts").select("*").eq("team_id", c.teamId).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  const after = url.searchParams.get("created_after");
  if (after) q = q.gte("created_at", after === "today" ? new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString() : after);
  const { data } = await q;
  return list(data || [], { has_more: (data || []).length === limit });
});
route("POST", "/contacts", async (_r, c, _p, _u, b) => { needFull(c); const [ct] = await upsertContacts(c, [b], asArray(b?.segments ?? b?.segment_id)); return { object: "contact", id: ct.id }; });
route("GET", "/contacts/:id", async (_r, c, p) => { needFull(c); return { object: "contact", ...(await findContact(c, decodeURIComponent(p.id))) }; });
route("PATCH", "/contacts/:id", async (_r, c, p, _u, b) => {
  needFull(c);
  const ct = await findContact(c, decodeURIComponent(p.id));
  const patch: Any = {};
  for (const k of ["first_name", "last_name", "unsubscribed"]) if (k in (b || {})) patch[k] = b[k];
  if (b?.properties) patch.properties = { ...ct.properties, ...b.properties };
  const { data } = await db.from("contacts").update(patch).eq("id", ct.id).select().single();
  await emit(c.teamId, "contact.updated", { id: data.id, email: data.email, first_name: data.first_name ?? null, last_name: data.last_name ?? null, unsubscribed: data.unsubscribed });
  return { object: "contact", id: data.id };
});
route("DELETE", "/contacts/:id", async (_r, c, p) => { needFull(c); const ct = await findContact(c, decodeURIComponent(p.id)); await db.from("contacts").delete().eq("id", ct.id); await emit(c.teamId, "contact.deleted", { id: ct.id, email: ct.email, first_name: ct.first_name ?? null, last_name: ct.last_name ?? null, unsubscribed: ct.unsubscribed }); return { object: "contact", id: ct.id, deleted: true }; });

// segments
route("GET", "/segments", async (_r, c) => { needFull(c); const { data } = await db.from("segments").select("*").eq("team_id", c.teamId).order("created_at"); return list(data || []); });
route("POST", "/segments", async (_r, c, _p, _u, b) => { needFull(c); if (!b?.name) throw bad("Missing `name`"); const { data } = await db.from("segments").insert({ team_id: c.teamId, name: b.name }).select().single(); return { object: "segment", id: data.id, name: data.name }; });
route("DELETE", "/segments/:id", async (_r, c, p) => { needFull(c); await db.from("segments").delete().eq("team_id", c.teamId).eq("id", p.id); return { object: "segment", id: p.id, deleted: true }; });
route("POST", "/segments/:id/contacts", async (_r, c, p, _u, b) => {
  needFull(c);
  const { data: s } = await db.from("segments").select("id").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!s) throw notFound("Segment");
  const items = Array.isArray(b?.contacts) ? b.contacts : [b];
  const cts = await upsertContacts(c, items.map((x: Any) => typeof x === "string" ? { email: x } : x), [p.id]);
  return { object: "segment", id: p.id, added: cts?.length || 0 };
});

// broadcasts
route("GET", "/broadcasts", async (_r, c) => { needFull(c); const { data } = await db.from("broadcasts").select("id,name,status,segment_id,scheduled_at,sent_at,created_at").eq("team_id", c.teamId).order("created_at", { ascending: false }); return list(data || []); });
route("POST", "/broadcasts", async (_r, c, _p, _u, b) => {
  needFull(c);
  const content = b?.content || { blocks: b?.html ? [{ id: "h1", type: "html", html: b.html }] : (b?.text ? [{ id: "t1", type: "text", html: String(b.text).replace(/\n/g, "<br>") }] : []) };
  const { data, error } = await db.from("broadcasts").insert({ team_id: c.teamId, name: b?.name || b?.subject || "Untitled", from: b?.from, reply_to: b?.reply_to, segment_id: b?.segment_id, topic_id: b?.topic_id, subject: b?.subject, preview_text: b?.preview_text, content, created_by: c.userId }).select().single();
  if (error) throw bad(error.message);
  await emit(c.teamId, "broadcast.created", broadcastPayload(data));
  return { object: "broadcast", id: data.id };
});
route("GET", "/broadcasts/:id", async (_r, c, p) => { needFull(c); const { data } = await db.from("broadcasts").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle(); if (!data) throw notFound("Broadcast"); const { data: stats } = await db.rpc("broadcast_stats", { p_broadcast: p.id }); return { object: "broadcast", ...data, stats }; });
route("POST", "/broadcasts/:id/send", async (_r, c, p, _u, b) => { needFull(c); const d = await scheduleBroadcast(c, p.id, b?.scheduled_at); return { object: "broadcast", id: d.id, status: d.status, scheduled_at: d.scheduled_at, recipients: d.recipients, stamp_no: d.stamp_no }; });
route("POST", "/broadcasts/:id/cancel", async (_r, c, p) => { needFull(c); const { data } = await db.from("broadcasts").update({ status: "draft", scheduled_at: null }).eq("team_id", c.teamId).eq("id", p.id).eq("status", "scheduled").select("*"); if (!data?.length) throw bad("Only scheduled broadcasts can be canceled"); await emit(c.teamId, "broadcast.canceled", broadcastPayload(data[0])); return { object: "broadcast", id: p.id, status: "draft" }; });
route("DELETE", "/broadcasts/:id", async (_r, c, p) => { needFull(c); const { data: gone } = await db.from("broadcasts").delete().eq("team_id", c.teamId).eq("id", p.id).neq("status", "sending").select("*"); if (!gone?.length) { const { data: b } = await db.from("broadcasts").select("status").eq("team_id", c.teamId).eq("id", p.id).maybeSingle(); if (!b) throw notFound("Broadcast"); throw bad("This broadcast is sending. It can be deleted once it has finished."); } await emit(c.teamId, "broadcast.deleted", { ...broadcastPayload(gone[0]), deleted: true }); return { object: "broadcast", id: p.id, deleted: true }; });
// GET /broadcasts/:id/recipients is in more.ts

// templates
route("GET", "/templates", async (_r, c, _p, url) => {
  needFull(c);
  let q = db.from("templates").select("id,name,alias,status,published_version,folder_id,created_at,updated_at").eq("team_id", c.teamId).order("created_at");
  const f = url.searchParams.get("folder");
  if (f === "none") q = q.is("folder_id", null); else if (f) q = q.eq("folder_id", (await templateFolder(c.teamId, f)).id);
  const { data } = await q; return list(data || []);
});
route("GET", "/templates/:id", async (_r, c, p) => { needFull(c); const q = db.from("templates").select("*").eq("team_id", c.teamId); const { data } = /^[0-9a-f-]{36}$/i.test(p.id) ? await q.eq("id", p.id).maybeSingle() : await q.eq("alias", p.id).maybeSingle(); if (!data) throw notFound("Template"); return { object: "template", ...data }; });
route("POST", "/templates", async (_r, c, _p, _u, b) => {
  needFull(c);
  if (!b?.name) throw bad("Missing `name`");
  // HTML sent by the API or the CLI is kept as written, like an import in the dashboard.
  const content = b.content || (typeof b.html === "string" ? { raw: b.html, blocks: [] } : { blocks: [] });
  const folder_id = b.folder ? (await templateFolder(c.teamId, String(b.folder))).id : null;
  const { data, error } = await db.from("templates").insert({ team_id: c.teamId, name: b.name, alias: b.alias || null, folder_id, from: b.from, subject: b.subject, content, html: null, variables: b.variables || (typeof b.html === "string" ? usedVars(b.html).map((name: string) => ({ name, type: "string" })) : []), created_by: c.userId }).select().single();
  if (error) throw bad(error.message.includes("duplicate") ? "A template with this alias already exists" : error.message);
  return { object: "template", id: data.id };
});
route("POST", "/templates/:id/publish", async (_r, c, p) => {
  needFull(c);
  const { data: t } = await db.from("templates").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!t) throw notFound("Template");
  const html = t.html && !(t.content?.blocks?.length) && typeof t.content?.raw !== "string" ? t.html : renderBlocks(t.content, { subject: t.subject });
  const text = blocksToText(t.content) || null;
  const used = new Set([...usedVars(t.subject), ...usedVars(html)]);
  const defined = new Set((t.variables || []).map((v: Any) => v.name));
  const missing = [...used].filter((v) => !defined.has(v));
  const { data: last } = await db.from("template_versions").select("version").eq("template_id", t.id).order("version", { ascending: false }).limit(1);
  const version = (last?.[0]?.version || 0) + 1;
  let byName: string | null = null;
  if (c.userId) { const { data: pr } = await db.from("profiles").select("full_name,email").eq("id", c.userId).maybeSingle(); byName = pr?.full_name || pr?.email || null; }
  await db.from("template_versions").insert({ template_id: t.id, team_id: c.teamId, version, published: true, created_by: c.userId, created_by_name: byName, snapshot: { name: t.name, subject: t.subject, from: t.from, reply_to: t.reply_to, content: t.content, html, text, variables: t.variables } });
  await db.from("templates").update({ status: "published", published_version: version, html, text }).eq("id", t.id);
  return { object: "template", id: t.id, version, warnings: missing.length ? [`Variables without a definition: ${missing.join(", ")}`] : [] };
});

// webhooks
route("GET", "/webhooks", async (_r, c) => { needFull(c); const { data } = await db.from("webhooks").select("id,endpoint,events,status,created_at").eq("team_id", c.teamId); return list(data || []); });
route("POST", "/webhooks", async (_r, c, _p, _u, b) => {
  needFull(c);
  const endpoint = await webhookEndpoint(b?.endpoint);
  if (!Array.isArray(b?.events) || !b.events.length) throw bad("Choose at least one event");
  await checkLimit(c, "webhooks", "webhooks", "webhook endpoint");
  const secret = "whsec_" + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))));
  const { data } = await db.from("webhooks").insert({ team_id: c.teamId, endpoint, events: b.events, signing_secret: secret }).select().single();
  return { object: "webhook", id: data.id, signing_secret: secret };
});
route("GET", "/webhooks/:id/events", async (_r, c, p) => { needFull(c); const { data } = await db.from("webhook_deliveries").select("id,event_id,event_type,status_code,attempts,delivered,created_at,updated_at").eq("team_id", c.teamId).eq("webhook_id", p.id).order("created_at", { ascending: false }).limit(100); return list(data || []); });
route("POST", "/webhooks/:id/test", async (_r, c, p) => {
  needFull(c);
  const { data: h } = await db.from("webhooks").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!h) throw notFound("Webhook");
  const { data: d } = await db.from("webhook_deliveries").insert({ webhook_id: h.id, team_id: c.teamId, event_id: "evt_" + randomToken(12), event_type: h.events[0] || "email.delivered", payload: { type: h.events[0] || "email.delivered", created_at: new Date().toISOString(), data: { test: true, email_id: crypto.randomUUID(), from: "Delivrie <test@delivrie.dev>", to: ["you@example.com"], subject: "Test event from Delivrie" } } }).select().single();
  await attemptDelivery(d, true);
  const { data: after } = await db.from("webhook_deliveries").select("*").eq("id", d.id).single();
  return after;
});
route("POST", "/webhook-deliveries/:id/replay", async (_r, c, p) => {
  needFull(c);
  const { data: d } = await db.from("webhook_deliveries").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle();
  if (!d) throw notFound("Delivery");
  await attemptDelivery(d, true);
  const { data: after } = await db.from("webhook_deliveries").select("*").eq("id", d.id).single();
  return after;
});

// suppressions
route("GET", "/suppressions", async (_r, c) => { needFull(c); const { data } = await db.from("suppressions").select("*").eq("team_id", c.teamId).order("created_at", { ascending: false }).limit(1000); return list(data || []); });
route("POST", "/suppressions", async (_r, c, _p, _u, b) => { needFull(c); const emails = asArray(b?.email ?? b?.emails).map((e) => e.toLowerCase()); if (!emails.length) throw bad("Missing `email`"); await db.from("suppressions").upsert(emails.map((email) => ({ team_id: c.teamId, email, reason: "manual" })), { onConflict: "team_id,email", ignoreDuplicates: true }); return { object: "suppression", added: emails.length }; });
route("DELETE", "/suppressions/:email", async (_r, c, p) => {
  needFull(c);
  const email = decodeURIComponent(p.email).toLowerCase();
  await db.from("suppressions").delete().eq("team_id", c.teamId).eq("email", email);
  // An address on a domain this team has verified and receives mail for is the team's own mailbox (its staff mail,
  // say): a bounce from before the domain moved here shouldn't block it forever, so it also comes off this team's
  // platform-wide entry and SES's account-level list. Anyone else's address stays suppressed there.
  const host = email.split("@")[1] || "";
  const { data: own } = host ? await db.from("domains").select("id").eq("team_id", c.teamId).eq("name", host).eq("status", "verified").eq("receiving_enabled", true).maybeSingle() : { data: null };
  if (own) {
    await db.from("global_suppressions").delete().eq("email", email).eq("team_id", c.teamId);
    const ses = await sesUnsuppress(email).catch((e) => ({ error: (e as Error).message }));
    if (Object.values(ses).some((v) => String(v).startsWith("failed") || String(v) === (ses as Any).error)) console.error("ses unsuppress", email, JSON.stringify(ses));
    return { deleted: true, own_address: true, amazon_ses: ses };
  }
  return { deleted: true };
});

// metrics & logs
route("GET", "/metrics", async (_r, c, _p, url) => {
  needFull(c);
  const days = Math.min(parseInt(url.searchParams.get("days") || "15"), 90);
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const { data } = await db.rpc("email_metrics", { p_team: c.teamId, p_since: since, p_domain: url.searchParams.get("domain_id") });
  const sum = (k: string) => (data || []).reduce((s: number, r: Any) => s + Number(r[k]), 0);
  const sent = sum("sent");
  return { days: data, totals: { sent, delivered: sum("delivered"), opened: sum("opened"), clicked: sum("clicked"), bounced: sum("bounced"), complained: sum("complained") }, rates: { delivery: sent ? sum("delivered") / sent : 0, bounce: sent ? sum("bounced") / sent : 0, complaint: sent ? sum("complained") / sent : 0 } };
});
route("GET", "/logs", async (_r, c, _p, url) => { needFull(c); const { limit, offset } = pageParams(url); const { data } = await db.from("request_logs").select("id,endpoint,method,status,user_agent,created_at").eq("team_id", c.teamId).order("created_at", { ascending: false }).range(offset, offset + limit - 1); return list(data || []); });
route("GET", "/logs/:id", async (_r, c, p) => { needFull(c); const { data } = await db.from("request_logs").select("*").eq("team_id", c.teamId).eq("id", p.id).maybeSingle(); if (!data) throw notFound("Log"); return data; });

// ---------------------------------------------------------------- dashboard-only helpers
const dash = (h: Handler): Handler => (req, c, p, u, b) => { if (c.via !== "dashboard") throw forbidden("This endpoint is only available from the dashboard"); return h(req, c, p, u, b); };

const isPlatformAdmin = async (userId: string | null) => { if (!userId) return false; const { data } = await db.from("platform_admins").select("role").eq("user_id", userId).in("role", ["owner", "admin"]).maybeSingle(); return !!data; };
// Single sign-on: turn the saved setup on in Supabase Auth, or off again (team admins; SSO is on Enterprise).
route("POST", "/dashboard/sso/activate", dash(async (_r, c) => {
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).maybeSingle();
  if (me?.role !== "admin") throw forbidden("Only admins can change single sign-on");
  const { data: t } = await db.from("teams").select("plan_transactional").eq("id", c.teamId).single();
  if (!SSO_PLANS.has(t?.plan_transactional || "") && !(await isPlatformAdmin(c.userId))) throw new HttpError(402, "plan_required", "Single sign-on is on the Enterprise plan. Talk to sales to turn it on: https://delivrie.io/contact-sales");
  return await activateSso(c.teamId);
}));
route("POST", "/dashboard/sso/deactivate", dash(async (_r, c) => {
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).maybeSingle();
  if (me?.role !== "admin") throw forbidden("Only admins can change single sign-on");
  return await deactivateSso(c.teamId);
}));
route("GET", "/dashboard/status", dash(async (_r, c) => {
  const { data: d } = await db.from("domains").select("region").eq("team_id", c.teamId).limit(1);
  const { data: t } = await db.from("teams").select("plan_transactional,credits,created_at").eq("id", c.teamId).single();
  // Customers only learn whether sending works; account-wide quota and provider details are for platform admins.
  const full = await accountStatus(d?.[0]?.region || "eu-west-1");
  const { data: adm } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).neq("role", "support").maybeSingle() : { data: null };
  const aws = adm ? full : { configured: !!full?.configured, sending: full?.configured ? full?.sending !== false : false };
  return { credits: t?.credits || 0, aws, system_from: SYSTEM_FROM ? senderFrom(SYSTEM_FROM) : null, regions: (await sendingRegions()).map((id) => ({ id, label: regionLabel(id) })), limits_enforced: ENFORCE_LIMITS, plan: t?.plan_transactional || "free", limits: LIMITS[t?.plan_transactional || "free"] || LIMITS.free,
    sandbox: sandboxed(t), free_trial_until: freeTrialUntil(t), free_trial_emails: FREE_TRIAL_EMAILS, free_grace_until: (t?.plan_transactional || "free") === "free" && t?.created_at && t.created_at < SANDBOX_START && Date.now() < Date.parse(FREE_GRACE_END) ? FREE_GRACE_END : null };
}));
// Admin → Domains (Figma Admin, Customers → Domains): every domain on Delivrie with its workspace, status and 30-day
// numbers. Platform admins only.
route("GET", "/dashboard/admin/domains", dash(async (_r, c, _p, url) => {
  const { data: adm } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).neq("role", "support").maybeSingle() : { data: null };
  if (!adm) throw forbidden("Only platform admins can see this");
  const status = url.searchParams.get("status") || "";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase().replace(/[%,()]/g, "");
  let dq = db.from("domains").select("id,name,team_id,status,region,created_at,verified_at,receiving_enabled,ses_parked_at,mailfrom_parked_at,dns_nudged_at").order("created_at", { ascending: false }).limit(1000);
  if (status === "verified") dq = dq.eq("status", "verified"); else if (status === "pending") dq = dq.neq("status", "verified").is("ses_parked_at", null); else if (status === "paused") dq = dq.not("ses_parked_at", "is", null);
  if (q) dq = dq.ilike("name", `%${q}%`);
  const { data: doms, error } = await dq;
  if (error) throw error;
  const teamIds = [...new Set((doms || []).map((d: Any) => d.team_id))];
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  const [{ data: teams }, { data: mail }, totals] = await Promise.all([
    teamIds.length ? db.from("teams").select("id,name,plan_transactional").in("id", teamIds) : Promise.resolve({ data: [] }),
    (doms || []).length ? db.from("emails").select("domain_id,status").in("domain_id", (doms || []).map((d: Any) => d.id)).eq("direction", "outbound").gte("created_at", since).limit(100000) : Promise.resolve({ data: [] }),
    Promise.all([db.from("domains").select("id", { count: "exact", head: true }), db.from("domains").select("id", { count: "exact", head: true }).eq("status", "verified"), db.from("domains").select("id", { count: "exact", head: true }).not("ses_parked_at", "is", null), db.from("domains").select("id", { count: "exact", head: true }).eq("receiving_enabled", true)]),
  ]);
  const tm = new Map((teams || []).map((t: Any) => [t.id, t]));
  const per = new Map<string, Any>();
  for (const e of mail || []) { const r = per.get(e.domain_id) || { sent: 0, delivered: 0, bounced: 0, complained: 0 }; r.sent++; if (["delivered", "opened", "clicked"].includes(e.status)) r.delivered++; if (e.status === "bounced") r.bounced++; if (e.status === "complained") r.complained++; per.set(e.domain_id, r); }
  const [all, verified, paused, receiving] = totals.map((x: Any) => x.count || 0);
  return {
    object: "list", totals: { domains: all, verified, pending: all - verified - paused, paused, receiving, teams: teamIds.length },
    data: (doms || []).map((d: Any) => ({ ...d, team: tm.get(d.team_id) || null, stats_30d: per.get(d.id) || { sent: 0, delivered: 0, bounced: 0, complained: 0 } })),
  };
}));
// Admin → Domains → Top senders: for each of the last N days, the domains (and their workspaces) that sent the most.
route("GET", "/dashboard/admin/top-senders", dash(async (_r, c, _p, url) => {
  const { data: adm } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).neq("role", "support").maybeSingle() : { data: null };
  if (!adm) throw forbidden("Only platform admins can see this");
  const days = Math.min(30, Math.max(1, Math.trunc(+(url.searchParams.get("days") || 7))));
  const { data: doms } = await db.from("domains").select("id,name,team_id").limit(1000);
  const teamIds = [...new Set((doms || []).map((d: Any) => d.team_id))];
  const { data: teams } = teamIds.length ? await db.from("teams").select("id,name,plan_transactional").in("id", teamIds) : { data: [] };
  const tm = new Map((teams || []).map((t: Any) => [t.id, t]));
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const jobs: { day: number; d: Any }[] = [];
  for (let i = 0; i < days; i++) for (const d of doms || []) jobs.push({ day: i, d });
  const counts = new Map<string, number>();
  for (let i = 0; i < jobs.length; i += 25) {
    await Promise.all(jobs.slice(i, i + 25).map(async ({ day, d }) => {
      const from = new Date(today.getTime() - day * 86400e3), to = new Date(from.getTime() + 86400e3);
      const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("domain_id", d.id).eq("direction", "outbound").gte("created_at", from.toISOString()).lt("created_at", to.toISOString());
      if (count) counts.set(`${day}:${d.id}`, count);
    }));
  }
  const out = Array.from({ length: days }, (_, day) => {
    const date = new Date(today.getTime() - day * 86400e3).toISOString().slice(0, 10);
    const rows = (doms || []).map((d: Any) => ({ domain: d.name, domain_id: d.id, team: tm.get(d.team_id) || null, sent: counts.get(`${day}:${d.id}`) || 0 })).filter((r: Any) => r.sent).sort((a: Any, b: Any) => b.sent - a.sent);
    return { date, total: rows.reduce((n: number, r: Any) => n + r.sent, 0), top: rows.slice(0, 10) };
  });
  // Totals per workspace over the whole period.
  const byTeam = new Map<string, Any>();
  for (const day of out) for (const r of day.top) { const k = r.team?.name || "—"; const t = byTeam.get(k) || { team: r.team, sent: 0, domains: new Set() }; t.sent += r.sent; t.domains.add(r.domain); byTeam.set(k, t); }
  return { object: "list", days: out, teams: [...byTeam.values()].sort((a, b) => b.sent - a.sent).slice(0, 10).map((t) => ({ team: t.team, sent: t.sent, domains: [...t.domains] })) };
}));
route("GET", "/dashboard/regions", dash(async (_r, c, _p, url) => {
  // Platform admins only: which sending regions have SES production access (a region is offered to customers once it does).
  const { data: adm } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).neq("role", "support").maybeSingle() : { data: null };
  if (!adm) throw forbidden("Only platform admins can see this");
  const fresh = url.searchParams.get("fresh") === "1";
  const st = await Promise.all(REGION_CANDIDATES.map((r) => regionStatus(r, fresh).catch((e) => ({ region: r, production: false, sending: false, checked_at: new Date().toISOString(), error: String(e?.message || e) }))));
  const offered = await sendingRegions();
  return { object: "list", data: st.map((x) => ({ ...x, label: regionLabel(x.region), offered: offered.includes(x.region) })) };
}));
route("GET", "/dashboard/ses-reputation", dash(async (_r, c) => {
  // Platform admins only: Amazon's own bounce and complaint rates per sending region (what decides its warnings).
  const { data: adm } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).neq("role", "support").maybeSingle() : { data: null };
  if (!adm) throw forbidden("Only platform admins can see this");
  if (!hasAws()) return { object: "list", data: [] };
  const { data: used } = await db.from("domains").select("region");
  const regions = [...new Set([...(await sendingRegions()), ...(used || []).map((d: Any) => d.region).filter(Boolean)])];
  return { object: "list", data: await Promise.all(regions.map((r) => sesReputation(r).catch((e) => ({ region: r, label: regionLabel(r), error: String(e?.message || e) })))) };
}));
route("POST", "/dashboard/test-email", dash(async (_r, c, _p, _u, b) => {
  const to = asArray(b?.to);
  if (!to.length || to.length > 5) throw bad("Add between one and five addresses");
  validateRecipients(to, "to");
  let from: string, subject: string, html: string, text: string;
  const sample = { first_name: "Ada", last_name: "Lovelace", email: to[0], ...(b?.variables || {}) };
  if (b?.broadcast_id) {
    const { data: bc } = await db.from("broadcasts").select("*").eq("team_id", c.teamId).eq("id", b.broadcast_id).single();
    if (!bc?.from) throw bad("Choose a sender first");
    const comp = await compileBroadcast(bc);
    from = bc.from; subject = "[Test] " + renderVars(bc.subject || bc.name, sample, [], false); html = renderVars(comp.html, { ...sample, unsubscribe_url: APP_URL, preferences_url: APP_URL }); text = renderVars(comp.text, sample, [], false);
  } else if (b?.template_id) {
    const { data: t } = await db.from("templates").select("*").eq("team_id", c.teamId).eq("id", b.template_id).single();
    if (!t?.from) throw bad("Set a From address on the template first");
    const defs = t.variables || [];
    from = t.from; subject = "[Test] " + renderVars(t.subject || t.name, sample, defs, false); html = renderVars(renderBlocks(t.content, { subject }), sample, defs); text = renderVars(blocksToText(t.content), sample, defs, false);
  } else throw bad("Nothing to test");
  return (await sendEmails(c, [{ from, to, subject, html, text, tags: [{ name: "test", value: "true" }] }], null))[0];
}));
// ---------------------------------------------------------------- Insights (Figma Metrics 742:445): weekly digest and Bounce
// watch settings (kept in system_settings, one row per team), and Ask AI about the numbers.
const DIGEST_DEFAULT = { enabled: true, day: 1, hour: 8, to: [] as string[], ai: false };
const WATCH_DEFAULT = { enabled: false, threshold: 0.03, to: [] as string[] };
async function insightsSettings(teamId: string) {
  const { data } = await db.from("system_settings").select("key,value").in("key", [`digest_cfg:${teamId}`, `bounce_watch:${teamId}`]);
  const get = (k: string) => { try { return JSON.parse(String((data || []).find((r: Any) => r.key === k)?.value || "{}")); } catch { return {}; } };
  return { digest: { ...DIGEST_DEFAULT, ...get(`digest_cfg:${teamId}`) }, bounce_watch: { ...WATCH_DEFAULT, ...get(`bounce_watch:${teamId}`) } };
}
// Settings → Security (Figma 746:2892): require two-factor, session length, allowed email domains for invites.
const SEC_DEFAULT = { require_2fa: false, session_days: 14, invite_domains: [] as string[], default_from: "" };
async function teamSecurity(teamId: string) {
  const { data } = await db.from("system_settings").select("value").eq("key", `team_security:${teamId}`).maybeSingle();
  try { return { ...SEC_DEFAULT, ...JSON.parse(String(data?.value || "{}")) }; } catch { return { ...SEC_DEFAULT }; }
}
route("GET", "/dashboard/security", dash(async (_r, c) => teamSecurity(c.teamId)));
// AI activity → Undo: put back what an agent changed in a template or broadcast. The original entry stays as it
// was (the audit log is append-only); an "agent.undone" entry records who undid it, and the AI view shows it as Undone.
route("POST", "/dashboard/ai-activity/:id/undo", dash(async (_r, c, p, _u, b) => {
  // "latest" undoes the newest agent change to one template or broadcast (the editor's Undo, Figma Templates 3.3).
  const q = db.from("audit_logs").select("id,action,target_label,metadata,actor_type,actor_label").eq("team_id", c.teamId);
  const { data: row } = p.id === "latest"
    ? await q.in("actor_type", ["app", "api_key"]).eq("metadata->undo->>id", String(b?.id || "")).order("id", { ascending: false }).limit(1).maybeSingle()
    : /^\d+$/.test(p.id) ? await q.eq("id", p.id).maybeSingle() : { data: null };
  const u = row?.metadata?.undo;
  if (!row || !u?.table || !u?.id) throw bad("This change can’t be undone from here");
  if (!["templates", "broadcasts"].includes(u.table)) throw bad("This change can’t be undone from here");
  const { data: done } = await db.from("audit_logs").select("id").eq("team_id", c.teamId).eq("action", "agent.undone").contains("metadata", { of: row.id }).limit(1);
  if (done?.length) throw bad("This change was already undone");
  const { data: cur } = await db.from(u.table).select("id,name,status,updated_at").eq("team_id", c.teamId).eq("id", u.id).maybeSingle();
  if (!cur) throw notFound(u.table === "templates" ? "Template" : "Broadcast");
  if (u.table === "broadcasts" && cur.status !== "draft") throw bad(`The broadcast is ${cur.status} now, so it can’t be changed`);
  // Someone changed it again since: undoing would throw that work away too, so ask first.
  if (!b?.force && u.after_at && cur.updated_at && Math.abs(new Date(cur.updated_at).getTime() - new Date(u.after_at).getTime()) > 2000) throw new HttpError(409, "changed_since", `${cur.name} changed after this. Undoing puts back the version from before the agent’s edit and drops the later changes.`);
  const now = new Date().toISOString();
  const { error } = await db.from(u.table).update({ ...u.before, agent_edit: null, updated_at: now }).eq("id", u.id);
  if (error) throw bad(error.message);
  await db.from("audit_logs").insert({ team_id: c.teamId, actor_type: "user", actor_id: c.userId, actor_label: c.email || null, action: "agent.undone", target_type: u.table.slice(0, -1), target_id: u.id, target_label: cur.name, metadata: { of: row.id, agent: row.actor_label, change: row.action }, ip: c.ip || null, user_agent: "Dashboard" });
  return { undone: true, id: u.id, kind: u.table.slice(0, -1), name: cur.name };
}));
// Templates → Checks → "Move styles inline" (Figma 6.3): the dashboard can't fetch other sites itself (its CSP),
// so it reads a template's linked stylesheet through here. Public https addresses only, CSS only, 300 KB at most.
route("POST", "/dashboard/fetch-css", dash(async (_r, _c, _p, _u, b) => {
  let u: URL;
  try { u = new URL(String(b?.url || "")); } catch { throw bad("That isn't a valid stylesheet address"); }
  let res: Response;
  try { res = await safeFetch(u, { signal: AbortSignal.timeout(10_000), headers: { accept: "text/css,*/*;q=0.1", "user-agent": "Delivrie/1.0 (+https://delivrie.io)" } }, { what: "The stylesheet address" }); }
  catch (e) { if (e instanceof UnsafeUrl) throw bad(e.message); throw bad(`couldn’t reach ${u.host} (${(e as Error).message})`); }
  if (!res.ok) throw bad(`${u.host} answered ${res.status}`);
  if (!/text\/css|text\/plain/i.test(res.headers.get("content-type") || "")) throw bad("that address isn’t a stylesheet");
  const css = new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()).slice(0, 300 * 1024));
  return { css };
}));
route("PUT", "/dashboard/security", dash(async (_r, c, _p, _u, b) => {
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).single();
  if (me?.role !== "admin") throw forbidden("Only admins can change security settings");
  const cur = await teamSecurity(c.teamId);
  const doms = b?.invite_domains === undefined ? cur.invite_domains : (Array.isArray(b.invite_domains) ? b.invite_domains : String(b.invite_domains || "").split(/[,\s]+/)).map((x: unknown) => String(x).trim().toLowerCase().replace(/^@/, "")).filter(Boolean).slice(0, 20);
  for (const d of doms) if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw bad(`${d} isn't a domain`);
  const days = b?.session_days === undefined ? cur.session_days : Math.trunc(+b.session_days);
  if (![1, 7, 14, 30, 90, 0].includes(days)) throw bad("session_days must be 1, 7, 14, 30, 90 or 0 (never)");
  const from = b?.default_from === undefined ? cur.default_from : String(b.default_from || "").trim().slice(0, 200);
  if (from && !EMAIL_RE.test(emailOnly(from))) throw bad("Default from must look like Name <you@yourdomain.com>");
  const next = { require_2fa: b?.require_2fa === undefined ? cur.require_2fa : !!b.require_2fa, session_days: days, invite_domains: doms, default_from: from };
  await db.from("system_settings").upsert({ key: `team_security:${c.teamId}`, value: JSON.stringify(next) });
  return next;
}));
route("GET", "/insights/settings", dash(async (_r, c) => insightsSettings(c.teamId)));
route("PUT", "/insights/settings", dash(async (_r, c, _p, _u, b) => {
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).single();
  if (me?.role !== "admin") throw forbidden("Only admins can change these settings");
  const emails = (v: unknown) => (Array.isArray(v) ? v : String(v || "").split(/[,\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 20);
  for (const e of [...emails(b?.digest?.to), ...emails(b?.bounce_watch?.to)]) if (!EMAIL_RE.test(e)) throw bad(`${e} isn't a valid email address`);
  const cur = await insightsSettings(c.teamId);
  if (b?.digest) {
    const d = { enabled: b.digest.enabled !== false, day: Math.min(6, Math.max(0, Math.trunc(+b.digest.day ?? cur.digest.day))), hour: Math.min(23, Math.max(0, Math.trunc(+b.digest.hour ?? cur.digest.hour))), to: emails(b.digest.to), ai: !!b.digest.ai };
    await db.from("system_settings").upsert({ key: `digest_cfg:${c.teamId}`, value: JSON.stringify(d) });
  }
  if (b?.bounce_watch) {
    const t = Number(b.bounce_watch.threshold);
    const w = { enabled: !!b.bounce_watch.enabled, threshold: t > 0 && t < 1 ? t : cur.bounce_watch.threshold, to: emails(b.bounce_watch.to) };
    await db.from("system_settings").upsert({ key: `bounce_watch:${c.teamId}`, value: JSON.stringify(w) });
  }
  return insightsSettings(c.teamId);
}));
route("POST", "/insights/ask", dash(async (_r, c, _p, _u, b) => {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw bad("Ask AI isn't set up on this Delivrie install yet");
  const question = String(b?.question || "").trim().slice(0, 1000);
  if (!question) throw bad("Ask a question in `question`");
  const days = Math.min(90, Math.max(1, Math.trunc(+b?.days || 30)));
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const [{ data: daily }, { data: sample }] = await Promise.all([
    db.rpc("email_metrics", { p_team: c.teamId, p_since: since, p_domain: b?.domain || null }),
    db.from("emails").select("subject,status,to,created_at").eq("team_id", c.teamId).eq("direction", "outbound").gte("created_at", since).order("created_at", { ascending: false }).limit(3000),
  ]);
  const prov = new Map<string, Record<string, number>>(), subj = new Map<string, Record<string, number>>();
  const bump = (m: Map<string, Record<string, number>>, k: string, st: string) => { const r = m.get(k) || {}; r.total = (r.total || 0) + 1; r[st] = (r[st] || 0) + 1; m.set(k, r); };
  for (const e of sample || []) { bump(prov, String(e.to?.[0] || "").split("@")[1] || "unknown", e.status); bump(subj, e.subject || "(no subject)", e.status); }
  const top = (m: Map<string, Record<string, number>>) => [...m.entries()].sort((a, z) => z[1].total - a[1].total).slice(0, 12).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(45000),
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("INBOX_AGENT_MODEL") || "claude-sonnet-5-5", max_tokens: 600,
      system: "You explain a team's email sending numbers. Answer in 2 to 5 short sentences, cite the numbers you use, and say plainly when the data can't answer the question. Never guess at causes the data doesn't show.",
      messages: [{ role: "user", content: `Daily totals for the last ${days} days (day, sent, delivered, opened, clicked, bounced, complained):\n${(daily || []).map((d: Any) => [String(d.day).slice(0, 10), d.sent, d.delivered, d.opened, d.clicked, d.bounced, d.complained].join(",")).join("\n")}\n\nBy recipient domain (latest ${(sample || []).length} emails):\n${top(prov)}\n\nBy subject:\n${top(subj)}\n\nQuestion: ${question}` }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw bad(j?.error?.message || `The AI service returned ${res.status}`);
  return { object: "insights_answer", answer: (j.content || []).filter((x: Any) => x.type === "text").map((x: Any) => x.text).join("\n").trim() };
}));

/** Bounce watch: once a day at most, tell the team when the last 24 hours' bounce rate passes their threshold. */
async function bounceWatch() {
  const { data: rows } = await db.from("system_settings").select("key,value").like("key", "bounce_watch:%").limit(500);
  const since = new Date(Date.now() - 86400e3).toISOString(), today = new Date().toISOString().slice(0, 10);
  for (const r of rows || []) {
    let w: Any; try { w = JSON.parse(String(r.value)); } catch { continue; }
    if (!w?.enabled) continue;
    const teamId = r.key.slice("bounce_watch:".length);
    const k = `bounce_watch_sent:${teamId}`;
    const { data: last } = await db.from("system_settings").select("value").eq("key", k).maybeSingle();
    if (String(last?.value || "") === today) continue;
    const { data: days } = await db.rpc("email_metrics", { p_team: teamId, p_since: since });
    const tot = (x: string) => (days || []).reduce((n: number, d: Any) => n + Number(d[x] || 0), 0);
    const sent = tot("sent"), bounced = tot("bounced");
    if (sent < 50 || bounced / sent < Number(w.threshold || 0.03)) continue;
    await db.from("system_settings").upsert({ key: k, value: today });
    const { data: t } = await db.from("teams").select("name").eq("id", teamId).maybeSingle();
    const to = (w.to || []).length ? w.to : await teamAdminEmails(teamId);
    if (to.length) await sendBrand(to, Mail.bounceWarning({ team: t?.name || "Your team", rate: bounced / sent, complaintRate: sent ? tot("complained") / sent : 0, sent, bounced, source: "Bounce watch", pauseAt: 0.08 }), "deliverability").catch((e) => console.error("bounce watch", e));
  }
}

route("POST", "/dashboard/invite", dash(async (_r, c, _p, _u, b) => {
  const email = String(b?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address");
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).single();
  if (me?.role !== "admin") throw forbidden("Only admins can invite people");
  const sec = await teamSecurity(c.teamId);
  if (sec.invite_domains.length && !sec.invite_domains.includes(email.split("@")[1])) throw bad(`This workspace only invites people from ${sec.invite_domains.map((d: string) => "@" + d).join(", ")}`);
  const { data: inv, error: invErr } = await db.from("team_invites").insert({ team_id: c.teamId, email, role: b?.role === "admin" ? "admin" : "member", invited_by: c.userId }).select().single();
  if (invErr || !inv) throw bad(invErr?.code === "23505" ? `${email} already has an invite to this team.` : `Couldn't create the invite: ${invErr?.message || "unknown error"}`);
  const { data: team } = await db.from("teams").select("name").eq("id", c.teamId).single();
  const link = `${APP_URL}/invite/${inv.token}`;
  let emailed = false;
  if (SYSTEM_FROM && hasAws()) {
    try {
      const { data: prof } = await db.from("profiles").select("full_name").eq("id", c.userId).maybeSingle();
      emailed = await sendBrand([email], Mail.teamInvite({ inviter: prof?.full_name || c.email || "A teammate", inviterEmail: c.email, team: team?.name || "a team", role: inv.role, link }), "invite");
    } catch (e) { console.error(e); }
  }
  return { id: inv.id, link, emailed };
}));
route("DELETE", "/dashboard/team", dash(async (_r, c, _p, _u, b) => {
  const { data: me } = await db.from("team_members").select("role").eq("team_id", c.teamId).eq("user_id", c.userId).single();
  if (me?.role !== "admin") throw forbidden("Only admins can delete the team");
  const { data: team } = await db.from("teams").select("name").eq("id", c.teamId).single();
  if (b?.confirm !== team?.name) throw bad("Type the team name to confirm");
  const { data: doms } = await db.from("domains").select("*").eq("team_id", c.teamId);
  for (const d of doms || []) await deleteDomain(d).catch(() => {});
  await db.from("teams").delete().eq("id", c.teamId);
  return { deleted: true };
}));
route("POST", "/dashboard/oauth/authorize", dash(async (_r, c, _p, _u, b) => oauthAuthorize(c.teamId, c.userId!, b || {})));
// Two-factor resets started by Delivrie staff after checking who someone is (mfa.ts). Owners and admins only.
const staffOnly = async (c: Ctx) => {
  const { data } = c.userId ? await db.from("platform_admins").select("role").eq("user_id", c.userId).in("role", ["owner", "admin"]).maybeSingle() : { data: null };
  if (!data) throw forbidden("Only Delivrie owners and admins can do this");
};
// Staff mail (mail.delivrie.io): Delivrie employees' own mailboxes (staff_mail.ts).
registerStaffMail(route, { sendEmails, dash, staffOnly, checkMailboxLimit });
// Company mailboxes (beta, off until launch): mailboxes.ts.
registerMailboxes(route);
route("GET", "/admin/mfa-resets", dash(async (_r, c, _p, url) => { await staffOnly(c); return { data: await mfaPendingResets((url.searchParams.get("users") || "").split(",").filter(Boolean).slice(0, 200)) }; }));
route("POST", "/admin/mfa-reset/:user", dash(async (_r, c, p, _u, b) => { await staffOnly(c); return await mfaStaffReset(c.userId!, p.user, String(b?.action || "start")); }));
// Moving sending to the new AWS account (account_move.ts): readiness, then set up every domain there. Owners and admins only.
route("POST", "/admin/teams/:id/approve-volume", dash(async (_r, c, p) => {
  await staffOnly(c);
  await db.from("teams").update({ volume_approved_at: new Date().toISOString() }).eq("id", p.id);
  return { ok: true };
}));

// Abuse rules (abuse_rules.ts): list with hit counts and trends, add, switch off, delete, re-learn from banned accounts.
const RULE_KINDS = ["link_host", "url", "sender_domain", "subject", "phrase", "from_name"];
route("GET", "/admin/abuse-rules", dash(async (_r, c) => {
  await staffOnly(c);
  const { data: rules } = await db.from("abuse_rules").select("*").order("created_at", { ascending: false }).limit(2000);
  return { data: rules || [], trends: await abuseTrends() };
}));
route("POST", "/admin/abuse-rules", dash(async (_r, c, _p, _u, b) => {
  await staffOnly(c);
  const kind = String(b?.kind || ""), value = String(b?.value || "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  if (!RULE_KINDS.includes(kind)) throw bad("kind must be one of " + RULE_KINDS.join(", "));
  if (value.length < 3) throw bad("Pattern is too short.");
  const { data, error } = await db.from("abuse_rules").upsert({ kind, value, source: "manual", note: String(b?.note || "").slice(0, 300) || null, created_by: c.userId, active: true }, { onConflict: "kind,value" }).select().single();
  if (error) throw bad(error.message);
  forgetRules();
  return data;
}));
route("PATCH", "/admin/abuse-rules/:id", dash(async (_r, c, p, _u, b) => {
  await staffOnly(c);
  await db.from("abuse_rules").update({ active: !!b?.active }).eq("id", p.id);
  forgetRules();
  return { ok: true };
}));
route("DELETE", "/admin/abuse-rules/:id", dash(async (_r, c, p) => {
  await staffOnly(c);
  await db.from("abuse_rules").delete().eq("id", p.id);
  forgetRules();
  return { ok: true };
}));
route("POST", "/admin/abuse-rules/learn", dash(async (_r, c) => {
  await staffOnly(c);
  // Every workspace whose members are all banned, or that was stopped for scams, teaches the rules again.
  const { data: teams } = await db.rpc("banned_teams");
  let added = 0;
  for (const t of (teams || []) as Any[]) added += await learnFromBan(t.id, t.name, 90).catch(() => 0);
  return { teams: (teams || []).length, added };
}));
// What's new in abuse over the last 7 days: the links and domains young accounts use, and why accounts were stopped.
async function abuseTrends() {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data: young } = await db.from("teams").select("id,name").gte("created_at", new Date(Date.now() - 14 * 864e5).toISOString());
  const ids = (young || []).map((t: Any) => t.id);
  const hosts = new Map<string, { n: number; teams: Set<string> }>();
  if (ids.length) {
    const { data: mails } = await db.from("emails").select("team_id,html,text").in("team_id", ids).eq("direction", "outbound").gte("created_at", since).limit(1000);
    for (const m of (mails || []) as Any[]) {
      for (const u of `${m.html || ""} ${m.text || ""}`.matchAll(/https?:\/\/([^\/\s"'<>)?#]+)/gi)) {
        const h = u[1].toLowerCase().replace(/^www\./, "");
        const e = hosts.get(h) || { n: 0, teams: new Set<string>() }; e.n++; e.teams.add(m.team_id); hosts.set(h, e);
      }
    }
  }
  const names = Object.fromEntries((young || []).map((t: Any) => [t.id, t.name]));
  const { data: doms } = await db.from("domains").select("name,created_at,team_id").gte("created_at", since);
  const tlds: Record<string, number> = {};
  for (const d of (doms || []) as Any[]) { const t = d.name.split(".").pop(); tlds[t] = (tlds[t] || 0) + 1; }
  const { data: stops } = await db.from("audit_logs").select("target_label,metadata,created_at").eq("action", "account.banned").gte("created_at", since).order("created_at", { ascending: false }).limit(50);
  return {
    link_hosts: [...hosts].sort((a, b2) => b2[1].n - a[1].n).slice(0, 25).map(([h, v]) => ({ host: h, emails: v.n, teams: [...v.teams].map((t) => names[t] || t) })),
    new_domains: (doms || []).map((d: Any) => d.name),
    tlds: Object.entries(tlds).sort((a, b2) => b2[1] - a[1]),
    stops: (stops || []).map((x: Any) => ({ team: x.target_label, at: x.created_at, reason: x.metadata?.reason || "" })),
  };
}

// Once a day (from 07:00 UTC): what was stopped, which rules were learned or hit, and the links young accounts used.
async function abuseDigest() {
  if (new Date().getUTCHours() < 7) return;
  const today = new Date().toISOString().slice(0, 10);
  const { data: last } = await db.from("system_settings").select("value").eq("key", "abuse_digest_day").maybeSingle();
  if (last?.value === today) return;
  await db.from("system_settings").upsert({ key: "abuse_digest_day", value: today });
  const since = new Date(Date.now() - 864e5).toISOString();
  const { data: learned } = await db.from("abuse_rules").select("kind,value,note").gte("created_at", since).limit(50);
  const { data: hit } = await db.from("abuse_rules").select("kind,value,hits").gte("last_hit_at", since).order("hits", { ascending: false }).limit(20);
  const { count: held } = await db.from("emails").select("id", { count: "exact", head: true }).eq("held_reason", "spam").gte("created_at", since);
  const tr = await abuseTrends();
  const stops = tr.stops.filter((x: Any) => x.at >= since);
  const lines = [
    `Accounts stopped in the last 24 hours: ${stops.length}${stops.length ? "\n" + stops.map((x: Any) => `- ${x.team}: ${x.reason}`).join("\n") : ""}`,
    `Emails held as spam: ${held || 0}`,
    `New scam patterns learned: ${learned?.length || 0}${learned?.length ? "\n" + learned.map((r: Any) => `- ${r.kind}: ${r.value} (${r.note || "manual"})`).join("\n") : ""}`,
    `Patterns that caught something: ${hit?.length || 0}${hit?.length ? "\n" + hit.map((r: Any) => `- ${r.kind}: ${r.value} (${r.hits} total)`).join("\n") : ""}`,
    `Links used most by accounts under 14 days old:\n${tr.link_hosts.slice(0, 10).map((h: Any) => `- ${h.host}: ${h.emails} emails from ${h.teams.join(", ")}`).join("\n") || "- none"}`,
    `New sending domains: ${tr.new_domains.join(", ") || "none"}`,
  ];
  if (!stops.length && !(held || 0) && !learned?.length && !hit?.length && !tr.new_domains.length) return;
  await alertAdmins("Abuse digest", lines.join("\n\n") + "\n\nAdd or remove patterns in Admin → Abuse rules.").catch(() => {});
}

// Review requests (delivrie.io/review): list and decide. Approving unbans everyone on the request's workspaces (their
// network addresses, browsers and email are released with it) and turns sending back on.
route("GET", "/admin/review-requests", dash(async (_r, c) => {
  await staffOnly(c);
  const { data } = await db.from("review_requests").select("*").order("created_at", { ascending: false }).limit(100);
  const ids = [...new Set(((data || []) as Any[]).flatMap((r) => r.team_ids || []))];
  const { data: teams } = ids.length ? await db.from("teams").select("id,name,plan_transactional,sending_paused_at,sending_paused_reason,created_at").in("id", ids) : { data: [] };
  return { data: data || [], teams: teams || [] };
}));
route("POST", "/admin/review-requests/:id", dash(async (_r, c, p, _u, b) => {
  await staffOnly(c);
  const approve = b?.action === "approve";
  if (!approve && b?.action !== "decline") throw bad("action must be approve or decline");
  const note = String(b?.note || "").trim().slice(0, 2000);
  const { data: r } = await db.from("review_requests").update({ status: approve ? "approved" : "declined", note: note || null, decided_at: new Date().toISOString(), decided_by: c.userId }).eq("id", p.id).eq("status", "pending").select("*").maybeSingle();
  if (!r) throw new HttpError(409, "already_decided", "This request was already decided.");
  if (approve) {
    const teamIds: string[] = r.team_ids || [];
    const { data: mm } = teamIds.length ? await db.from("team_members").select("user_id").in("team_id", teamIds) : { data: [] };
    const users = new Set<string>([...(mm || []).map((m: Any) => m.user_id), ...(r.user_id ? [r.user_id] : [])]);
    for (const id of users) await db.auth.admin.updateUserById(id, { ban_duration: "none" } as Any).catch(() => {});
    if (teamIds.length) await db.from("teams").update({ sending_paused_at: null, sending_paused_reason: null }).in("id", teamIds);
    if (teamIds.length) await db.rpc("restore_after_unban", { p_teams: teamIds }).then(() => {}, (e: Any) => console.error("restore after unban", e));
    // Their held emails go back in the queue marked as reviewed, so screening doesn't stop them again.
    if (teamIds.length) { const { data: held } = await db.from("emails").select("id").in("team_id", teamIds).eq("status", "held").eq("held_reason", "spam").limit(5000); if (held?.length) await releaseSpam(held.map((e: Any) => e.id), "release"); }
  }
  await sendBrand([r.email], Mail.notice(approve ? "Your account is back" : "About your account review", approve
    ? `We've reviewed your account and turned it back on. You can sign in and send again.${note ? `\n\n${note}` : ""}\n\nThanks for your patience. Delivrie checks every account's sending to keep everyone's mail out of spam folders.`
    : `We've reviewed your account and are keeping it closed.${note ? `\n\n${note}` : ""}\n\nIf you think we got this wrong, reply to this email with more detail.`), "account").catch(() => {});
  return { ok: true };
}));

// New-account limit: ask for more (dashboard) and decide (Admin → Spam review).
route("POST", "/dashboard/limit-request", dash(async (_r, c, _p, _u, b) => {
  const reason = String(b?.reason || "").trim().slice(0, 2000);
  if (reason.length < 20) throw bad("Tell us a little more about what you're sending.");
  const { data: open } = await db.from("limit_requests").select("id").eq("team_id", c.teamId).eq("status", "pending").maybeSingle();
  if (open) return { ok: true, id: open.id, pending: true };
  const { data: r } = await db.from("limit_requests").insert({ team_id: c.teamId, user_id: c.userId, reason }).select("id").single();
  const { data: t } = await db.from("teams").select("name,created_at").eq("id", c.teamId).maybeSingle();
  await alertAdmins(`Limit request: ${t?.name || c.teamId}`, `${c.email} asked to lift the new-account limit for ${t?.name} (created ${t?.created_at ? new Date(t.created_at).toUTCString() : "?"}).\n\n"${reason}"\n\nApprove or decline in Admin → Spam review.`).catch(() => {});
  return { ok: true, id: r?.id };
}));
route("GET", "/admin/limit-requests", dash(async (_r, c) => {
  await staffOnly(c);
  const { data } = await db.from("limit_requests").select("id,team_id,user_id,reason,status,created_at,decided_at").order("created_at", { ascending: false }).limit(100);
  const ids = [...new Set((data || []).map((r: Any) => r.team_id))];
  const { data: teams } = ids.length ? await db.from("teams").select("id,name,created_at,plan_transactional,volume_approved_at,sending_paused_at").in("id", ids) : { data: [] };
  const sent: Record<string, number> = {};
  for (const id of ids) { const { count } = await db.from("emails").select("id", { count: "exact", head: true }).eq("team_id", id).eq("direction", "outbound"); sent[id] = count || 0; }
  return { data: data || [], teams: (teams || []).map((t: Any) => ({ ...t, emails: sent[t.id] || 0 })) };
}));
route("POST", "/admin/limit-requests/:id", dash(async (_r, c, p, _u, b) => {
  await staffOnly(c);
  const approve = b?.action === "approve";
  if (!approve && b?.action !== "decline") throw bad("action must be approve or decline");
  const { data: r } = await db.from("limit_requests").update({ status: approve ? "approved" : "declined", decided_at: new Date().toISOString(), decided_by: c.userId }).eq("id", p.id).eq("status", "pending").select("team_id").maybeSingle();
  if (!r) throw new HttpError(409, "already_decided", "This request was already decided.");
  if (approve) await db.from("teams").update({ volume_approved_at: new Date().toISOString() }).eq("id", r.team_id);
  const { data: t } = await db.from("teams").select("id,name").eq("id", r.team_id).maybeSingle();
  const to = await teamAdminEmails(r.team_id);
  const note = String(b?.note || "").trim();
  if (to.length && t) await sendBrand(to, Mail.notice(approve ? `Your daily limit is lifted` : `About your limit request`, approve
    ? `We've reviewed ${t.name} and lifted the new-account daily limit, so you can send at your plan's normal volume now.${note ? `\n\n${note}` : ""}\n\nWe keep watching every account's sending, so keep your lists clean and only email people who asked to hear from you.`
    : `We've reviewed ${t.name}'s request and are keeping the new-account limit for now. It lifts on its own as the account gets older.${note ? `\n\n${note}` : ""}\n\nReply to this email if you'd like to tell us more.`), "deliverability").catch(() => {});
  return { ok: true };
}));

// ---------------------------------------------------------------- Admin God mode
// Who an announcement or banner is for: everyone, paying or free workspaces, one plan, or chosen workspaces (by id,
// name or a member's email). Workspaces whose members are all banned never count.
type Audience = { type: "all" | "paying" | "free" | "plan" | "teams"; plan?: string; teams?: string[] };
async function audienceTeamIds(a: Audience): Promise<string[]> {
  let q = db.from("teams").select("id,name,plan_transactional");
  if (a.type === "paying") q = q.neq("plan_transactional", "free");
  else if (a.type === "free") q = q.eq("plan_transactional", "free");
  else if (a.type === "plan") q = q.eq("plan_transactional", String(a.plan || ""));
  const { data } = await q.limit(10000);
  let ids = (data || []).map((t: Any) => t.id);
  if (a.type === "teams") {
    const wanted = (a.teams || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
    const byName = (data || []).filter((t: Any) => wanted.includes(String(t.id)) || wanted.includes(String(t.name).toLowerCase())).map((t: Any) => t.id);
    const emails = wanted.filter((w) => w.includes("@"));
    let byEmail: string[] = [];
    if (emails.length) {
      const { data: us } = await db.rpc("admin_users_by_email", { p_emails: emails });
      const uids = (us || []).map((u: Any) => u.id);
      if (uids.length) { const { data: mm } = await db.from("team_members").select("team_id").in("user_id", uids); byEmail = (mm || []).map((m: Any) => m.team_id); }
    }
    ids = [...new Set([...byName, ...byEmail])];
  }
  const { data: banned } = await db.rpc("banned_teams");
  const out = new Set((banned || []).map((t: Any) => t.id));
  return ids.filter((id: string) => !out.has(id));
}
async function audienceUsers(a: Audience): Promise<{ id: string; email: string }[]> {
  const teams = await audienceTeamIds(a);
  if (!teams.length) return [];
  const { data: mm } = await db.from("team_members").select("user_id").in("team_id", teams);
  const ids = [...new Set((mm || []).map((m: Any) => m.user_id))];
  const { data: us } = ids.length ? await db.rpc("admin_user_emails", { p_ids: ids }) : { data: [] };
  return ((us || []) as Any[]).filter((u) => u.email && !u.banned).map((u) => ({ id: u.id, email: u.email }));
}
const cleanAudience = (a: Any): Audience => ({ type: ["all", "paying", "free", "plan", "teams"].includes(a?.type) ? a.type : "all", plan: a?.plan ? String(a.plan) : undefined, teams: Array.isArray(a?.teams) ? a.teams.map(String).slice(0, 500) : undefined });

// Message customers: in the dashboard (a card they close) and/or by email.
route("POST", "/admin/messages", dash(async (_r, c, _p, _u, b) => {
  await staffOnly(c);
  const title = String(b?.title || "").trim().slice(0, 200), body = String(b?.body || "").trim().slice(0, 8000);
  const audience = cleanAudience(b?.audience);
  const channels = (Array.isArray(b?.channels) ? b.channels : ["inapp", "email"]).filter((x: string) => ["inapp", "email"].includes(x));
  const users = await audienceUsers(audience);
  if (b?.preview) return { recipients: users.length, sample: users.slice(0, 8).map((u) => u.email) };
  if (!title || !body) throw bad("Add a title and a message.");
  if (!channels.length) throw bad("Choose the dashboard, email, or both.");
  if (!users.length) throw bad("Nobody matches that audience.");
  const link = b?.link ? String(b.link).slice(0, 500) : null, link_text = b?.link_text ? String(b.link_text).slice(0, 60) : null;
  const { data: camp } = await db.from("customer_campaigns").insert({ title, body, link, link_text, audience, channels, recipients: users.length, created_by: c.userId }).select("id").single();
  if (channels.includes("inapp")) {
    for (let i = 0; i < users.length; i += 500) await db.from("user_messages").insert(users.slice(i, i + 500).map((u) => ({ user_id: u.id, campaign_id: camp?.id, title, body, link, link_text })));
  }
  if (channels.includes("email")) {
    const text = link ? `${body}\n\n${link_text || "Open"}: ${link}` : body;
    waitUntil((async () => { for (const u of users) await sendBrand([u.email], Mail.notice(title, text), "announcements").catch((e) => console.error("announcement", u.email, e)); })());
  }
  return { id: camp?.id, recipients: users.length, channels };
}));
route("GET", "/admin/messages", dash(async (_r, c) => {
  await staffOnly(c);
  const { data } = await db.from("customer_campaigns").select("*").order("created_at", { ascending: false }).limit(100);
  const ids = (data || []).map((x: Any) => x.id);
  const reads: Record<string, number> = {};
  if (ids.length) { const { data: r } = await db.from("user_messages").select("campaign_id").in("campaign_id", ids).not("read_at", "is", null); for (const x of r || []) reads[x.campaign_id] = (reads[x.campaign_id] || 0) + 1; }
  return { data: (data || []).map((x: Any) => ({ ...x, read: reads[x.id] || 0 })) };
}));
route("GET", "/dashboard/messages", dash(async (_r, c) => {
  if (c.viewOnly || !c.userId) return { data: [] };
  const { data } = await db.from("user_messages").select("id,title,body,link,link_text,created_at").eq("user_id", c.userId).is("read_at", null).order("created_at").limit(5);
  return { data: data || [] };
}));
route("POST", "/dashboard/messages/:id/read", dash(async (_r, c, p) => {
  if (c.viewOnly || !c.userId) return { ok: true };
  await db.from("user_messages").update({ read_at: new Date().toISOString() }).eq("id", p.id).eq("user_id", c.userId);
  return { ok: true };
}));

// Banners: a strip across the top of the dashboard, for everyone or a chosen group, between optional times.
route("GET", "/admin/notices", dash(async (_r, c) => {
  await staffOnly(c);
  const { data } = await db.from("notices").select("*").order("created_at", { ascending: false }).limit(200);
  return { data: data || [] };
}));
route("POST", "/admin/notices", dash(async (_r, c, _p, _u, b) => {
  await staffOnly(c);
  const text = String(b?.text || "").trim().slice(0, 300);
  if (!text) throw bad("Write the banner text.");
  const row = { text, link: b?.link ? String(b.link).slice(0, 500) : null, link_text: b?.link_text ? String(b.link_text).slice(0, 60) : null, tone: ["info", "warning", "outage"].includes(b?.tone) ? b.tone : "info", audience: cleanAudience(b?.audience), starts_at: b?.starts_at || null, ends_at: b?.ends_at || null, active: true, created_by: c.userId };
  const { data, error } = await db.from("notices").insert(row).select().single();
  if (error) throw bad(error.message);
  return data;
}));
route("PATCH", "/admin/notices/:id", dash(async (_r, c, p, _u, b) => {
  await staffOnly(c);
  const upd: Any = {};
  if (typeof b?.active === "boolean") upd.active = b.active;
  if ("ends_at" in (b || {})) upd.ends_at = b.ends_at || null;
  await db.from("notices").update(upd).eq("id", p.id);
  return { ok: true };
}));
route("DELETE", "/admin/notices/:id", dash(async (_r, c, p) => { await staffOnly(c); await db.from("notices").delete().eq("id", p.id); return { ok: true }; }));
const noticeCache = { at: 0, rows: [] as Any[] };
route("GET", "/dashboard/notices", dash(async (_r, c) => {
  if (Date.now() - noticeCache.at > 30_000) {
    const now = new Date().toISOString();
    const { data } = await db.from("notices").select("id,text,link,link_text,tone,audience,starts_at,ends_at").eq("active", true).or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gt.${now}`).order("created_at", { ascending: false }).limit(20);
    noticeCache.at = Date.now(); noticeCache.rows = data || [];
  }
  const { data: t } = await db.from("teams").select("id,name,plan_transactional").eq("id", c.teamId).maybeSingle();
  const plan = t?.plan_transactional || "free";
  const out: Any[] = [];
  for (const n of noticeCache.rows) {
    const a = n.audience || { type: "all" };
    const ok = a.type === "all" || (a.type === "paying" && plan !== "free") || (a.type === "free" && plan === "free") || (a.type === "plan" && a.plan === plan) || (a.type === "teams" && (await audienceTeamIds(a)).includes(c.teamId));
    if (ok) out.push({ id: n.id, text: n.text, link: n.link, link_text: n.link_text, tone: n.tone });
  }
  return { data: out.slice(0, 3) };
}));

// One workspace, everything about it (Admin → Workspaces → open a row).
route("GET", "/admin/teams/:id/detail", dash(async (_r, c, p) => {
  await staffOnly(c);
  const { data: team } = await db.from("teams").select("*").eq("id", p.id).maybeSingle();
  if (!team) throw notFound("Workspace");
  const { data: mm } = await db.from("team_members").select("user_id,role,created_at").eq("team_id", p.id);
  const { data: users } = mm?.length ? await db.rpc("admin_user_emails", { p_ids: mm.map((m: Any) => m.user_id) }) : { data: [] };
  const uById = Object.fromEntries(((users || []) as Any[]).map((u) => [u.id, u]));
  const uids = (mm || []).map((m: Any) => m.user_id);
  const [doms, keys, mails, ips, devices, reqs, stops, counts] = await Promise.all([
    db.from("domains").select("id,name,status,region,created_at").eq("team_id", p.id),
    db.from("api_keys").select("id,name,prefix,permission,last_used_at,expires_at,created_at").eq("team_id", p.id),
    db.from("emails").select("id,from,to,subject,status,held_reason,created_at,screening").eq("team_id", p.id).eq("direction", "outbound").order("created_at", { ascending: false }).limit(40),
    uids.length ? db.from("account_ips").select("ip,user_id,first_seen,last_seen").in("user_id", uids).order("last_seen", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    uids.length ? db.from("account_devices").select("device,user_id,first_seen,last_seen").in("user_id", uids).limit(50) : Promise.resolve({ data: [] }),
    db.from("limit_requests").select("*").eq("team_id", p.id).order("created_at", { ascending: false }).limit(10),
    db.from("audit_logs").select("action,metadata,created_at").eq("team_id", p.id).eq("action", "account.banned").limit(10),
    db.rpc("admin_team_email_counts", { p_team: p.id }),
  ]);
  const blockedIps = new Set<string>();
  const ipList = ((ips.data || []) as Any[]).map((x) => x.ip);
  if (ipList.length) { const { data: bl } = await db.from("blocked_ips").select("ip").in("ip", ipList); for (const x of bl || []) blockedIps.add(x.ip); }
  return {
    team, members: (mm || []).map((m: Any) => ({ ...m, email: uById[m.user_id]?.email, banned: !!uById[m.user_id]?.banned, last_sign_in_at: uById[m.user_id]?.last_sign_in_at })),
    domains: doms.data || [], api_keys: keys.data || [], emails: mails.data || [],
    ips: ((ips.data || []) as Any[]).map((x) => ({ ...x, blocked: blockedIps.has(x.ip), email: uById[x.user_id]?.email })), devices: devices.data || [],
    limit_requests: reqs.data || [], stops: stops.data || [], counts: counts.data || {},
  };
}));
// Stop emailing an address everywhere: Delivrie's own suppression list and Amazon SES's, in every sending region.
route("POST", "/admin/suppress-address", dash(async (_r, c, _p, _u, b) => {
  await staffOnly(c);
  const email = emailOnly(String(b?.email || "")).toLowerCase();
  if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address");
  const team = String(b?.team_id || "");
  if (team) await db.from("suppressions").upsert({ team_id: team, email, reason: "bounce" }, { onConflict: "team_id,email", ignoreDuplicates: true });
  const ses = await sesSuppress(email, b?.reason === "complaint" ? "COMPLAINT" : "BOUNCE");
  await db.from("audit_logs").insert({ team_id: team || null, actor_type: "user", actor_id: c.userId, actor_label: c.email || "Delivrie staff", action: "address.suppressed", target_type: "email", target_id: email }).then(() => {}, () => {});
  return { email, ses };
}));
route("POST", "/admin/teams/:id/action", dash(async (_r, c, p, _u, b) => {
  await staffOnly(c);
  const a = String(b?.action || "");
  if (a === "revoke_keys") { const { data } = await db.from("api_keys").update({ expires_at: new Date().toISOString() }).eq("team_id", p.id).select("id"); return { revoked: data?.length || 0 }; }
  if (a === "revoke_key") { await db.from("api_keys").update({ expires_at: new Date().toISOString() }).eq("team_id", p.id).eq("id", String(b?.key_id)); return { ok: true }; }
  if (a === "remove_domain") {
    const { data: d } = await db.from("domains").select("*").eq("team_id", p.id).eq("id", String(b?.domain_id)).maybeSingle();
    if (!d) throw notFound("Domain");
    await deleteDomain(d);
    return { ok: true };
  }
  if (a === "cancel_queued") { const { data } = await db.from("emails").update({ status: "canceled", held_reason: null }).eq("team_id", p.id).eq("direction", "outbound").in("status", ["queued", "scheduled", "held"]).select("id"); return { canceled: data?.length || 0 }; }
  // Trusted sender: never screened, held, stopped or banned automatically (abuse_guard.ts teamHasStaff).
  if (a === "rescore") { const risk = await computeRisk(p.id, null, domainRegistered); return { ok: true, risk }; }
  if (a === "trust" || a === "untrust") {
    await db.from("teams").update({ trusted_at: a === "trust" ? new Date().toISOString() : null, ...(a === "trust" ? { volume_approved_at: new Date().toISOString(), sending_paused_at: null, sending_paused_reason: null } : {}) }).eq("id", p.id);
    if (a === "trust") await db.rpc("restore_after_unban", { p_teams: [p.id] }).then(() => {}, () => {});
    await db.from("audit_logs").insert({ team_id: p.id, actor_type: "user", actor_id: c.userId, actor_label: c.email || "Delivrie staff", action: a === "trust" ? "account.trusted" : "account.untrusted", target_type: "team", target_id: p.id }).then(() => {}, () => {});
    return { ok: true };
  }
  if (a === "approve_volume") { await db.from("teams").update({ volume_approved_at: new Date().toISOString() }).eq("id", p.id); return { ok: true }; }
  if (a === "reset_volume") { await db.from("teams").update({ volume_approved_at: null }).eq("id", p.id); return { ok: true }; }
  if (a === "block_ip") { await db.from("blocked_ips").upsert({ ip: String(b?.ip), reason: "Blocked from Admin", expires_at: new Date(Date.now() + 90 * 864e5).toISOString() }); blocked.ips.add(String(b?.ip)); return { ok: true }; }
  throw bad("Unknown action");
}));

// View as customer: opens the workspace read-only for 2 hours.
route("POST", "/admin/teams/:id/view-as", dash(async (_r, c, p) => {
  await staffOnly(c);
  const { data: t } = await db.from("teams").select("id,name").eq("id", p.id).maybeSingle();
  if (!t) throw notFound("Workspace");
  const until = new Date(Date.now() + 2 * 3600e3).toISOString();
  await db.from("admin_view_sessions").upsert({ user_id: c.userId, team_id: t.id, expires_at: until });
  await db.from("audit_logs").insert({ team_id: t.id, actor_type: "user", actor_id: c.userId, actor_label: `${c.email} (Delivrie staff)`, action: "staff.view_as", target_type: "team", target_id: t.id, target_label: t.name }).then(() => {}, () => {});
  return { team: t, expires_at: until };
}));
route("DELETE", "/admin/view-as", dash(async (_r, c) => { if (c.userId) await db.from("admin_view_sessions").delete().eq("user_id", c.userId); return { ok: true }; }));

// The composer calls this as people type (debounced); guardContent has already screened the body by the time it runs.
route("POST", "/dashboard/screen", dash(async () => ({ ok: true })));

// Spam review: emails held before sending by spam_guard.ts, and a dry run of the scorer over recent mail.
route("GET", "/admin/spam", dash(async (_r, c) => {
  await staffOnly(c);
  const { data } = await db.from("emails").select("id,team_id,from,to,subject,created_at,screening,broadcast_id").eq("status", "held").eq("held_reason", "spam").order("created_at", { ascending: false }).limit(500);
  const ids = [...new Set((data || []).map((e: Any) => e.team_id))];
  const { data: teams } = ids.length ? await db.from("teams").select("id,name,created_at,sending_paused_at").in("id", ids) : { data: [] };
  return { data: data || [], teams: teams || [] };
}));
route("POST", "/admin/spam/action", dash(async (_r, c, _p, _u, b) => {
  await staffOnly(c);
  const action = b?.action === "release" ? "release" : b?.action === "discard" ? "discard" : null;
  if (!action) throw new HttpError(422, "validation_error", "action must be release or discard");
  let ids: string[] = Array.isArray(b?.ids) ? b.ids.map(String).slice(0, 5000) : [];
  if (b?.team_id) { const { data } = await db.from("emails").select("id").eq("team_id", String(b.team_id)).eq("status", "held").eq("held_reason", "spam").limit(5000); ids = (data || []).map((e: Any) => e.id); }
  // Releasing a whole account's held mail means it's legitimate: lift a spam pause too, or the emails would fail.
  if (action === "release" && b?.team_id) await db.from("teams").update({ sending_paused_at: null, sending_paused_reason: null }).eq("id", String(b.team_id)).like("sending_paused_reason", "%look like spam or phishing%");
  else if (action === "release" && ids.length) {
    const { data: one } = await db.from("emails").select("team_id").eq("id", ids[0]).maybeSingle();
    const { data: t } = one ? await db.from("teams").select("sending_paused_at").eq("id", one.team_id).maybeSingle() : { data: null };
    if (t?.sending_paused_at) throw new HttpError(409, "team_paused", "This account is paused. Use Release all to release its emails and resume it, or resume it under Workspaces first.");
  }
  const n = await releaseSpam(ids, action);
  if (action === "release" && n) await db.from("emails").select("id").in("id", ids).eq("status", "queued").then(({ data }) => Promise.all((data || []).slice(0, 50).map((e: Any) => deliver(e.id).catch(() => {}))));
  return { updated: n };
}));
// Dry run of the spam scorer over recent outbound mail. Works in slices (100 emails at a time, ~12 seconds per call)
// so it fits a function's memory and time; pass the returned state back in until done is true.
type BacktestState = { days: number; before: string | null; scanned: number; flagged: Any[]; perTeam: Record<string, { scanned: number; review: number; block: number }>; seen: string[]; done: boolean };
async function spamBacktest(daysIn: number, st?: BacktestState | null): Promise<BacktestState> {
  const s: BacktestState = st && !st.done ? st : { days: Math.min(60, daysIn || 30), before: null, scanned: 0, flagged: [], perTeam: {}, seen: [], done: false };
  const since = new Date(Date.now() - s.days * 864e5).toISOString();
  const seen = new Set(s.seen); const domCache: Record<string, string[]> = {};
  const t0 = Date.now();
  while (Date.now() - t0 < 12_000) {
    let q = db.from("emails").select("id,team_id,from,subject,html,text,tags,broadcast_id,created_at").eq("direction", "outbound").gte("created_at", since).order("created_at", { ascending: false }).limit(100);
    if (s.before) q = q.lt("created_at", s.before);
    const { data } = await q;
    if (!data?.length) { s.done = true; break; }
    for (const e of data as Any[]) {
      s.before = e.created_at;
      if ((e.tags || []).some((t: Any) => t?.name === "system")) continue;
      const key = `${e.team_id}|${e.from}|${e.subject}|${e.broadcast_id || ""}`;
      if (seen.has(key)) continue; seen.add(key);
      if (!domCache[e.team_id]) domCache[e.team_id] = ((await db.from("domains").select("name").eq("team_id", e.team_id)).data || []).map((d: Any) => d.name);
      const r = scanOutbound({ subject: e.subject, html: e.html, text: e.text, fromName: displayNameOf(e.from), fromDomain: domainOf(e.from || ""), ownDomains: domCache[e.team_id] });
      s.scanned++;
      const t = s.perTeam[e.team_id] ||= { scanned: 0, review: 0, block: 0 };
      t.scanned++;
      if (r.verdict !== "clean") { t[r.verdict]++; if (s.flagged.length < 400) s.flagged.push({ id: e.id, team_id: e.team_id, from: e.from, subject: e.subject, created_at: e.created_at, ...r }); }
    }
    if (data.length < 100) { s.done = true; break; }
  }
  s.seen = [...seen];
  return s;
}
async function backtestReport(s: BacktestState) {
  const ids = Object.keys(s.perTeam);
  const { data: teams } = ids.length ? await db.from("teams").select("id,name,created_at").in("id", ids) : { data: [] };
  return { days: s.days, scanned: s.scanned, flagged: [...s.flagged].sort((a, b) => b.score - a.score).slice(0, 300), teams: (teams || []).map((t: Any) => ({ ...t, ...s.perTeam[t.id] })).filter((t: Any) => t.review || t.block) };
}
route("GET", "/admin/spam/backtest", dash(async (_r, c, _p, url) => {
  await staffOnly(c);
  let s: BacktestState | null = null;
  for (let i = 0; i < 4 && !s?.done; i++) s = await spamBacktest(Number(url.searchParams.get("days")) || 30, s);
  return { ...(await backtestReport(s!)), complete: s!.done };
}));
route("GET", "/admin/aws-move", dash(async (_r, c) => { await staffOnly(c); return await nextAccountReadiness(); }));
route("POST", "/admin/aws-move/prepare", dash(async (_r, c, _p, _u, b) => { await staffOnly(c); return await prepareNextAccount({ offset: Number(b?.offset) || 0, limit: Number(b?.limit) || 200 }); }));
route("POST", "/dashboard/ask", dash(async (_r, c, _p, _u, b) => askDelivrie(String(b?.question || ""), c.teamId)));

/** The claims of a JWT that has already been checked (db.auth.getUser), for amr and aal. */
function jwtClaims(token: string): Any {
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(token.split(".")[1].length / 4) * 4, "=")), (c) => c.charCodeAt(0)))); }
  catch { return {}; }
}
// account endpoints work without a team
async function accountRoutes(req: Request, path: string): Promise<Response | null> {
  if (!path.startsWith("/account")) return null;
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) throw new HttpError(401, "unauthorized", "Log in again");
  const mfa = await mfaAccountRoute(req, path, u.user, jwtClaims(token).aal || "aal1");
  if (mfa) return mfa;
  if (req.method === "DELETE" && path === "/account") {
    // Deleting an account needs a fresh sign-in (in the last 15 minutes) and, when the account has two-factor on, a
    // session that passed it. A stolen or forgotten session alone can't delete anyone.
    const claims = jwtClaims(token);
    const signedInAt = Math.max(0, ...((claims.amr || []) as Any[]).map((a) => Number(a?.timestamp) || 0));
    const hasMfa = (u.user.factors || []).some((f: Any) => f.status === "verified");
    if (Date.now() / 1000 - signedInAt > 15 * 60 || (hasMfa && claims.aal !== "aal2")) {
      throw new HttpError(401, "reauthentication_needed", "For your security, sign in again to delete your account");
    }
    const { data: admin } = await db.from("team_members").select("team_id").eq("user_id", u.user.id).eq("role", "admin");
    for (const a of admin || []) {
      const { count } = await db.from("team_members").select("user_id", { count: "exact", head: true }).eq("team_id", a.team_id);
      if ((count || 0) <= 1) throw bad("Leave or delete your teams first");
    }
    await db.auth.admin.deleteUser(u.user.id);
    return json({ deleted: true });
  }
  // "Password changed": the dashboard calls this right after someone sets a new password. It only ever emails the
  // signed-in account's own address, at most once every 10 minutes.
  if (req.method === "POST" && path === "/account/password-changed") {
    const key = `pw_notice:${u.user.id}`;
    const { data: last } = await db.from("system_settings").select("value").eq("key", key).maybeSingle();
    if (last?.value && Date.now() - new Date(String(last.value)).getTime() < 10 * 60e3) return json({ emailed: false });
    await db.from("system_settings").upsert({ key, value: new Date().toISOString() });
    const emailed = u.user.email ? await sendBrand([u.user.email], Mail.passwordChanged({ email: u.user.email, time: new Date().toISOString(), device: deviceOf(req.headers.get("user-agent") || "") }), "security") : false;
    return json({ emailed });
  }
  if (req.method === "POST" && path === "/account/feedback") {
    const b = await req.json().catch(() => ({}));
    await db.from("feedback").insert({ user_id: u.user.id, team_id: b.team_id || null, page: b.page || null, message: String(b.message || "").slice(0, 5000) });
    return json({ ok: true });
  }
  return null;
}

// ---------------------------------------------------------------- ask
async function askDelivrie(question: string, teamId?: string) {
  if (!question.trim()) throw bad("Ask a question");
  // The same search as the docs' Ask AI (every guide, API page, skill and the pricing, with typo correction).
  const hits = searchSections(question, "", 4);
  const sources = hits.map((d: Any) => ({ id: d.u, title: d.t, url: d.u.startsWith("/") ? `${APP_URL}${d.u}` : d.u }));
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (key && (hits.length || teamId)) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("ASK_MODEL") || "claude-haiku-5-5", max_tokens: 500, system: "You are Delivrie's support assistant. Answer in 2-5 plain sentences using only the documentation and the customer's account facts provided. When the question is about something not working, start from what their account shows and name the exact domain, record or setting to fix. If neither covers it, say so and suggest contacting support.", messages: [{ role: "user", content: `${teamId ? `Their account:\n${(await accountSnapshot(teamId).catch(() => [])).join("\n")}\n\n` : ""}Documentation:\n\n${hits.map((d: Any) => `## ${d.t}\n${d.x}`).join("\n\n")}\n\nQuestion: ${question}` }] }),
      });
      const j = await res.json();
      const text = j?.content?.find?.((b: Any) => b.type === "text")?.text;
      if (text) return { answer: text, sources, mode: "ai" };
    } catch (e) { console.error(e); }
  }
  if (!hits.length) return { answer: "I couldn't find that in the docs. Try rephrasing, or contact support and the team will reply within one business day.", sources: [], mode: "search" };
  const terms = (question.toLowerCase().match(/[a-z0-9]{4,}/g) || []);
  const plain = (p: string) => p.replace(/\*\*|__/g, "").replace(/`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
  const paras = String(hits[0].x).split(/\n+/).filter((p: string) => p.length > 40 && !/^(#|```|\||>|[-*] |\d+\. )/.test(p.trim()) && !/:\s*$/.test(p)).map(plain);
  const scored = paras.map((p: string) => ({ p, s: terms.reduce((n: number, t: string) => n + (p.toLowerCase().includes(t) ? 1 : 0), 0) })).sort((a: Any, b: Any) => b.s - a.s);
  const answer = (scored[0]?.s ? [scored[0].p, scored[1]?.s ? scored[1].p : ""] : paras.slice(0, 2)).filter(Boolean).join(" ");
  return { answer: answer || "I couldn't find a clear answer in the docs. Try rephrasing, or contact support.", sources, mode: "search" };
}

// ---------------------------------------------------------------- public endpoints
async function publicRoutes(req: Request, path: string, url: URL): Promise<Response | null> {
  // Cloudflare sends the browser here after "Sign in with Cloudflare" (cf_oauth.ts). No auth header on this redirect,
  // so the attempt is found by its state; the records are added with the user's own consented token, used once.
  if (path === "/domains/cloudflare/callback" && req.method === "GET") {
    const state = url.searchParams.get("state") || "";
    const reqRow = await cfOauthRequest(state);
    const to = (qs: string, id?: string) => {
      // A partner app that started the sign-in gets the browser back on its own page (checked when it was started).
      const back = reqRow?.return_to ? `${reqRow.return_to}${reqRow.return_to.includes("?") ? "&" : "?"}${qs}` : `${APP_URL}/domains${id ? "/" + id : ""}?${qs}`;
      return new Response(null, { status: 302, headers: { ...CORS, location: back } });
    };
    if (!reqRow) return to("cf_error=expired");
    if (url.searchParams.get("error")) { await storeCfResult(state, { status: "error", error: "cancelled" }); return to("cf_error=denied", reqRow.domain_id); }
    try {
      const token = await exchangeCfCode(reqRow, url.searchParams.get("code") || "");
      const { data: d } = await db.from("domains").select("*").eq("id", reqRow.domain_id).maybeSingle();
      if (!d) { await storeCfResult(state, { status: "error", error: "This domain was removed." }); return to("cf_error=domain", reqRow.domain_id); }
      const { result, domain } = await applyCloudflare(reqRow.team_id, d, token);
      const recs = (domain.records || []) as Any[];
      await storeCfResult(state, { status: "done", result: { cloudflare: result, status: domain.status, name: domain.name, records_live: recs.filter((x) => x.status === "verified" || x.status === "optional").length, records_total: recs.length } });
      return to(`cf=${state}`, reqRow.domain_id);
    } catch (e) {
      const reason = e instanceof CfOauthError ? e.reason : e instanceof CloudflareError ? e.code : "error";
      await storeCfResult(state, { status: "error", error: String((e as Error).message || reason).slice(0, 300) });
      return to(`cf_error=${encodeURIComponent(reason)}`, reqRow.domain_id);
    }
  }
  // The docs AI and docs search (delivrie.io/docs): no sign-in, limited per visitor (docs-ai.ts).
  if (path === "/public/docs/ask" && req.method === "POST") { const ip = clientIp(req) || null; await assertNotBlocked(ip || undefined); return await docsAsk(req, ip); }
  if (path === "/public/docs/search" && req.method === "GET") return json({ object: "list", data: docsSearch(url) });
  if (path.startsWith("/public/support/")) {
    // Contact support for website visitors who aren't signed in (see support.ts).
    const ip = clientIp(req) || null;
    await assertNotBlocked(ip || undefined);
    return await supportPublic(req, path, url, ip);
  }
  if (path === "/public/status") {
    // Live component status, 90 days of uptime and incidents for delivrie.io/status (checked every 5 minutes).
    try { return new Response(JSON.stringify(await publicStatus()), { headers: { ...CORS, "content-type": "application/json", "cache-control": "public, max-age=30, s-maxage=30" } }); }
    catch (e) { console.error("status", e); return json({ status: "operational", sending: hasAws(), components: [], incidents: [] }); }
  }
  // ChatGPT plugin domain verification: the token from the OpenAI portal, stored in system_settings, as plain text.
  if (path === "/public/site") {
    // Website settings from the admin area. Cached briefly at the edge; pages poll it on load.
    const { data } = await db.from("site_config").select("key,value");
    const cfg: Any = { pages: {}, banner: null, compare: null, edits: {} };
    for (const r of data || []) cfg[r.key] = r.value;
    // Whether payments are on (Admin → Website → Payments).
    cfg.billing = { stripe: cfg.billing?.stripe !== false };
    const only = url.searchParams.get("only");
    const body = only === "pages" ? { pages: cfg.pages, billing: cfg.billing } : cfg;
    return new Response(JSON.stringify(body), { headers: { ...CORS, "content-type": "application/json", "cache-control": "public, max-age=30, s-maxage=30, stale-while-revalidate=300" } });
  }
  if (path === "/public/review-request" && req.method === "POST") {
    // delivrie.io/review: someone whose account was stopped asks for it back. Not blocked by IP bans (that's exactly
    // who needs it), so it's tightly rate limited: 3 an hour from one address, 3 a day for one email.
    const ip = clientIp(req);
    let b: Any = {};
    try { b = await req.json(); } catch { /* empty body */ }
    const email = String(b?.email || "").trim().toLowerCase().slice(0, 254);
    const message = String(b?.message || "").trim().slice(0, 4000);
    if (b?.website) return json({ ok: true });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 20) return json({ error: "Add the email you signed up with and a few lines about what you send." }, 400);
    if ((ip && !(await rateHit(`review:${ip}`, 3600, 3))) || !(await rateHit(`review:${email}`, 86400, 3))) return json({ error: "We already have your request. We'll email you as soon as it's reviewed." }, 429);
    const { data: u } = await db.rpc("admin_user_by_email", { p_email: email });
    const user = (u || [])[0] || null;
    const { data: mm } = user ? await db.from("team_members").select("team_id").eq("user_id", user.id) : { data: [] };
    const teamIds = (mm || []).map((m: Any) => m.team_id);
    const { data: teams } = teamIds.length ? await db.from("teams").select("id,name,plan_transactional,sending_paused_at,sending_paused_reason,created_at").in("id", teamIds) : { data: [] };
    const { data: open } = await db.from("review_requests").select("id").eq("email", email).eq("status", "pending").maybeSingle();
    if (open) return json({ ok: true });
    await db.from("review_requests").insert({ email, message, user_id: user?.id || null, team_ids: teamIds, ip });
    const acct = !user ? "No Delivrie account uses this email." : `${user.banned ? "Banned" : "Not banned"}. Workspaces:\n${(teams || []).map((t: Any) => `- ${t.name} (${t.plan_transactional}, created ${new Date(t.created_at).toDateString()})${t.sending_paused_at ? `: paused, ${t.sending_paused_reason || ""}` : ""}`).join("\n") || "- none"}`;
    await alertAdmins(`Review request from ${email}`, `${email} asked for their account to be reviewed${ip ? ` (from ${ip})` : ""}.\n\nWhat they said:\n"${message}"\n\n${acct}\n\nApprove or decline it in Admin → Spam review. Approving unbans them and turns their sending back on.`).catch(() => {});
    if (user) await sendBrand([email], Mail.notice("We got your review request", "Thanks. A person on our team will look at your account and what it sent, usually within 24 hours, and email you either way."), "account").catch(() => {});
    return json({ ok: true });
  }
  if (path === "/public/signup-check" && req.method === "POST") {
    // Called just before an email sign-up. Records the address this request really came from, which the sign-up hook
    // then uses (see the signup_tickets migration). Thirty an hour from one network address.
    const ip = clientIp(req);
    await assertNotBlocked(ip);
    if (!ip) return json({ message: "We couldn't check your connection. Try again in a minute." }, 400);
    if (!(await rateHit(`signup:${ip}`, 3600, 30))) return json({ message: "Too many sign-ups from your network. Try again in an hour." }, 429, { "retry-after": String(windowLeft(3600)) });
    let b: Any = {};
    try { b = await req.json(); } catch { /* empty body */ }
    const email = String(b?.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ message: "Enter a valid email address." }, 400);
    const { error } = await db.from("signup_tickets").upsert({ email, ip, at: new Date().toISOString() });
    if (error) { console.error("signup ticket", error.message); return json({ message: "Sign-up isn't available right now. Try again in a minute." }, 503); }
    return json({ ok: true });
  }
  if (path === "/public/sales-lead" && req.method === "POST") {
    // Contact-sales form on delivrie.io/contact-sales. Five an hour from one network address.
    const ip = clientIp(req);
    await assertNotBlocked(ip);
    if (ip && !(await rateHit(`lead:${ip}`, 3600, 5))) return json({ error: "You’ve sent a few messages already. Email sales@delivrie.io and we’ll reply there." }, 429, { "retry-after": String(windowLeft(3600)) });
    let b: Any = {};
    try { b = await req.json(); } catch { /* empty body */ }
    const s = (k: string, n: number) => String(b?.[k] ?? "").trim().slice(0, n);
    // The website's Talk to sales dialog sends one "name" field and no company: split the name, and use the email's
    // domain as the company.
    const full = s("name", 160).split(/\s+/).filter(Boolean);
    const email = s("email", 254).toLowerCase();
    const lead = { first_name: s("first_name", 80) || (full[0] || "").slice(0, 80), last_name: s("last_name", 80) || full.slice(1).join(" ").slice(0, 80) || (b?.name ? "—" : ""),
      email, company: s("company", 120) || (b?.name ? email.split("@")[1] || "" : ""), volume: s("volume", 40) || null, country: s("country", 60) || null, message: s("message", 4000) || null };
    if (b?.website || !lead.first_name || !lead.last_name || !lead.company || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return json({ error: "Please fill in your name, work email and company." }, 400);
    const { error } = await db.from("sales_leads").insert(lead);
    if (error) { console.error("sales lead", error); return json({ error: "Couldn't save your message. Email sales@delivrie.io." }, 500); }
    return json({ ok: true });
  }
  if (path === "/public/openai-apps-challenge") {
    const token = await setting("openai_apps_challenge");
    return new Response(token || "", { status: token ? 200 : 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (path.startsWith("/public/share/")) {
    const token = path.split("/")[3];
    const { data: s } = await db.from("email_shares").select("*").eq("token", token).maybeSingle();
    if (!s || new Date(s.expires_at) < new Date()) return json({ statusCode: 404, name: "not_found", message: "This link has expired" }, 404);
    const { data: e } = await db.from("emails").select("id,from,to,subject,html,text,status,created_at").eq("id", s.email_id).single();
    const { data: events } = await db.from("email_events").select("type,created_at").eq("email_id", s.email_id).order("created_at");
    return json({ email: e, events, expires_at: s.expires_at });
  }
  // Delivrie Wrapped (delivrie.io/wrapped): see wrapped.ts.
  if (path.startsWith("/public/wrapped")) {
    try {
      const ip = clientIp(req);
      const limit = async (bucket: string, max: number) => { if (!ip) return; if (!(await rateHit(`${bucket}:${ip}`, 3600, max))) throw new HttpError(429, "rate_limited", "That’s a lot of Wrapped for one hour. Try again later.", windowLeft(3600)); };
      let b: Any = {};
      if (req.method === "POST") { try { b = await req.json(); } catch { /* empty */ } }
      if (path === "/public/wrapped" && req.method === "GET") {
        const u = url.searchParams.get("u") || "";
        if (!u) return json({ year: WRAPPED_YEAR, count: await wrappedCount() }, 200, { "cache-control": "public, max-age=300" });
        const data = await loadWrapped(u);
        if (!data) return json({ statusCode: 404, name: "not_found", message: `@${u} hasn’t made their ${WRAPPED_YEAR} Wrapped yet` }, 404);
        return json(data, 200, { "cache-control": "public, max-age=30" });
      }
      if (path === "/public/wrapped" && req.method === "POST") {
        // The GitHub token from the developer's sign-in: used for these requests only, never stored.
        await assertNotBlocked(ip);
        await limit("wrapped", 6);
        const token = String(b?.token || "");
        if (!/^[A-Za-z0-9_.-]{20,255}$/.test(token)) throw bad("Sign in with GitHub to make your Wrapped");
        const data = await computeWrapped(token);
        const prev = await loadWrapped(data.login);
        if (prev?.card) (data as Any).card = prev.card;
        await saveWrapped(data);
        return json({ ...data, ticket: await ticketFor(data.login) });
      }
      if (path === "/public/wrapped/card" && req.method === "POST") {
        await limit("wrapped-card", 20);
        await checkTicket(String(b?.login || ""), String(b?.ticket || ""));
        return json({ card: await saveCard(String(b.login), String(b?.png || "")) });
      }
      if (path === "/public/wrapped/email" && req.method === "POST") {
        // "Email me my Wrapped": only to the signed-in person's own address.
        await limit("wrapped-email", 3);
        await checkTicket(String(b?.login || ""), String(b?.ticket || ""));
        const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        const { data: who } = jwt ? await db.auth.getUser(jwt) : { data: null };
        const to = who?.user?.email;
        if (!to) throw new HttpError(401, "sign_in", "Sign in to have it emailed to you");
        const w = await loadWrapped(String(b.login));
        if (!w) throw bad("Make your Wrapped first");
        const link = `${APP_URL}/wrapped/${w.login}`;
        const s = w.stats;
        const mail = Mail.wrapped({
          year: w.year, login: w.login, title: w.personality.title, line: w.personality.line, link,
          stats: [["Contributions", s.total.toLocaleString("en-US")], ["Longest streak", `${s.longestStreak} days`],
            ["Busiest day", s.bestDay?.date ? `${new Date(s.bestDay.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric" })} · ${s.bestDay.n}` : "—"],
            ...(w.languages?.[0] ? [["Top language", w.languages[0].name] as [string, string]] : []), ["Written with AI", `${w.ai.pct}% of commits`]],
        });
        const ok = await notify([to], mail.subject, mail.html, mail.text, "wrapped");
        if (!ok) throw new HttpError(503, "unavailable", "Email isn’t available right now. Try again later.");
        return json({ sent: true, to });
      }
      return json({ statusCode: 404, name: "not_found", message: "Not found" }, 404);
    } catch (e) { return errorJson(e); }
  }
  if (path === "/public/view") {
    const id = await verifyViewToken(url.searchParams.get("t") || "");
    const { data: e } = id ? await db.from("emails").select("subject,html,text").eq("id", id).maybeSingle() : { data: null };
    if (!e) return json({ statusCode: 404, name: "not_found", message: "This email isn’t available" }, 404);
    return json({ subject: e.subject, html: e.html ? e.html.replaceAll(VIEW_PLACEHOLDER, "#") : null, text: e.text });
  }
  if (path === "/public/unsubscribe" || path === "/public/unsubscribe/one-click") {
    const t = url.searchParams.get("t") || "";
    const emailId = await verifyUnsubscribeToken(t);
    if (!emailId) return json({ statusCode: 400, name: "invalid_link", message: "This unsubscribe link is invalid" }, 400);
    const { data: e } = await db.from("emails").select("id,team_id,to,contact_id,broadcast_id").eq("id", emailId).single();
    if (!e) return json({ statusCode: 404, name: "not_found", message: "Not found" }, 404);
    const { data: team } = await db.from("teams").select("name,avatar_url,unsubscribe_page").eq("id", e.team_id).single();
    const { data: contact } = e.contact_id ? await db.from("contacts").select("*").eq("id", e.contact_id).maybeSingle() : await db.from("contacts").select("*").eq("team_id", e.team_id).eq("email", emailOnly(e.to[0])).maybeSingle();
    const { data: topics } = await db.from("topics").select("id,name,description,default_subscription").eq("team_id", e.team_id).eq("visibility", "public").order("created_at");
    const unsubscribeAll = async () => {
      if (contact) await db.from("contacts").update({ unsubscribed: true }).eq("id", contact.id);
      await db.from("email_events").insert({ email_id: e.id, team_id: e.team_id, type: "unsubscribed", data: { all: true } });
      if (contact) await emit(e.team_id, "contact.updated", { id: contact.id, email: contact.email, first_name: contact.first_name ?? null, last_name: contact.last_name ?? null, unsubscribed: true });
    };
    if (path.endsWith("one-click")) { if (req.method === "POST") await unsubscribeAll(); return new Response(null, { status: 200, headers: CORS }); }
    if (req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      if (b.all) await unsubscribeAll();
      else if (contact && b.topics) {
        const rows = Object.entries(b.topics).filter(([id]) => (topics || []).some((tp: Any) => tp.id === id)).map(([id, v]) => ({ contact_id: contact.id, topic_id: id, team_id: e.team_id, subscription: v === "opt_in" ? "opt_in" : "opt_out", updated_at: new Date().toISOString() }));
        if (rows.length) await db.from("contact_topics").upsert(rows, { onConflict: "contact_id,topic_id" });
        if (contact.unsubscribed && b.resubscribe) await db.from("contacts").update({ unsubscribed: false }).eq("id", contact.id);
      }
      return json({ ok: true });
    }
    const { data: prefs } = contact ? await db.from("contact_topics").select("topic_id,subscription").eq("contact_id", contact.id) : { data: [] };
    const pm = new Map((prefs || []).map((p: Any) => [p.topic_id, p.subscription]));
    return json({ team: { name: team?.name, avatar_url: team?.avatar_url, page: team?.unsubscribe_page || {} }, email: contact?.email || emailOnly(e.to[0]), unsubscribed: !!contact?.unsubscribed, topics: (topics || []).map((tp: Any) => ({ ...tp, subscription: pm.get(tp.id) || tp.default_subscription })) });
  }
  if (path === "/public/invite") {
    const { data: inv } = await db.from("team_invites").select("email,role,status,invited_by,teams(name)").eq("token", url.searchParams.get("token") || "").maybeSingle();
    if (!inv || inv.status !== "pending") return json({ statusCode: 404, name: "not_found", message: "This invite is no longer valid" }, 404);
    const { data: by } = inv.invited_by ? await db.from("profiles").select("full_name,email").eq("id", inv.invited_by).maybeSingle() : { data: null };
    return json({ email: inv.email, role: inv.role, team: (inv as Any).teams?.name, invited_by: by?.full_name || by?.email?.split("@")[0] || null });
  }
  // Links in the two-factor reset emails (mfa.ts).
  if (path === "/public/mfa-reset" && req.method === "POST") { const ip = clientIp(req); await assertNotBlocked(ip); return await mfaResetPublic(req, ip); }
  if (path === "/public/regions") return json({ data: (await sendingRegions()).map((id) => ({ id, label: regionLabel(id) })) });
  return null;
}

// ---------------------------------------------------------------- server
// Dashboard-only routes answer browsers on Delivrie's own site and local development only. (Credentials are headers,
// never cookies, so this is a second wall: another site's page can't call /dashboard/* from a visitor's browser.)
const DASH_ORIGINS = /^https:\/\/(www\.)?delivrie\.io$|^https:\/\/delivrie[a-z0-9-]*\.vercel\.app$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function dashboardCors(req: Request, res: Response) {
  const path = new URL(req.url).pathname.replace(/^.*?\/delivrie(?=\/|$)/, "").replace(/^\/api(?=\/)/, "");
  if (!path.startsWith("/dashboard/")) return res;
  const origin = req.headers.get("origin") || "";
  try {
    res.headers.set("access-control-allow-origin", DASH_ORIGINS.test(origin) ? origin : "https://delivrie.io");
    res.headers.append("vary", "Origin");
  } catch { /* immutable headers (an upgraded socket): leave as is */ }
  return res;
}

Deno.serve(async (req) => dashboardCors(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/delivrie(?=\/|$)/, "").replace(/^\/api(?=\/)/, "").replace(/\/+$/, "") || "/";
  try {
    if (path === "/" ) return json({ name: "Delivrie API", docs: `${APP_URL}/docs` });
    // SES -> SNS -> here
    if (path === "/events/ses" && req.method === "POST") {
      if (!sameSecret(url.searchParams.get("token") || "", (await setting("link_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      const msg = JSON.parse(await req.text());
      // Amazon's signature (sns.ts): unsigned or forged messages are refused. Setting "sns_verify" to "report" (read
      // fresh each time) only logs them instead, as an emergency switch. The last result is kept for checks.
      const problem = await snsProblem(msg);
      waitUntil(db.from("system_settings").upsert({ key: "sns_verify_last", value: JSON.stringify({ ok: !problem, problem, type: msg?.Type, at: new Date().toISOString() }) }).then(() => {}, () => {}));
      if (problem) {
        console.error("sns signature", problem, msg?.TopicArn);
        const { data: mode } = await db.from("system_settings").select("value").eq("key", "sns_verify").maybeSingle();
        if (mode?.value !== "report") return json({ error: "invalid signature" }, 403);
      }
      if (msg.Type === "SubscriptionConfirmation") {
        const sub = new URL(msg.SubscribeURL);
        if (/^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(sub.hostname)) await fetch(sub.toString());
        return json({ confirmed: true });
      }
      if (msg.Type === "Notification") {
        // SES also sends plain-text notices (e.g. "Successfully validated SNS topic ..." when a region is set up).
        // They aren't events: acknowledge them, or SNS keeps retrying a 500.
        let ev: Any = null;
        try { ev = JSON.parse(msg.Message); } catch { console.log("ses notice", String(msg.Message).slice(0, 200)); }
        if (ev && typeof ev === "object") await handleSesEvent(ev);
      }
      return json({ ok: true });
    }
    // The database calls this the moment an account is confirmed, so the welcome email goes out right away.
    if (path === "/welcome-now" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      await welcomeEmails();
      return json({ ok: true });
    }
    if (path === "/status/run" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      return json(await runStatusChecks());
    }
    // Sends every Delivrie email, with sample data, to a platform owner or admin (scheduler secret required).
    if (path === "/email-previews" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      const pb = await req.json().catch(() => ({}));
      const to = String(pb?.to || "").toLowerCase();
      const only: string[] | null = Array.isArray(pb?.only) ? pb.only.map(String) : null;
      const { data: staff } = await db.from("platform_admins").select("user_id").in("role", ["owner", "admin"]);
      const allowed = new Set<string>();
      for (const a of staff || []) { const { data } = await db.auth.admin.getUserById(a.user_id); if (data?.user?.email) allowed.add(data.user.email.toLowerCase()); }
      if (!allowed.has(to)) return json({ error: "previews only go to platform owners and admins" }, 422);
      const list = emailPreviews().filter(([k]) => !only || only.includes(k));
      let sent = 0;
      // Each preview goes out from the sender its real email uses, so the inbox shows the real From line.
      const KIND: Record<string, string> = { "01-verify": "welcome", "02-welcome": "welcome", "03-signin-code": "welcome", "04-reset": "welcome", "05-team-invite": "invite", "06-new-signin": "security", "07-api-key": "security", "08-2fa": "security", "09-domain-verified": "domains", "10-dns-failed": "domains", "11-bounce": "deliverability", "12-paused": "deliverability", "13-receipt": "billing", "14-payment-failed": "billing", "15-usage": "billing", "16-upgraded": "billing", "17-webhook": "developers", "18-support-reply": "support", "19-resolved": "support", "20-whats-new": "updates", "20b-changelog": "updates", "21-survey": "updates", "22-admin-request": "support", "23-password-changed": "security", "24-complaints-paused": "deliverability", "25-approval": "notifications", "26-weekly-digest": "updates", "27-daily-quota": "billing", "30-domain-paused": "domains" };
      for (const [i, [k, r]] of list.entries()) if (await sendBrand([to], { ...r, subject: `[Preview ${i + 1}/${list.length}] ${r.subject}` }, KIND[k] || "preview")) sent++;
      return json({ sent, of: list.length });
    }
    if (path === "/cron" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      return json(await runCron());
    }
    // Which address headers reach the function, and the address clientIp() picks (scheduler secret required).
    if (path === "/selftest/headers" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      const h: Record<string, string | null> = {};
      for (const k of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "true-client-ip", "x-envoy-external-address", "x-client-ip", "forwarded", "cf-ray"]) h[k] = req.headers.get(k);
      return json({ headers: h, client_ip: clientIp(req) });
    }
    // Runs the agent-mail checks against the live API in Delivrie's own team (scheduler secret required).
    if (path === "/selftest/agent-mail" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      return json(await agentMailSelfTest(req));
    }
    // Turns open/click tracking on or off for Delivrie's own domains (including the managed agents.delivrie.io that the
    // dashboard can't change), or with all_without for every domain that has it off. Scheduler secret required.
    if (path === "/maintenance/tracking" && req.method === "POST") {
      if (!sameSecret(req.headers.get("x-cron-secret") || "", (await setting("cron_secret")) || "\u0000")) return json({ error: "forbidden" }, 403);
      const b = await req.json().catch(() => ({}));
      const { data: sys } = await db.from("domains").select("team_id").eq("name", domainOf(SYSTEM_FROM)).eq("status", "verified").maybeSingle();
      const patch: Any = {};
      for (const k of ["open_tracking", "click_tracking"]) if (typeof b?.[k] === "boolean") patch[k] = b[k];
      // all_without: every domain (any team) that has the setting off, e.g. after the default changed to on.
      if (!sys || !Object.keys(patch).length || !(Array.isArray(b?.domains) || b?.all_without)) return json({ error: "Pass domains (or all_without: true) and open_tracking or click_tracking" }, 400);
      const out = [];
      const key = Object.keys(patch)[0];
      const rows: Any[] = b?.all_without
        ? (await db.from("domains").select("*").eq(key, !patch[key]).limit(500)).data || []
        : (await db.from("domains").select("*").eq("team_id", sys.team_id).in("name", b.domains.slice(0, 20).map(String))).data || [];
      for (const d of rows) {
        try { const r = await updateDomainConfig(d, patch); out.push({ name: d.name, open_tracking: r.open_tracking, click_tracking: r.click_tracking }); }
        catch (e) { out.push({ name: d.name, error: String((e as Error).message || e) }); }
      }
      return json({ data: out });
    }
    if (path === "/docs") return json({ docs: DOCS });
    const staffLogin = await staffMailPublic(req, path, clientIp(req));
    if (staffLogin) return json(staffLogin);
    const oauth = await oauthPublic(req, path);
    if (oauth) return oauth;
    const pub = await publicRoutes(req, path, url);
    if (pub) return pub;
    const acct = await accountRoutes(req, path);
    if (acct) return acct;
    if (path === "/mcp") {
      // Authenticate up front so MCP clients get a 401 that points them at OAuth (or an API key).
      let c: Ctx | null = null;
      if (req.method === "POST") {
        try { c = await authenticate(req); } catch (e) {
          if (!(e instanceof HttpError)) console.error("mcp auth failed", e);
          const err = e instanceof HttpError ? e : new HttpError(401, "invalid_api_key", "Authentication failed");
          return json({ statusCode: err.status, name: err.name, message: err.message }, err.status, { "www-authenticate": `Bearer realm="delivrie", resource_metadata="${APP_URL}/.well-known/oauth-protected-resource"` });
        }
      }
      // Tools pass paths like "/emails?limit=5": routes match the path alone, handlers read the query from the URL.
      return await handleMcp(req, async (method, p, body) => { const u = new URL("https://x" + p); return dispatch(req, c!, method, u.pathname, body, u); });
    }

    if (path === "/events/live" && req.method === "GET" && (req.headers.get("upgrade") || "").toLowerCase() === "websocket") return liveRoute(req, url, authenticate);
    const c = await authenticate(req);
    const raw = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method) ? (await req.text()).trim() : "";
    // An empty body on POST/PATCH/PUT/DELETE means "no options" (e.g. POST /domains/:id/verify), as in other email APIs.
    const body = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method) ? (raw ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : {}) : null;
    if (["POST", "PATCH", "PUT"].includes(req.method) && body === null) throw bad("Request body must be valid JSON");
    return json(await dispatch(req, c, req.method, path, body, url));
  } catch (e) {
    return errorJson(e);
  }
}

/**
 * End-to-end checks for agent mail, run inside the API with real (temporary) keys whose secret nobody holds:
 * pods and pod keys, inbox keys, display name and signature, send and receive lists, deactivation, live events, IMAP.
 * Everything it makes is deleted at the end. Returns each check and whether it passed.
 */
async function agentMailSelfTest(req: Request) {
  const results: { check: string; ok: boolean; detail?: string }[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => { results.push({ check: name, ok, ...(ok ? {} : { detail: typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 300) }) }); };
  const { data: sys } = await db.from("domains").select("team_id").eq("name", domainOf(SYSTEM_FROM)).eq("status", "verified").limit(1);
  const teamId = sys?.[0]?.team_id;
  if (!teamId) return { ok: false, results: [{ check: "system team", ok: false }] };
  const tag = Date.now().toString(36);
  const made: { keys: string[]; inboxes: string[]; pods: string[]; subs: string[] } = { keys: [], inboxes: [], pods: [], subs: [] };
  const url = (p: string) => new URL("https://selftest" + p);
  const call = async (c: Ctx, method: string, p: string, body: Any = null) => {
    try { return { ok: true, v: await dispatch(req, c, method, p.split("?")[0], body, url(p)) }; }
    catch (e) { return { ok: false, status: (e as Any)?.status, name: (e as Any)?.name, message: (e as Any)?.message }; }
  };
  const keyRow = async (extra: Any) => {
    const { data } = await db.from("api_keys").insert({ team_id: teamId, name: `selftest ${tag}`, prefix: "dlv_self", key_hash: await sha256(randomToken(32)), permission: "full", ...extra }).select("*").single();
    made.keys.push(data.id); return data;
  };
  const ctxFor = async (key: Any): Promise<Ctx> => ({ teamId, userId: null, apiKey: key, permission: "full", via: "api", userAgent: "selftest", ip: "127.0.0.1", ...(await keyScope(key)) });
  try {
    const full = await ctxFor(await keyRow({}));
    check("agent daily limit by plan", agentSendDaily("pro") === 2500 && agentSendDaily("free") === 100);
    const sinceRow = await db.from("live_events").select("id").eq("team_id", teamId).order("id", { ascending: false }).limit(1);
    const since = sinceRow.data?.[0]?.id || 0;
    // pods
    const pod = await call(full, "POST", "/pods", { name: `Selftest ${tag}`, client_id: `selftest-${tag}` });
    check("create pod", pod.ok && !!pod.v?.id, pod); if (pod.ok) made.pods.push(pod.v.id);
    const podAgain = await call(full, "POST", "/pods", { name: "again", client_id: `selftest-${tag}` });
    check("pod client_id is idempotent", podAgain.ok && podAgain.v?.id === pod.v?.id, podAgain);
    // inboxes with settings
    const a = await call(full, "POST", "/inboxes", { username: `selftest-a-${tag}`, pod: pod.v?.id, display_name: "Selftest Bot", signature: { text: "Sent by the selftest bot" }, metadata: { customer: "acme" }, send_rules: { allow: ["test.delivrie.io"] }, client_id: `selftest-a-${tag}` });
    check("create inbox in pod with settings", a.ok && a.v?.pod_id === pod.v?.id && a.v?.display_name === "Selftest Bot" && a.v?.metadata?.customer === "acme" && a.v?.status === "active", a);
    if (a.ok) made.inboxes.push(a.v.id);
    const aAgain = await call(full, "POST", "/inboxes", { username: `selftest-x-${tag}`, client_id: `selftest-a-${tag}` });
    check("inbox client_id is idempotent", aAgain.ok && aAgain.v?.id === a.v?.id, aAgain);
    const b = await call(full, "POST", "/inboxes", { username: `selftest-b-${tag}` });
    check("create inbox outside pod", b.ok, b); if (b.ok) made.inboxes.push(b.v.id);
    const meta = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { metadata: { plan: "pro", customer: null } });
    check("metadata merges and removes", meta.ok && meta.v?.metadata?.plan === "pro" && !("customer" in (meta.v?.metadata || {})), meta);
    const badRule = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { send_rules: { allow: ["not an address"] } });
    check("invalid rule refused", !badRule.ok && badRule.status === 422, badRule);
    // Moving mail: delivrie.io's root mail is handled elsewhere, so its state is "waiting" with that provider listed.
    const ms = await moveState({ name: "delivrie.io" }).catch((e) => ({ error: String(e) }));
    check("move check reads a domain's mail servers", (ms as Any).status === "waiting" && ((ms as Any).others || []).length > 0, ms);
    // The support assistant's view of an account: every part of the dashboard, for this team only.
    const snap = await accountSnapshot(teamId).catch((e) => [`error: ${e}`]);
    check("assistant sees the whole account", snap.some((l) => l.startsWith("Account ")) && snap.some((l) => l.startsWith("Domain ")) && snap.some((l) => l.startsWith("API keys")) && !snap.some((l) => l.startsWith("error")), snap.slice(0, 3));
    // Template folders: create, put a template in it, list it, delete it (the template stays).
    const fname = `selftest-${Date.now()}`;
    const fol = await call(full, "POST", "/template-folders", { name: fname });
    const tpl = await call(full, "POST", "/templates", { name: "Selftest folder template", folder: fname, html: "<p>Hi</p>" });
    const inF = await call(full, "GET", `/templates?folder=${encodeURIComponent(fname)}`, null);
    check("template folder holds its template", fol.ok && tpl.ok && inF.ok && (inF.v?.data || []).some((t: Any) => t.id === tpl.v?.id), { fol, tpl, inF });
    const delF = await call(full, "DELETE", `/template-folders/${fol.v?.id}`, null);
    const kept = await call(full, "GET", `/templates/${tpl.v?.id}`, null);
    check("deleting a folder keeps its templates", delF.ok && kept.ok && kept.v?.folder_id === null, { delF, kept });
    if (tpl.v?.id) await db.from("templates").delete().eq("id", tpl.v.id);
    const autoOn = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { agent: { reply_mode: "send" } });
    check("API key can't turn on automatic replies", !autoOn.ok && autoOn.status === 403, autoOn);
    const draftMode = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { agent: { reply_mode: "draft" } });
    check("API key can keep replies as drafts", draftMode.ok && draftMode.v?.agent?.reply_mode === "draft", draftMode);
    // pod key
    const podCtx = await ctxFor(await keyRow({ pod_id: pod.v?.id }));
    const podList = await call(podCtx, "GET", "/inboxes");
    check("pod key lists only its pod's inboxes", podList.ok && podList.v?.data?.length === 1 && podList.v.data[0].id === a.v?.id, podList.v?.data?.map((x: Any) => x.address));
    const podSeesB = await call(podCtx, "GET", `/inboxes/${b.v?.id}`);
    check("pod key can't see other inboxes", !podSeesB.ok && podSeesB.status === 404, podSeesB);
    const podDomains = await call(podCtx, "GET", "/domains");
    check("pod key refused elsewhere", !podDomains.ok && podDomains.name === "restricted_api_key", podDomains);
    const podCreates = await call(podCtx, "POST", "/inboxes", { username: `selftest-c-${tag}` });
    check("pod key creates inboxes in its pod", podCreates.ok && podCreates.v?.pod_id === pod.v?.id, podCreates);
    if (podCreates.ok) made.inboxes.push(podCreates.v.id);
    const podPods = await call(podCtx, "GET", "/pods");
    check("pod key sees only its pod", podPods.ok && podPods.v?.data?.length === 1 && podPods.v.data[0].id === pod.v?.id, podPods.v);
    // sending: scope, display name, signature, send list
    const aAddr = a.v?.address, bAddr = b.v?.address;
    const sendB = await call(podCtx, "POST", "/emails", { from: bAddr, to: "delivered@test.delivrie.io", subject: "selftest", text: "x" });
    check("pod key can't send from another inbox", !sendB.ok && sendB.name === "restricted_api_key", sendB);
    const sendA = await call(podCtx, "POST", "/emails", { from: aAddr, to: "delivered@test.delivrie.io", subject: `selftest ${tag}`, text: "Hello" });
    check("pod key sends from its inbox", sendA.ok && !!sendA.v?.id, sendA);
    if (sendA.ok) {
      const { data: e } = await db.from("emails").select("from,text").eq("id", sendA.v.id).single();
      check("display name applied", /^"?Selftest Bot"? </.test(e?.from || ""), e?.from);
      check("signature applied", String(e?.text || "").includes("Sent by the selftest bot"), e?.text);
    }
    const blockedTo = await call(podCtx, "POST", "/emails", { from: aAddr, to: "someone@example.com", subject: "selftest", text: "x" });
    check("send list blocks other recipients", !blockedTo.ok && blockedTo.name === "recipient_not_allowed", blockedTo);
    // inbox key
    const inboxCtx = await ctxFor(await keyRow({ inbox_id: b.v?.id }));
    const ibList = await call(inboxCtx, "GET", "/inboxes");
    check("inbox key lists only its inbox", ibList.ok && ibList.v?.data?.length === 1 && ibList.v.data[0].id === b.v?.id, ibList.v?.data?.length);
    const ibDelete = await call(inboxCtx, "DELETE", `/inboxes/${b.v?.id}`);
    check("inbox key can't delete inboxes", !ibDelete.ok && ibDelete.name === "restricted_api_key", ibDelete);
    const ibPods = await call(inboxCtx, "GET", "/pods");
    check("inbox key sees no pods", ibPods.ok && ibPods.v?.data?.length === 0, ibPods.v);
    const ibKeys = await call(inboxCtx, "GET", "/api-keys");
    check("inbox key refused elsewhere", !ibKeys.ok && ibKeys.name === "restricted_api_key", ibKeys);
    // deactivation
    const deact = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { status: "deactivated" });
    check("deactivate inbox", deact.ok && deact.v?.status === "deactivated", deact);
    const sendDeact = await call(full, "POST", "/emails", { from: aAddr, to: "delivered@test.delivrie.io", subject: "selftest", text: "x" });
    check("deactivated inbox can't send", !sendDeact.ok && sendDeact.name === "inbox_deactivated", sendDeact);
    const react = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { status: "active" });
    check("reactivate inbox", react.ok && react.v?.status === "active", react);
    const sched = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { deactivate_at: new Date(Date.now() + 3600e3).toISOString() });
    check("schedule deactivation", sched.ok && !!sched.v?.deactivate_at && sched.v?.status === "active", sched);
    // live events
    const ev = await call(full, "GET", `/events/live?since=${since}`);
    const types = (ev.v?.data || []).map((x: Any) => x.event);
    check("live events recorded", ev.ok && types.includes("inbox.created") && types.includes("pod.created"), types);
    const podEv = await call(podCtx, "GET", `/events/live?since=${since}`);
    check("pod key sees only its pod's events", podEv.ok && (podEv.v?.data || []).every((x: Any) => x.pod_id === pod.v?.id) && (podEv.v?.data || []).length > 0, podEv.v?.data?.map((x: Any) => [x.event, x.pod_id]));
    // Sub-accounts: create (idempotent), act inside one, kept apart from the parent, close, delete
    const sa = await call(full, "POST", "/sub-accounts", { name: `Selftest ${tag}`, client_id: `selftest-${tag}` });
    check("create sub-account with its key", sa.ok && !!sa.v?.id && /^dlv_/.test(sa.v?.api_key?.token || ""), sa.ok ? { id: sa.v.id, key: !!sa.v.api_key } : sa);
    if (sa.ok) {
      made.subs.push(sa.v.id);
      const saAgain = await call(full, "POST", "/sub-accounts", { name: "again", client_id: `selftest-${tag}` });
      check("sub-account client_id is idempotent", saAgain.ok && saAgain.v?.id === sa.v.id, saAgain);
      const inner = await actAs(full, `selftest-${tag}`);
      const sib = await call(inner, "POST", "/inboxes", { username: `selftest-sa-${tag}` });
      if (sib.ok) made.inboxes.push(sib.v.id);
      const { data: sibRow } = sib.ok ? await db.from("inboxes").select("team_id").eq("id", sib.v.id).single() : { data: null };
      check("acting inside a sub-account", sib.ok && sibRow?.team_id === sa.v.id, sib);
      const outer = await call(full, "GET", "/inboxes");
      check("sub-account kept apart from the parent", outer.ok && !(outer.v?.data || []).some((x: Any) => x.id === sib.v?.id), outer.v?.data?.length);
      const nested = await call(inner, "POST", "/sub-accounts", { name: "nested" });
      check("no sub-accounts inside a sub-account", !nested.ok && nested.status === 403, nested);
      const closed = await call(full, "PATCH", `/sub-accounts/selftest-${tag}`, { status: "closed" });
      let refused = "";
      try { await actAs(full, `selftest-${tag}`); } catch (e) { refused = (e as Any)?.name; }
      check("closed sub-account refuses requests", closed.ok && closed.v?.status === "closed" && refused === "account_closed", { closed: closed.v?.status, refused });
    }
    const samlOn = await ssoAvailable();
    check("SAML single sign-on is switched on in Supabase Auth", samlOn.ok, samlOn.message);
    // AI on received mail: label rules, search by meaning, extraction
    const badRules = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { label_rules: [{ label: "" }] });
    check("invalid label rule refused", !badRules.ok && badRules.status === 422, badRules);
    const rules = await call(full, "PATCH", `/inboxes/${a.v?.id}`, { label_rules: [{ label: "Refunds", when: "the sender asks for money back" }] });
    check("label rules saved", rules.ok && rules.v?.label_rules?.[0]?.label === "Refunds", rules);
    const { data: em } = await db.from("email_embeddings").select("email_id").eq("team_id", teamId).order("created_at", { ascending: false }).limit(1);
    if (em?.length) {
      const { data: m } = await db.from("emails").select("id,subject,thread_id").eq("id", em[0].email_id).single();
      const found = await call(full, "GET", `/inbox/search?q=${encodeURIComponent(m?.subject || "hello")}&limit=5`);
      check("search by meaning finds the conversation", found.ok && (found.v?.data || []).some((x: Any) => x.id === m?.thread_id), found.ok ? found.v?.data?.map((x: Any) => [x.subject, x.match?.score]) : found);
      const ex = await call(full, "POST", `/emails/${m?.id}/extract`, { fields: { topic: "What the email is about, in a few words", sender_name: "The sender's name" } });
      check("extract data from an email", ex.ok && typeof ex.v?.data === "object" && "topic" in (ex.v?.data || {}), ex);
      // A key limited to another inbox can't see this email (it isn't in its inbox).
      const exScoped = await call(inboxCtx, "POST", `/emails/${m?.id}/extract`, { fields: { topic: "x" } });
      check("extraction respects key scope", !exScoped.ok && exScoped.status === 404, exScoped);
    } else check("search by meaning (no embedded mail yet)", false, "no embeddings");
    // IMAP endpoints on an inbox with mail
    // An inbox with mail for the IMAP and network checks: this run's inbox b, sent one email first (cleaned up after).
    let withMail: Any = null;
    if (bAddr) {
      const seed = await call(full, "POST", "/emails", { from: "Delivrie Test <hello@delivrie.io>", to: bAddr, subject: `selftest seed ${tag}`, text: "Mail for the IMAP checks." });
      for (let i = 0; seed.ok && i < 20 && !withMail; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const { data: got } = await db.from("emails").select("id").eq("team_id", teamId).eq("direction", "inbound").eq("subject", `selftest seed ${tag}`).limit(1);
        if (got?.length) withMail = { address: bAddr };
      }
      check("mail reaches a new agent inbox", !!withMail, seed);
      await new Promise((r) => setTimeout(r, 2500)); // let the inbox step thread it
    }
    if (withMail) {
      const folders = await call(full, "GET", `/imap/folders?inbox=${encodeURIComponent(withMail.address)}`);
      const inboxF = folders.v?.data?.find((f: Any) => f.name === "INBOX");
      check("imap folders", folders.ok && inboxF?.messages > 0, folders);
      const msgs = await call(full, "GET", `/imap/messages?inbox=${encodeURIComponent(withMail.address)}&folder=INBOX`);
      const first = msgs.v?.data?.[0];
      check("imap messages", msgs.ok && !!first?.uid, msgs.v?.data?.length);
      if (first) {
        const raw = await call(full, "GET", `/imap/raw?inbox=${encodeURIComponent(withMail.address)}&ids=${first.id}`);
        const r1 = raw.v?.data?.[0]?.raw || "";
        const raw2 = await call(full, "GET", `/imap/raw?inbox=${encodeURIComponent(withMail.address)}&ids=${first.id}`);
        check("imap raw message", /\r\nSubject: /.test(r1) && /Message-ID: </i.test(r1), r1.slice(0, 200));
        check("imap raw is stable", r1 === raw2.v?.data?.[0]?.raw);
        const fl = await call(full, "POST", "/imap/flags", { inbox: withMail.address, ids: [first.id], add: ["\\Flagged"] });
        const fl2 = await call(full, "POST", "/imap/flags", { inbox: withMail.address, ids: [first.id], remove: ["\\Flagged"] });
        check("imap flags", fl.ok && fl.v?.data?.[0]?.flags?.includes("\\Flagged") && fl2.ok && !fl2.v?.data?.[0]?.flags?.includes("\\Flagged"), [fl, fl2]);
      }
      const otherInbox = await call(podCtx, "GET", `/imap/folders?inbox=${encodeURIComponent(withMail.address)}`); // the pod key only has inbox a
      check("imap respects key scope", !otherInbox.ok && otherInbox.status === 404, otherInbox);
    }
    // ---- over the network, with a key that exists only inside this run
    if (withMail) {
      const secret = "dlv_" + randomToken(24);
      const { data: rb } = await db.from("inboxes").select("id,address,receive_rules").eq("team_id", teamId).eq("address", bAddr).single();
      const { data: lk } = await db.from("api_keys").insert({ team_id: teamId, name: `selftest live ${tag}`, prefix: secret.slice(0, 8), key_hash: await sha256(secret), permission: "full" }).select("id").single();
      made.keys.push(lk.id);
      // WebSocket: connect with the key as a subprotocol (the browser way), wait for ready, then see a new event arrive.
      const wsResult = await new Promise<string>((resolve) => {
        const host = new URL(Deno.env.get("SUPABASE_URL") || "https://hnjejflinvaoxbduxeiu.supabase.co").host;
        const ws = new WebSocket(`wss://${host}/functions/v1/delivrie/events/live?events=pod.created`, ["delivrie", secret]);
        const done = (r: string) => { try { ws.close(); } catch { /* closed */ } resolve(r); };
        const timer = setTimeout(() => done("timeout"), 20000);
        ws.onmessage = async (m) => {
          const msg = JSON.parse(String(m.data));
          if (msg.type === "ready") { const r = await call(full, "POST", "/pods", { name: `Selftest ws ${tag}` }); if (r.ok) made.pods.push(r.v.id); }
          if (msg.type === "event" && msg.event === "pod.created") { clearTimeout(timer); done("event"); }
          if (msg.type === "error") { clearTimeout(timer); done("error " + msg.message); }
        };
        ws.onerror = () => { clearTimeout(timer); done("socket error"); };
      });
      check("websocket streams events", wsResult === "event", wsResult);
      // A small line-based client for IMAP and SMTP over TLS.
      const talk = async (hostname: string, port: number, steps: [string | null, RegExp][]) => {
        const conn = await Deno.connectTls({ hostname, port });
        const dec = new TextDecoder(), enc = new TextEncoder(); let buf = "";
        const readUntil = async (re: RegExp) => { const t0 = Date.now(); while (!re.test(buf)) { if (Date.now() - t0 > 15000) throw new Error(`timeout waiting for ${re} in ${buf.slice(-300)}`); const b = new Uint8Array(16384); const n = await conn.read(b); if (n === null) throw new Error("closed: " + buf.slice(-300)); buf += dec.decode(b.subarray(0, n)); } const out = buf; buf = ""; return out; };
        const log: string[] = [];
        try { for (const [send, expect] of steps) { if (send !== null) await conn.write(enc.encode(send + "\r\n")); log.push(await readUntil(expect)); } }
        finally { try { conn.close(); } catch { /* closed */ } }
        return log;
      };
      try {
        const imap = await talk("imap.delivrie.io", 993, [
          [null, /^\* OK/m], [`a1 LOGIN ${rb.address} ${secret}`, /^a1 (OK|NO|BAD).*$/m], ["a2 SELECT INBOX", /^a2 (OK|NO|BAD).*$/m],
          ["a3 UID FETCH 1:* (UID FLAGS BODY.PEEK[HEADER.FIELDS (SUBJECT)])", /^a3 (OK|NO|BAD).*$/m], ["a4 LOGOUT", /^a4 OK/m]]);
        check("imap login over TLS", /^a1 OK/m.test(imap[1]), imap[1]);
        check("imap select and fetch", /EXISTS/.test(imap[2]) && /FETCH \(UID \d+/.test(imap[3]) && /Subject:/i.test(imap[3]), imap.slice(2, 4).join("|").slice(0, 300));
        const badImap = await talk("imap.delivrie.io", 993, [[null, /^\* OK/m], [`b1 LOGIN ${rb.address} dlv_wrongwrongwrong`, /^b1 (OK|NO|BAD).*$/m]]);
        check("imap refuses a wrong key", /^b1 NO/m.test(badImap[1]), badImap[1]);
      } catch (e) { check("imap over TLS", false, String(e)); }
      try {
        const plain = btoa(`\u0000${rb.address}\u0000${secret}`);
        const smtp = await talk("smtp.delivrie.io", 465, [
          [null, /^220 /m], ["EHLO selftest.delivrie.io", /^250 [^\r\n]*\r?\n/m], [`AUTH PLAIN ${plain}`, /^(235|5\d\d)/m],
          [`MAIL FROM:<${rb.address}>`, /^(250|5\d\d)/m], ["RCPT TO:<delivered@test.delivrie.io>", /^(250|5\d\d)/m], ["DATA", /^354/m],
          [`From: Research bot <${rb.address}>\r\nTo: delivered@test.delivrie.io\r\nSubject: selftest smtp ${tag}\r\n\r\nSent over SMTP from an agent address.\r\n.`, /^(250|4\d\d|5\d\d)/m],
          ["QUIT", /^221/m]]);
        check("smtp send from an agent address", /^235/m.test(smtp[2]) && /^250/m.test(smtp[6]), smtp.slice(2).join("|").slice(0, 300));
      } catch (e) { check("smtp over TLS", false, String(e)); }
      // Receive list: block a sender, mail from it lands in Spam. Deactivated inbox: mail to it isn't delivered.
      const prevRules = rb.receive_rules || {};
      await db.from("inboxes").update({ receive_rules: { allow: [], block: ["hello@delivrie.io"] } }).eq("id", rb.id);
      const deadAddr = a.v?.address;
      if (deadAddr) await call(full, "PATCH", `/inboxes/${a.v.id}`, { status: "deactivated", send_rules: null });
      const subj = `selftest receive ${tag}`;
      const s1 = await call(full, "POST", "/emails", { from: "Delivrie Test <hello@delivrie.io>", to: rb.address, subject: subj, text: "blocked sender test" });
      const s2 = deadAddr ? await call(full, "POST", "/emails", { from: "Delivrie Test <hello@delivrie.io>", to: deadAddr, subject: subj + " dead", text: "deactivated inbox test" }) : null;
      let thread: Any = null, threadId: string | null = null, deadArrived = false;
      for (let i = 0; i < 25 && !threadId; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const { data: got } = await db.from("emails").select("thread_id").eq("team_id", teamId).eq("direction", "inbound").eq("subject", subj).limit(1);
        threadId = got?.[0]?.thread_id || null;
      }
      await new Promise((r) => setTimeout(r, 4000)); // the inbox step runs just after the email is stored
      if (threadId) { const { data: t } = await db.from("inbox_threads").select("status").eq("id", threadId).single(); thread = t; }
      const { data: dead } = await db.from("emails").select("id").eq("direction", "inbound").eq("subject", subj + " dead").limit(1);
      deadArrived = !!dead?.length;
      await db.from("inboxes").update({ receive_rules: prevRules }).eq("id", rb.id);
      check("receive list sends blocked mail to Spam", s1.ok && thread?.status === "spam", { sent: s1.ok, thread });
      if (s2) check("deactivated inbox doesn't receive", s2.ok && !deadArrived, { sent: s2.ok, deadArrived });
    }
  } catch (e) {
    check("selftest crashed", false, String((e as Any)?.stack || e));
  } finally {
    // Remove what this run made, including the test conversations, so nothing is left in the Inbox.
    const { data: addrs } = made.inboxes.length ? await db.from("inboxes").select("address").in("id", made.inboxes) : { data: [] };
    const mailboxes = (addrs || []).map((x: Any) => x.address);
    if (mailboxes.length) {
      const { data: th } = await db.from("inbox_threads").select("id").eq("team_id", teamId).in("mailbox", mailboxes);
      const ids = (th || []).map((x: Any) => x.id);
      if (ids.length) { await db.from("emails").delete().in("thread_id", ids); await db.from("inbox_threads").delete().in("id", ids); }
    }
    for (const id of made.inboxes) await db.from("inboxes").delete().eq("id", id);
    for (const id of made.keys) await db.from("api_keys").delete().eq("id", id);
    for (const id of made.pods) await db.from("pods").delete().eq("id", id);
    for (const id of made.subs) { await db.from("api_keys").delete().eq("team_id", id); await db.from("teams").delete().eq("id", id).eq("parent_team_id", teamId); }
  }
  return { ok: results.every((r) => r.ok), passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok), results: results.map((r) => `${r.ok ? "PASS" : "FAIL"} ${r.check}`) };
}

// What an inbox or pod API key may call. The inbox routes filter everything to its inboxes; sending checks the
// address; /pods shows only its own pod; /events/live streams only its inboxes' events.
const INBOX_KEY_ROUTES: [string, RegExp][] = [
  ["*", /^\/inboxes(\/[^/]+(\/agent-runs)?)?$/], ["*", /^\/inbox\//], ["POST", /^\/emails(\/batch)?$/],
  ["GET", /^\/emails\/(?!received$|batch$)[^/]+$/], ["POST", /^\/emails\/[^/]+\/extract$/], ["GET", /^\/pods(\/[^/]+)?$/], ["*", /^\/imap\//], ["GET", /^\/events\/live$/],
];
async function dispatch(req: Request, c: Ctx, method: string, path: string, body: Any, url: URL) {
  for (const [m, re, keys, h] of routes) {
    if (m !== method) continue;
    const match = path.match(re);
    if (!match) continue;
    const params = Object.fromEntries(keys.map((k, i) => [k, match[i + 1]]));
    // A staff mail sign-in (mail.delivrie.io) only reads and answers its own mail.
    if (c.apiKey?.mail_session) {
      if (!MAIL_SESSION_ROUTES.some(([mm, r]) => (mm === "*" || mm === method) && r.test(path)) && !(method === "POST" && path === "/emails")) throw new HttpError(403, "restricted_api_key", "Mail sign-ins can only read and send this mailbox's mail.");
    } else if (c.inboxScope && !INBOX_KEY_ROUTES.some(([mm, r]) => (mm === "*" || mm === method) && r.test(path))) {
      throw new HttpError(403, "restricted_api_key", c.podId ? "This API key is limited to one pod. It can use /inboxes, /inbox/*, its pod, and send or read emails from its inboxes' addresses." : "This API key is limited to one inbox. It can use /inboxes, /inbox/*, and send or read emails from its address.");
    }
    if (c.scopes && !scopeAllows(c.scopes, method, path)) { waitUntil(agentBlocked(c, method, path, "Not in the app’s approved scopes")); throw new HttpError(403, "insufficient_scope", `This connected app wasn't given access to ${method} ${path}. Reconnect it and approve the ${method === "GET" ? "read" : path.startsWith("/emails") ? "send" : "manage"} scope.`); }
    const logged = c.via === "api" || /^\/(domains|emails|api-keys|broadcasts\/[^/]+\/send)/.test(path) && method !== "GET";
    // Each call gets its own copy of the context: an MCP session runs many calls on one, and what a handler notes for
    // the audit log (an undo snapshot) belongs only to its own call.
    const cc: Ctx = { ...c };
    if (cc.viewOnly && method !== "GET" && !/^\/(dashboard\/(screen|messages)|admin\/view-as$)/.test(path)) throw new HttpError(403, "view_only", "You're viewing this workspace as Delivrie staff. It's read-only: nothing can be changed or sent.");
    // Scam content bans the account before the handler runs (abuse_guard.ts).
    if (!cc.viewOnly) await guardContent(cc, method, path, body);
    try {
      const out = await h(req, cc, params, url, body);
      if (logged) waitUntil(logRequest(cc, path, method, 200, body, out));
      waitUntil(audit(cc, method, path, body, out));
      return out;
    } catch (e) {
      if (logged && e instanceof HttpError) waitUntil(logRequest(c, path, method, e.status, body, { statusCode: e.status, name: e.name, message: e.message }));
      if (e instanceof HttpError && e.status === 403 && (c.app || c.apiKey) && method !== "GET") waitUntil(agentBlocked(c, method, path, e.message));
      throw e;
    }
  }
  throw new HttpError(404, "not_found", `No route for ${method} ${path}`);
}
