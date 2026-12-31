// Staff mail (mail.delivrie.io): the web mail app. It began as Delivrie's own staff mail (and Surce's); company
// mailboxes (mailboxes.ts, beta) let any team give its people mailboxes here too, at mail.delivrie.io/<slug>.
//
// A mailbox is an inbox in Delivrie's own team (name@delivrie.io) with a password that an admin sets
// (Admin → Staff mail). Signing in at mail.delivrie.io checks the password and creates a sign-in session: an API key
// limited to that one inbox and marked mail_session, hidden from the API keys page and expiring after 30 days. The
// app then uses the ordinary inbox routes (threads, replies, drafts, search) plus the /staff-mail routes below
// (sent mail, one email with its attachments, sending with reply headers, password and signature).
import { type Any, bad, db, emailOnly, forbidden, HttpError, notFound, randomToken, rateHit, sha256 } from "./util.ts";
import { EMAIL_RE } from "./mime.ts";
import { attachmentLinks } from "./attachments.ts";
import { sendBrand } from "./support.ts";
import { button, p, renderEmail, small } from "../_shared/brand-email.ts";

// deno-lint-ignore no-explicit-any
type Route = (method: string, path: string, h: (req: Request, c: Any, p: Record<string, string>, url: URL, body: Any) => Promise<any>) => void;
interface Deps {
  sendEmails: (c: Any, bodies: Any[], idem: string | null) => Promise<{ id: string; status?: string }[]>;
  dash: (h: Any) => Any;
  staffOnly: (c: Any) => Promise<void>;
  /** Throws when a customer company is at its plan's mailbox limit (mailboxes.ts). */
  checkMailboxLimit?: (teamId: string) => Promise<void>;
}

/** The domain Delivrie's own staff mailboxes live on. */
export const STAFF_MAIL_DOMAIN = (Deno.env.get("STAFF_MAIL_DOMAIN") || "delivrie.io").toLowerCase();
/** Each organisation with mailboxes in Delivrie Mail: its domain, the app's name for it, and its sign-in page on
 *  mail.delivrie.io (Delivrie at /, Surce at /surce). All their domains are in Delivrie's own team. */
export const MAIL_ORGS = [
  { slug: "delivrie", domain: STAFF_MAIL_DOMAIN, name: "Delivrie Mail", path: "" },
  { slug: "surce", domain: "surce.co", name: "Surce Mail", path: "/surce" },
];
/** An organisation in Delivrie Mail. The fixed ones above live in Delivrie's own team; a customer's company
 *  (mail_orgs, beta) carries its own team and domain. */
export interface MailOrg { slug: string; domain: string; name: string; path: string; team_id?: string; domain_id?: string; custom?: boolean }
const domainOf = (address: string) => String(address || "").split("@").pop()!.toLowerCase();
/** A customer's company row as a MailOrg: "Acme" signs in at mail.delivrie.io/acme as "Acme Mail". */
export const customOrg = (r: Any): MailOrg => ({ slug: r.slug, domain: r.domain, name: `${r.name} Mail`, path: `/${r.slug}`, team_id: r.team_id, domain_id: r.domain_id, custom: true });
const fixedByDomain = (d: string) => MAIL_ORGS.find((o) => o.domain === d) || null;
/** The organisation an address belongs to: a fixed one, a customer's company, or Delivrie's when nothing matches. */
export async function orgFor(address: string): Promise<MailOrg> {
  const d = domainOf(address);
  const fixed = fixedByDomain(d);
  if (fixed) return fixed;
  const { data } = await db.from("mail_orgs").select("*").eq("domain", d).maybeSingle();
  return data ? customOrg(data) : MAIL_ORGS[0];
}
/** The organisation behind a sign-in page slug, or null. */
export async function orgFromSlug(slug: unknown): Promise<MailOrg | null> {
  const v = String(slug || "").toLowerCase().trim();
  if (!v) return null;
  const fixed = MAIL_ORGS.find((o) => o.slug === v);
  if (fixed) return fixed;
  if (!/^[a-z0-9-]{3,40}$/.test(v)) return null;
  const { data } = await db.from("mail_orgs").select("*").eq("slug", v).maybeSingle();
  return data ? customOrg(data) : null;
}
const orgByDomain = (d: unknown) => fixedByDomain(String(d || "").toLowerCase().replace(/^@/, ""));
const signInUrl = (o: MailOrg) => `mail.delivrie.io${o.path}`;
const SESSION_DAYS = 30;
const ITERATIONS = 150_000;
const enc = new TextEncoder();
const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// ------------------------------------------------------------------ passwords
async function derive(pw: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}
/** pbkdf2$<iterations>$<salt>$<hash>, all base64. */
export async function hashPassword(pw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await derive(pw, salt, ITERATIONS))}`;
}
export async function checkPassword(pw: string, stored: string | null) {
  const [kind, it, salt, hash] = String(stored || "").split("$");
  if (kind !== "pbkdf2" || !it || !salt || !hash) { await derive(pw, new Uint8Array(16), ITERATIONS); return false; }
  const got = await derive(pw, unb64(salt), Number(it)), want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0; for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
/** Why a new password isn't good enough, or null. */
export function passwordProblem(pw: unknown): string | null {
  const s = String(pw ?? "");
  if (s.length < 10) return "Use at least 10 characters for the password";
  if (s.length > 200) return "Use at most 200 characters for the password";
  if (/^(.)\1+$/.test(s) || /^(password|1234567890|qwertyuiop)/i.test(s)) return "Choose a password that's harder to guess";
  return null;
}

// ------------------------------------------------------------------ sessions
async function newSession(mb: Any, userAgent: string) {
  const token = "dlv_" + randomToken(24);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
  const device = /iphone|ipad/i.test(userAgent) ? "iPhone" : /android/i.test(userAgent) ? "Android" : /mac os/i.test(userAgent) ? "Mac" : /windows/i.test(userAgent) ? "Windows" : "browser";
  const { error } = await db.from("api_keys").insert({
    team_id: mb.team_id, name: `Mail sign-in: ${mb.address} (${device})`, prefix: token.slice(0, 8), key_hash: await sha256(token),
    permission: "full", inbox_id: mb.inbox_id, expires_at: expires, mail_session: true,
  });
  if (error) throw new HttpError(500, "internal_error", "Couldn't start the session. Try again.");
  return { token, expires_at: expires };
}
/** Ends a mailbox's sessions (all, or all but one): they stop working at once. Nothing is deleted. */
async function endSessions(inboxId: string, exceptKeyId: string | null = null) {
  const now = new Date().toISOString();
  let q = db.from("api_keys").update({ expires_at: now }).eq("inbox_id", inboxId).eq("mail_session", true).gt("expires_at", now);
  if (exceptKeyId) q = q.neq("id", exceptKeyId);
  await q;
}

// ------------------------------------------------------------------ setup links
const SETUP_HOURS = 72;
/** Emails a one-time link (valid 72 hours) that lets the person choose their password and sign in. */
export async function sendSetupLink(mb: Any, sendTo: string, by: string) {
  const to = emailOnly(String(sendTo || "")).toLowerCase();
  if (!EMAIL_RE.test(to)) throw bad("Enter the email address to send the setup link to");
  if (to === mb.address) throw bad(`Send it to an address they can already read: ${mb.address} has no login yet`);
  const token = randomToken(24);
  await db.from("staff_mailboxes").update({ setup_token_hash: await sha256(token), setup_expires_at: new Date(Date.now() + SETUP_HOURS * 3600e3).toISOString() }).eq("id", mb.id);
  const { data: i } = await db.from("inboxes").select("name,display_name").eq("id", mb.inbox_id).maybeSingle();
  const name = i?.display_name || i?.name || "";
  const o = await orgFor(mb.address);
  const link = `https://mail.delivrie.io${o.path}/setup/${token}`;
  const r = renderEmail({
    subject: `Set up your ${o.name} login: ${mb.address}`, preheader: `${by} gave you ${mb.address}. Choose a password to start.`, illustration: "envelope",
    headline: `Your ${o.name} login`,
    blocks: [p(`${name ? `Hi ${name.split(" ")[0]}, ` : ""}${by} set up ${mb.address} for you. Choose your password to start reading and sending mail.`), button("Choose your password", link), small(`The link works once and expires in ${SETUP_HOURS} hours. After that, sign in at ${signInUrl(o)} with ${mb.address}. If you weren't expecting this, ignore it.`)],
  });
  const ok = await sendBrand([to], r, "security");
  if (!ok) throw new HttpError(502, "send_failed", "Couldn't send the setup link. Try again.");
  return { sent_to: to, expires_at: new Date(Date.now() + SETUP_HOURS * 3600e3).toISOString() };
}

/** POST /staff-mail/login and /staff-mail/setup, before authentication. Returns null for any other path. */
export async function staffMailPublic(req: Request, path: string, ip: string | undefined) {
  // GET /staff-mail/org?slug=acme: what a company's sign-in page shows (its name and domain), before signing in.
  if (path === "/staff-mail/org") {
    const o = await orgFromSlug(new URL(req.url).searchParams.get("slug"));
    if (!o) throw notFound("Sign-in page");
    return { object: "mail_org", slug: o.slug, name: o.name, domain: o.domain, sign_in: signInUrl(o), custom: !!o.custom };
  }
  if (path === "/staff-mail/setup") {
    if (req.method !== "POST") throw new HttpError(405, "method_not_allowed", "Use POST");
    const b = await req.json().catch(() => ({}));
    if (!(await rateHit(`mail-setup-ip:${ip || "unknown"}`, 900, 20))) throw new HttpError(429, "too_many_attempts", "Too many tries. Wait 15 minutes and try again.");
    const token = String(b?.token || "");
    const { data: mb } = token.length >= 20 ? await db.from("staff_mailboxes").select("*").eq("setup_token_hash", await sha256(token)).maybeSingle() : { data: null };
    if (!mb || !mb.setup_expires_at || new Date(mb.setup_expires_at).getTime() < Date.now()) throw new HttpError(410, "link_expired", "This setup link has expired or was already used. Ask a mail admin for a new one.");
    if (mb.disabled_at) throw new HttpError(403, "mailbox_disabled", "This mailbox has been turned off. Ask a mail admin.");
    if (b?.check) return { address: mb.address, mailbox: await mailboxOut(mb) };
    const problem = passwordProblem(b?.password);
    if (problem) throw bad(problem);
    await db.from("staff_mailboxes").update({ password_hash: await hashPassword(String(b.password)), password_set_at: new Date().toISOString(), must_change: false, setup_token_hash: null, setup_expires_at: null, last_login_at: new Date().toISOString() }).eq("id", mb.id);
    await endSessions(mb.inbox_id);
    const s = await newSession(mb, req.headers.get("user-agent") || "");
    return { ...s, mailbox: { ...(await mailboxOut(mb)), must_change_password: false } };
  }
  if (path !== "/staff-mail/login") return null;
  if (req.method !== "POST") throw new HttpError(405, "method_not_allowed", "Use POST");
  const b = await req.json().catch(() => ({}));
  const address = String(b?.email || "").trim().toLowerCase();
  const pw = String(b?.password || "");
  if (!EMAIL_RE.test(address) || !pw) throw bad("Enter your email address and password");
  // Each organisation signs in on its own page: a surce.co address at mail.delivrie.io/surce, and so on.
  const page = (await orgFromSlug(b?.org)) || MAIL_ORGS[0];
  const own = await orgFor(address);
  if ((own.custom || fixedByDomain(domainOf(address))) && own.slug !== page.slug)
    throw new HttpError(400, "wrong_sign_in_page", `Sign in at ${signInUrl(own)} with ${address}.`);
  // 30 tries per network and 10 per mailbox every 15 minutes.
  if (!(await rateHit(`mail-login-ip:${ip || "unknown"}`, 900, 30)) || !(await rateHit(`mail-login:${address}`, 900, 10)))
    throw new HttpError(429, "too_many_attempts", "Too many sign-in attempts. Wait 15 minutes and try again.");
  const { data: mb } = await db.from("staff_mailboxes").select("*").eq("address", address).maybeSingle();
  const ok = await checkPassword(pw, mb?.password_hash || null);
  if (!mb || !ok) throw new HttpError(401, "invalid_login", "That email and password don't match. Ask a mail admin to reset your password if you've forgotten it.");
  if (mb.disabled_at) throw new HttpError(403, "mailbox_disabled", "This mailbox has been turned off. Ask a mail admin.");
  const s = await newSession(mb, req.headers.get("user-agent") || "");
  await db.from("staff_mailboxes").update({ last_login_at: new Date().toISOString() }).eq("id", mb.id);
  return { ...s, mailbox: await mailboxOut(mb) };
}

// ------------------------------------------------------------------ shapes
async function mailboxOut(mb: Any) {
  const { data: i } = await db.from("inboxes").select("name,display_name,signature_text").eq("id", mb.inbox_id).maybeSingle();
  const o = await orgFor(mb.address);
  return { object: "staff_mailbox", id: mb.id, address: mb.address, name: i?.display_name || i?.name || mb.address, signature: i?.signature_text || "", must_change_password: !!mb.must_change, is_admin: !!mb.is_admin, org: { slug: o.slug, name: o.name, domain: o.domain, sign_in: signInUrl(o) } };
}
/** The signed-in mailbox: only a mail session key gets one. */
async function me(c: Any) {
  if (!c.apiKey?.mail_session || !c.apiKey?.inbox_id) throw forbidden("Sign in at mail.delivrie.io to use this");
  const { data: mb } = await db.from("staff_mailboxes").select("*").eq("inbox_id", c.apiKey.inbox_id).maybeSingle();
  if (!mb) throw new HttpError(401, "invalid_api_key", "Session expired. Sign in again.");
  if (mb.disabled_at) throw new HttpError(401, "mailbox_disabled", "This mailbox has been turned off. Ask a mail admin.");
  return mb;
}
const textOf = (e: Any) => String(e.text || String(e.html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")).replace(/\s+/g, " ").trim();
/** An email this mailbox may see: received in its threads, or sent from its address. */
async function mine(mb: Any, id: string) {
  if (!isUuid(id)) throw notFound("Email");
  const { data: e } = await db.from("emails").select("*").eq("team_id", mb.team_id).eq("id", id).maybeSingle();
  if (!e) throw notFound("Email");
  if (e.direction === "inbound") {
    const { data: t } = e.thread_id ? await db.from("inbox_threads").select("inbox_id").eq("id", e.thread_id).maybeSingle() : { data: null };
    if (t?.inbox_id !== mb.inbox_id) throw notFound("Email");
  } else if (emailOnly(String(e.from || "")).toLowerCase() !== mb.address) throw notFound("Email");
  return e;
}
const addrList = (v: unknown, field: string) => {
  const list = (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? v.split(/[,;]/) : []).map((x) => String(x).trim()).filter(Boolean);
  for (const a of list) if (!EMAIL_RE.test(emailOnly(a))) throw bad(`${a} in ${field} isn't a valid email address`);
  return list.slice(0, 50);
};

// ------------------------------------------------------------------ accounts (also used by mailboxes.ts)
// Managed inside Delivrie Mail by mail admins (Accounts), by Delivrie platform admins (Admin → Staff mail), and by
// a company's own team in the dashboard (mailboxes.ts).
// Managed inside Delivrie Mail by mail admins (Accounts), and by Delivrie platform admins (Admin → Staff mail).
export const adminOut = async (rows: Any[]) => {
  const ids = rows.map((r) => r.inbox_id);
  const { data: ibs } = ids.length ? await db.from("inboxes").select("id,name,display_name").in("id", ids) : { data: [] };
  const now = new Date().toISOString();
  const { data: sess } = ids.length ? await db.from("api_keys").select("inbox_id").in("inbox_id", ids).eq("mail_session", true).gt("expires_at", now) : { data: [] };
  return rows.map((r) => {
    const i = (ibs || []).find((x: Any) => x.id === r.inbox_id);
    return { id: r.id, address: r.address, name: i?.display_name || i?.name || r.address, is_admin: !!r.is_admin, has_password: !!r.password_hash, must_change_password: r.must_change, disabled: !!r.disabled_at, forward_to: r.forward_to || [], last_login_at: r.last_login_at, signed_in_sessions: (sess || []).filter((s: Any) => s.inbox_id === r.inbox_id).length, created_at: r.created_at };
  });
};
// An organisation's domain must sit in Delivrie's own team (the team delivrie.io is in).
export const staffDomain = async (o: MailOrg) => {
  if (o.custom) {
    const { data } = await db.from("domains").select("id,team_id,name,status,receiving_enabled,receiving_subdomain").eq("id", o.domain_id).eq("team_id", o.team_id).maybeSingle();
    if (!data) throw new HttpError(409, "domain_missing", `${o.domain} isn't one of this team's domains any more. Add it back in Domains.`);
    return data;
  }
  const { data: home } = await db.from("domains").select("team_id").eq("name", STAFF_MAIL_DOMAIN).limit(1).maybeSingle();
  if (!home) throw new HttpError(503, "not_configured", `${STAFF_MAIL_DOMAIN} isn't set up as a domain`);
  const { data } = await db.from("domains").select("id,team_id,name,status,receiving_enabled,receiving_subdomain").eq("name", o.domain).eq("team_id", home.team_id).limit(1).maybeSingle();
  if (!data) throw new HttpError(503, "not_configured", `${o.domain} isn't set up as a domain in Delivrie's team`);
  return data;
};
export const listAccounts = async (o: MailOrg) => {
  const dom = await staffDomain(o);
  const { data } = await db.from("staff_mailboxes").select("*").eq("team_id", dom.team_id).ilike("address", `%@${o.domain}`).order("address");
  return { object: "list", org: { slug: o.slug, name: o.name, domain: o.domain, sign_in: signInUrl(o) }, orgs: (o.custom ? [o] : MAIL_ORGS).map((x) => ({ slug: x.slug, name: x.name, domain: x.domain })), domain: dom.name, domain_status: dom.status, receiving: dom.receiving_enabled ? (dom.receiving_subdomain ? `in.${dom.name} only (mail for @${dom.name} still goes elsewhere)` : "all mail") : "off", data: await adminOut(data || []) };
};
export const createAccount = async (b: Any, by: { userId?: string | null; mailboxId?: string | null }, o: MailOrg) => {
  const dom = await staffDomain(o);
  const local = String(b?.local || b?.address || "").trim().toLowerCase().replace(new RegExp(`@${o.domain.replace(/\./g, "\\.")}$`), "");
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(local)) throw bad("Use letters, numbers, dots, dashes or underscores for the address (before the @)");
  const address = `${local}@${dom.name}`;
  const name = String(b?.name || "").replace(/[\r\n<>"]/g, "").trim().slice(0, 80);
  if (!name) throw bad("Enter the person's name (or the mailbox's, like Support)");
  // No password: the mailbox only keeps and forwards mail until an admin sets one.
  const hasPw = b?.password !== undefined && b?.password !== null && b?.password !== "";
  const problem = hasPw ? passwordProblem(b.password) : null;
  if (problem) throw bad(problem);
  const forward = addrList(b?.forward_to, "Forward to").map((a) => emailOnly(a).toLowerCase()).filter((a) => a !== address);
  const { data: taken } = await db.from("staff_mailboxes").select("id").eq("address", address).maybeSingle();
  if (taken) throw new HttpError(409, "already_exists", `${address} already has a mailbox`);
  // Reuse an inbox that already has this address in Delivrie's team, else make one.
  let { data: ib } = await db.from("inboxes").select("id,team_id").eq("address", address).maybeSingle();
  if (ib && ib.team_id !== dom.team_id) throw new HttpError(409, "already_exists", `${address} is used by another workspace`);
  if (!ib) {
    const { data: made, error } = await db.from("inboxes").insert({ team_id: dom.team_id, domain_id: dom.id, address, is_mailbox: true, name, display_name: name, description: `${o.name} (${signInUrl(o)})`, created_by: by.userId || null }).select("id,team_id").single();
    if (error) throw bad(error.message);
    ib = made;
  } else await db.from("inboxes").update({ is_mailbox: true }).eq("id", ib.id);
  const { data: row, error } = await db.from("staff_mailboxes").insert({ team_id: dom.team_id, inbox_id: ib!.id, address, password_hash: hasPw ? await hashPassword(String(b.password)) : null, password_set_at: hasPw ? new Date().toISOString() : null, must_change: b?.must_change === true, forward_to: forward, is_admin: b?.is_admin === true, created_by: by.userId || null }).select("*").single();
  if (error) throw bad(error.message);
  const { data: full } = await db.from("domains").select("receiving_mode,receiving_addresses").eq("id", dom.id).single();
  if (full?.receiving_mode === "specific" && !(full.receiving_addresses || []).includes(address)) await db.from("domains").update({ receiving_addresses: [...(full.receiving_addresses || []), address] }).eq("id", dom.id);
  return (await adminOut([row]))[0];
};
export const updateAccount = async (id: string, b: Any, by: { mailboxId?: string | null; org?: MailOrg }) => {
  if (!isUuid(id)) throw notFound("Mailbox");
  const { data: mb } = await db.from("staff_mailboxes").select("*").eq("id", id).maybeSingle();
  if (!mb || (by.org && (await orgFor(mb.address)).slug !== by.org.slug)) throw notFound("Mailbox");
  const self = by.mailboxId === mb.id;
  // A mail admin can't lock themselves out: turning off their own mailbox or dropping their own admin access.
  if (self && (b?.disabled === true || b?.is_admin === false)) throw bad("You can't turn off your own mailbox or remove your own admin access. Ask another mail admin.");
  const patch: Any = {};
  if (b?.password !== undefined) {
    const problem = passwordProblem(b.password);
    if (problem) throw bad(problem);
    Object.assign(patch, { password_hash: await hashPassword(String(b.password)), password_set_at: new Date().toISOString(), must_change: b?.must_change === true });
  }
  if (typeof b?.disabled === "boolean") patch.disabled_at = b.disabled ? (mb.disabled_at || new Date().toISOString()) : null;
  if (typeof b?.is_admin === "boolean") patch.is_admin = b.is_admin;
  if (b?.forward_to !== undefined) patch.forward_to = addrList(b.forward_to, "Forward to").map((a) => emailOnly(a).toLowerCase()).filter((a) => a !== mb.address);
  if (b?.name !== undefined) {
    const n = String(b.name || "").replace(/[\r\n<>"]/g, "").trim().slice(0, 80);
    if (!n) throw bad("Enter a name");
    await db.from("inboxes").update({ name: n, display_name: n, updated_at: new Date().toISOString() }).eq("id", mb.inbox_id);
  }
  if (Object.keys(patch).length) await db.from("staff_mailboxes").update(patch).eq("id", mb.id);
  // A new password or a turned-off mailbox signs it out everywhere (yourself: everywhere else).
  if (patch.password_hash || patch.disabled_at) await endSessions(mb.inbox_id, self ? (b?._keyId || null) : null);
  const { data: row } = await db.from("staff_mailboxes").select("*").eq("id", mb.id).single();
  return (await adminOut([row]))[0];
};


// ------------------------------------------------------------------ routes
export function registerStaffMail(route: Route, d: Deps) {
  route("GET", "/staff-mail/me", async (_r, c) => {
    const mb = await me(c);
    const counts: Record<string, number> = {};
    await Promise.all(["open", "spam"].map(async (s) => {
      const { count } = await db.from("inbox_threads").select("id", { count: "exact", head: true }).eq("inbox_id", mb.inbox_id).eq("status", s).eq("unread", true);
      counts[s] = count || 0;
    }));
    return { ...(await mailboxOut(mb)), unread: counts };
  });
  route("PATCH", "/staff-mail/me", async (_r, c, _p, _u, b) => {
    const mb = await me(c);
    const patch: Any = {};
    if (b?.name !== undefined) { const n = String(b.name || "").replace(/[\r\n<>"]/g, "").trim().slice(0, 80); if (!n) throw bad("Enter your name"); patch.display_name = n; }
    if (b?.signature !== undefined) patch.signature_text = String(b.signature || "").slice(0, 1000) || null;
    if (!Object.keys(patch).length) throw bad("Nothing to change");
    await db.from("inboxes").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", mb.inbox_id);
    return await mailboxOut(mb);
  });
  route("POST", "/staff-mail/logout", async (_r, c) => {
    await me(c);
    await db.from("api_keys").update({ expires_at: new Date().toISOString() }).eq("id", c.apiKey.id);
    return { object: "staff_mailbox", signed_out: true };
  });
  route("POST", "/staff-mail/password", async (_r, c, _p, _u, b) => {
    const mb = await me(c);
    if (!(await checkPassword(String(b?.current || ""), mb.password_hash))) throw new HttpError(401, "invalid_login", "Your current password isn't right");
    const problem = passwordProblem(b?.new);
    if (problem) throw bad(problem);
    if (String(b.new) === String(b.current)) throw bad("Choose a password different from your current one");
    await db.from("staff_mailboxes").update({ password_hash: await hashPassword(String(b.new)), password_set_at: new Date().toISOString(), must_change: false }).eq("id", mb.id);
    await endSessions(mb.inbox_id, c.apiKey.id); // signed out everywhere else
    return { object: "staff_mailbox", password_changed: true };
  });
  // Sent mail: everything sent from this address, newest first (new emails and replies).
  route("GET", "/staff-mail/sent", async (_r, c, _p, url) => {
    const mb = await me(c);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 30, 1), 100);
    let q = db.from("emails").select("id,to,cc,subject,text,html,status,created_at,thread_id").eq("team_id", mb.team_id).eq("direction", "outbound")
      .ilike("from", `%${mb.address}%`).order("created_at", { ascending: false }).limit(limit);
    const before = url.searchParams.get("before");
    if (before && !isNaN(Date.parse(before))) q = q.lt("created_at", new Date(before).toISOString());
    const search = String(url.searchParams.get("q") || "").replace(/[,%()*\\:"]/g, " ").trim().slice(0, 100);
    if (search) q = q.or(`subject.ilike.%${search}%,text.ilike.%${search}%`);
    const { data } = await q;
    return { object: "list", data: (data || []).map((e: Any) => ({ id: e.id, to: e.to, cc: e.cc, subject: e.subject, snippet: textOf(e).slice(0, 160), status: e.status, thread_id: e.thread_id, created_at: e.created_at })) };
  });
  // One email in full (HTML included) with links to download its attachments.
  route("GET", "/staff-mail/emails/:id", async (_r, c, p) => {
    const mb = await me(c);
    const e = await mine(mb, p.id);
    return { object: "email", id: e.id, direction: e.direction, from: e.from, to: e.to, cc: e.cc, bcc: e.direction === "outbound" ? e.bcc : null, reply_to: e.reply_to, subject: e.subject, html: e.html, text: e.text, status: e.status, thread_id: e.thread_id, created_at: e.created_at, message_id: e.headers?.["message-id"] || null, screening: e.screening && e.screening.verdict !== "safe" ? { verdict: e.screening.verdict, reasons: e.screening.reasons || [] } : null, attachments: await attachmentLinks(e) };
  });
  // Send a new email, a reply or a forward from this mailbox. reply_to_email_id threads it with that email.
  route("POST", "/staff-mail/send", async (_r, c, _p, _u, b) => {
    const mb = await me(c);
    const to = addrList(b?.to, "To"), cc = addrList(b?.cc, "Cc"), bcc = addrList(b?.bcc, "Bcc");
    if (!to.length) throw bad("Add at least one recipient");
    const subject = String(b?.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const text = String(b?.text || "");
    if (!text.trim() && !b?.html) throw bad("Write a message");
    const headers: Record<string, string> = {};
    if (b?.reply_to_email_id) {
      const orig = await mine(mb, String(b.reply_to_email_id));
      const mid = orig.headers?.["message-id"];
      if (mid) { headers["In-Reply-To"] = mid; headers["References"] = [orig.headers?.references, mid].filter(Boolean).join(" ").trim(); }
    }
    const atts = Array.isArray(b?.attachments) ? b.attachments.slice(0, 20).map((a: Any) => ({ filename: String(a?.filename || "file").slice(0, 200), content: String(a?.content || ""), ...(a?.content_type ? { content_type: String(a.content_type) } : {}) })) : [];
    const html = b?.html ? String(b.html) : `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:14px;line-height:1.55;color:#1f1d1e;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>`;
    const [out] = await d.sendEmails(c, [{ from: mb.address, to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}), subject: subject || "(no subject)", text, html, headers, ...(atts.length ? { attachments: atts } : {}), tags: [{ name: "source", value: "staff_mail" }] }], null);
    return { object: "email", id: out.id, ...(out.status ? { status: out.status } : {}) };
  });

  // Mail admins, inside Delivrie Mail.
  const mailAdmin = async (c: Any) => { const mb = await me(c); if (!mb.is_admin) throw forbidden("Only mail admins can manage accounts"); return mb; };
  // A mail admin manages only their own organisation's mailboxes.
  // A company's mail admins add mailboxes too, within its plan's limit (mailboxes.ts checks it).
  route("GET", "/staff-mail/accounts", async (_r, c) => { const mb = await mailAdmin(c); return await listAccounts(await orgFor(mb.address)); });
  route("POST", "/staff-mail/accounts", async (_r, c, _p, _u, b) => { const mb = await mailAdmin(c); const o = await orgFor(mb.address); if (o.custom && d.checkMailboxLimit) await d.checkMailboxLimit(o.team_id!); return await createAccount(b, { mailboxId: mb.id }, o); });
  route("PATCH", "/staff-mail/accounts/:id", async (_r, c, p, _u, b) => { const mb = await mailAdmin(c); const o = await orgFor(mb.address); if (o.custom && b?.disabled === false && d.checkMailboxLimit) await d.checkMailboxLimit(o.team_id!); return await updateAccount(p.id, { ...b, _keyId: c.apiKey.id }, { mailboxId: mb.id, org: o }); });
  const inviteAccount = async (id: string, b: Any, by: string, org?: MailOrg) => {
    if (!isUuid(id)) throw notFound("Mailbox");
    const { data: mb } = await db.from("staff_mailboxes").select("*").eq("id", id).maybeSingle();
    if (!mb || (org && (await orgFor(mb.address)).slug !== org.slug)) throw notFound("Mailbox");
    if (mb.disabled_at) throw bad("Turn the mailbox back on first");
    return await sendSetupLink(mb, b?.send_to, by);
  };
  route("POST", "/staff-mail/accounts/:id/setup-link", async (_r, c, p, _u, b) => {
    const mb = await mailAdmin(c);
    const { data: i } = await db.from("inboxes").select("name,display_name").eq("id", mb.inbox_id).maybeSingle();
    return await inviteAccount(p.id, b, i?.display_name || i?.name || mb.address, await orgFor(mb.address));
  });
  // Delivrie platform admins (Admin → Staff mail): to name the first mail admins.
  route("POST", "/admin/staff-mail/:id/setup-link", d.dash(async (_r: Request, c: Any, p: Any, _u: URL, b: Any) => { await d.staffOnly(c); return await inviteAccount(p.id, b, "A Delivrie admin"); }));
  // ?org=surce (or "org" in the body) picks the organisation; Delivrie's by default.
  route("GET", "/admin/staff-mail", d.dash(async (_r: Request, c: Any, _p: Any, url: URL) => { await d.staffOnly(c); return await listAccounts((await orgFromSlug(url.searchParams.get("org"))) || MAIL_ORGS[0]); }));
  route("POST", "/admin/staff-mail", d.dash(async (_r: Request, c: Any, _p: Any, _u: URL, b: Any) => { await d.staffOnly(c); return await createAccount(b, { userId: c.userId }, (await orgFromSlug(b?.org)) || orgByDomain(b?.domain) || MAIL_ORGS[0]); }));
  route("PATCH", "/admin/staff-mail/:id", d.dash(async (_r: Request, c: Any, p: Any, _u: URL, b: Any) => { await d.staffOnly(c); return await updateAccount(p.id, b, {}); }));
}

/** Extra forwarding addresses for a staff mailbox (send.ts adds them to the domain's own). */
export async function staffForwards(teamId: string, rcpt: string): Promise<string[]> {
  const { data } = await db.from("staff_mailboxes").select("forward_to,disabled_at").eq("team_id", teamId).eq("address", emailOnly(rcpt).toLowerCase()).maybeSingle();
  return data?.forward_to || [];
}

/** What a mail session key may call: the inbox routes it needs, and nothing that changes the inbox's settings. */
export const MAIL_SESSION_ROUTES: [string, RegExp][] = [
  ["*", /^\/staff-mail\//], ["GET", /^\/inbox\/threads$/], ["GET", /^\/inbox\/threads\/[^/]+$/], ["PATCH", /^\/inbox\/threads\/[^/]+$/],
  ["POST", /^\/inbox\/threads\/[^/]+\/reply$/], ["GET", /^\/inbox\/search$/], ["GET", /^\/inbox\/labels$/], ["*", /^\/inbox\/drafts(\/[^/]+(\/send)?)?$/],
];
