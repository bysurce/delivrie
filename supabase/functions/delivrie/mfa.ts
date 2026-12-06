// Two-factor recovery: what someone does when they lose their authenticator app.
//
// 1. Recovery codes. Ten single-use codes, made when two-factor is turned on (and again on request, which voids the
//    old set). Only a keyed hash is stored. Signing in with one (after the password) removes the lost authenticator,
//    so the person is in and is asked to set up a new one; they and their teams' admins are emailed.
// 2. A reset, for someone with neither the app nor a code. They ask from the sign-in screen (after their password),
//    confirm from the account's email, then wait 72 hours. During the wait the account and its teams' admins are told
//    and anyone with the email can cancel. Delivrie staff can start the same 72-hour reset after checking who someone
//    is. When the wait ends the scheduler removes two-factor and says so.
// Tables: mfa_recovery_codes, mfa_resets (migration 20261206170000_mfa_recovery.sql).
import { type Any, APP_URL, bad, db, HttpError, hmacUrl, json, randomToken, rateHit, setting, windowLeft } from "./util.ts";
import { notify } from "./support.ts";

const CODES = 10;
const WAIT_H = 72;
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

/** A code as people see it: two groups of five, like k7m2q-x9pfd. */
function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(10));
  const s = [...b].map((n) => ALPHABET[n % ALPHABET.length]).join("");
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}
const norm = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");
async function codeHash(userId: string, code: string) {
  const key = (await setting("link_secret")) || "";
  if (!key) throw new HttpError(503, "temporarily_unavailable", "Recovery isn't available right now. Try again in a minute.");
  return hmacUrl(key, `mfa:${userId}:${norm(code)}`);
}
const tokenHash = async (t: string) => hmacUrl((await setting("link_secret")) || "x", `mfareset:${t}`);

async function verifiedFactors(userId: string) {
  const { data } = await db.auth.admin.mfa.listFactors({ userId });
  return (data?.factors || []).filter((f: Any) => f.status === "verified");
}
async function removeFactors(userId: string) {
  for (const f of await verifiedFactors(userId)) await db.auth.admin.mfa.deleteFactor({ id: f.id, userId });
  // Unverified leftovers (a setup someone abandoned) go too, so a new setup starts clean.
  const { data } = await db.auth.admin.mfa.listFactors({ userId });
  for (const f of (data?.factors || []) as Any[]) await db.auth.admin.mfa.deleteFactor({ id: f.id, userId }).catch(() => {});
  await db.from("mfa_recovery_codes").delete().eq("user_id", userId);
}

/** Admins of every team the person is in, other than the person. */
async function teamAdmins(userId: string) {
  const { data: mine } = await db.from("team_members").select("team_id").eq("user_id", userId);
  const ids = [...new Set((mine || []).map((m: Any) => m.team_id))];
  if (!ids.length) return [];
  const { data: admins } = await db.from("team_members").select("user_id").in("team_id", ids).eq("role", "admin").neq("user_id", userId);
  const out = new Set<string>();
  for (const a of admins || []) { const { data } = await db.auth.admin.getUserById(a.user_id); if (data?.user?.email) out.add(data.user.email); }
  return [...out];
}
async function emailOf(userId: string) {
  const { data } = await db.auth.admin.getUserById(userId);
  return data?.user?.email || "";
}
const when = (iso: string) => new Date(iso).toUTCString().replace(/:\d\d GMT$/, " UTC");

// ---------------------------------------------------------------- signed in (account routes)
/** /account/mfa/*: the signed-in person's own two-factor recovery. `aal` is the session's assurance level. */
export async function mfaAccountRoute(req: Request, path: string, user: Any, aal: string): Promise<Response | null> {
  if (!path.startsWith("/account/mfa")) return null;
  const uid = user.id as string;
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  if (req.method === "GET" && path === "/account/mfa") {
    const [{ count }, { data: reset }] = await Promise.all([
      db.from("mfa_recovery_codes").select("id", { count: "exact", head: true }).eq("user_id", uid).is("used_at", null),
      db.from("mfa_resets").select("status,effective_at,created_at").eq("user_id", uid).in("status", ["awaiting_email", "pending"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return json({ recovery_codes_left: count || 0, reset: reset || null });
  }

  // New codes (after turning two-factor on, or to replace a set). Needs a session that passed two-factor.
  if (req.method === "POST" && path === "/account/mfa/recovery-codes") {
    if (!(await verifiedFactors(uid)).length) throw bad("Turn on two-factor first");
    if (aal !== "aal2") throw new HttpError(401, "reauthentication_needed", "Sign in with your authenticator code first, then make new recovery codes");
    if (!(await rateHit(`mfacodes:${uid}`, 3600, 10))) throw new HttpError(429, "rate_limited", "Too many new sets of codes. Try again in an hour.", windowLeft(3600));
    const codes = Array.from({ length: CODES }, newCode);
    await db.from("mfa_recovery_codes").delete().eq("user_id", uid);
    const { error } = await db.from("mfa_recovery_codes").insert(await Promise.all(codes.map(async (c) => ({ user_id: uid, code_hash: await codeHash(uid, c) }))));
    if (error) throw new HttpError(500, "application_error", "Couldn't save your recovery codes. Try again.");
    if (user.email) await notify([user.email], "New two-factor recovery codes for your Delivrie account", "", `New recovery codes were made for ${user.email} on ${when(new Date().toISOString())}. Any codes you saved before no longer work.\n\nIf this wasn't you, change your password and contact support@delivrie.io.`, "security");
    return json({ codes });
  }

  // Sign in with a recovery code instead of the authenticator. The password was already checked (this session).
  if (req.method === "POST" && path === "/account/mfa/recover") {
    if (!(await rateHit(`mfarec:${uid}`, 900, 5))) throw new HttpError(429, "rate_limited", "Too many tries. Wait 15 minutes and try again.", windowLeft(900));
    const code = String(body?.code || "");
    if (norm(code).length !== 10) throw bad("Enter a recovery code: ten letters and numbers, like k7m2q-x9pfd");
    const { data: row } = await db.from("mfa_recovery_codes").select("id").eq("user_id", uid).eq("code_hash", await codeHash(uid, code)).is("used_at", null).maybeSingle();
    if (!row) throw new HttpError(401, "invalid_code", "That recovery code didn't work. Each code works once.");
    // Claim it atomically, so the same code can't be used twice at once.
    const { data: claimed } = await db.from("mfa_recovery_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id").maybeSingle();
    if (!claimed) throw new HttpError(401, "invalid_code", "That recovery code didn't work. Each code works once.");
    await removeFactors(uid);
    await db.from("mfa_resets").update({ status: "cancelled" }).eq("user_id", uid).in("status", ["awaiting_email", "pending"]);
    const text = `Someone signed in to ${user.email} with a two-factor recovery code on ${when(new Date().toISOString())}. The old authenticator app was removed from the account, so two-factor is off until a new one is set up.\n\nIf this wasn't you, change your password now and contact support@delivrie.io.`;
    if (user.email) await notify([user.email], "A recovery code was used on your Delivrie account", "", text, "security");
    const admins = await teamAdmins(uid);
    if (admins.length) await notify(admins, `${user.email} used a two-factor recovery code`, "", `${user.email}, a member of your Delivrie team, signed in with a recovery code and is setting up a new authenticator. If that's unexpected, check with them.`, "security");
    return json({ recovered: true });
  }

  // Found the phone again: cancel a waiting reset from the profile page (needs a session that passed two-factor).
  if (req.method === "POST" && path === "/account/mfa/reset/cancel") {
    if (aal !== "aal2") throw new HttpError(401, "reauthentication_needed", "Sign in with your authenticator code first");
    await db.from("mfa_resets").update({ status: "cancelled" }).eq("user_id", uid).in("status", ["awaiting_email", "pending"]);
    return json({ cancelled: true });
  }

  // "I don't have my codes either": start a reset. It only begins once confirmed from the account's email.
  if (req.method === "POST" && path === "/account/mfa/reset") {
    if (!(await verifiedFactors(uid)).length) throw bad("Two-factor isn't on for this account");
    if (!(await rateHit(`mfareset:${uid}`, 86400, 3))) throw new HttpError(429, "rate_limited", "You've asked for a reset a few times today. Check your email for the last link, or contact support@delivrie.io.", windowLeft(86400));
    const t = randomToken(24);
    await db.from("mfa_resets").update({ status: "cancelled" }).eq("user_id", uid).eq("status", "awaiting_email");
    await db.from("mfa_resets").insert({ user_id: uid, status: "awaiting_email", confirm_hash: await tokenHash(t) });
    if (user.email) await notify([user.email], "Confirm your two-factor reset", "", `You asked to remove two-factor from ${user.email} because you lost your authenticator app and your recovery codes.\n\nConfirm here: ${APP_URL}/mfa-reset?t=${t}\n\nFor your security, two-factor is removed ${WAIT_H} hours after you confirm. You'll get an email when it's done.\n\nIf you didn't ask for this, ignore this email: nothing changes unless the link is used.`, "security");
    return json({ emailed: true, to: user.email });
  }
  return null;
}

// ---------------------------------------------------------------- links in the emails (no sign-in)
/** POST /public/mfa-reset {t, action: "confirm" | "cancel"} */
export async function mfaResetPublic(req: Request, ip: string | undefined): Promise<Response> {
  if (ip && !(await rateHit(`mfalink:${ip}`, 3600, 30))) throw new HttpError(429, "rate_limited", "Too many tries. Wait a while and try again.", windowLeft(3600));
  const b = await req.json().catch(() => ({}));
  const t = String(b?.t || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) throw bad("This link isn't complete. Open it from the email again.");
  const h = await tokenHash(t);
  if (b?.action === "cancel") {
    const { data: r } = await db.from("mfa_resets").select("id,user_id,status").eq("cancel_hash", h).maybeSingle();
    if (!r) throw new HttpError(404, "not_found", "This link is no longer valid");
    if (r.status === "done") throw new HttpError(409, "already_done", "This reset already happened. Sign in and turn two-factor on again in your profile.");
    if (r.status !== "cancelled") await db.from("mfa_resets").update({ status: "cancelled" }).eq("id", r.id);
    const email = await emailOf(r.user_id);
    if (email) await notify([email], "Two-factor reset cancelled", "", `The two-factor reset for ${email} was cancelled. Two-factor stays on.\n\nIf you didn't ask for the reset, change your password: someone else knows it.`, "security");
    return json({ cancelled: true });
  }
  // Confirm: starts the 72-hour wait.
  const { data: r } = await db.from("mfa_resets").select("id,user_id,status,created_at").eq("confirm_hash", h).maybeSingle();
  if (!r || r.status === "cancelled") throw new HttpError(404, "not_found", "This link is no longer valid. Ask for a new one from the sign-in screen.");
  if (r.status !== "awaiting_email") return json({ status: r.status });
  if (Date.now() - new Date(r.created_at).getTime() > 24 * 3600e3) {
    await db.from("mfa_resets").update({ status: "cancelled" }).eq("id", r.id);
    throw new HttpError(410, "expired", "This link expired after 24 hours. Ask for a new one from the sign-in screen.");
  }
  return json(await startWait(r.id, r.user_id, "user"));
}

/** Starts the 72-hour wait for a reset and tells the person and their teams' admins. */
async function startWait(id: string, userId: string, by: string) {
  const cancel = randomToken(24);
  const effective = new Date(Date.now() + WAIT_H * 3600e3).toISOString();
  await db.from("mfa_resets").update({ status: "pending", confirmed_at: new Date().toISOString(), effective_at: effective, cancel_hash: await tokenHash(cancel), requested_by: by }).eq("id", id);
  const email = await emailOf(userId);
  const link = `${APP_URL}/mfa-reset?t=${cancel}&cancel=1`;
  if (email) await notify([email], "Two-factor will be removed from your account in 72 hours", "", `Two-factor will be removed from ${email} on ${when(effective)}${by === "user" ? ", as you asked" : ", after a request to Delivrie support"}. After that you can sign in with just your password and set up a new authenticator.\n\nIf you didn't ask for this, cancel it now and change your password: ${link}`, "security");
  const admins = await teamAdmins(userId);
  if (admins.length) await notify(admins, `Two-factor is being reset for ${email}`, "", `${email}, a member of your Delivrie team, lost their authenticator and asked to remove two-factor. It happens on ${when(effective)}.\n\nIf you don't think they asked for this, cancel it: ${link}`, "security");
  return { status: "pending", effective_at: effective };
}

// ---------------------------------------------------------------- Delivrie staff
/** Staff start (or cancel) the 72-hour reset for a person whose identity they checked. Platform admins only. */
export async function mfaStaffReset(staffId: string, userId: string, action: string) {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw bad("Pick a user");
  if (action === "cancel") {
    await db.from("mfa_resets").update({ status: "cancelled" }).eq("user_id", userId).in("status", ["awaiting_email", "pending"]);
    return { status: "cancelled" };
  }
  if (!(await verifiedFactors(userId)).length) throw bad("This person doesn't have two-factor on");
  const { data: open } = await db.from("mfa_resets").select("status,effective_at").eq("user_id", userId).eq("status", "pending").maybeSingle();
  if (open) return open;
  const { data: row } = await db.from("mfa_resets").insert({ user_id: userId, status: "awaiting_email", requested_by: `staff:${staffId}` }).select("id").single();
  return startWait(row.id, userId, `staff:${staffId}`);
}

/** Which people have a reset waiting (for the admin list). */
export async function mfaPendingResets(userIds: string[]) {
  if (!userIds.length) return {};
  const { data } = await db.from("mfa_resets").select("user_id,effective_at").in("user_id", userIds).eq("status", "pending");
  return Object.fromEntries((data || []).map((r: Any) => [r.user_id, r.effective_at]));
}

// ---------------------------------------------------------------- scheduler
/** Finishes resets whose 72 hours are up. */
export async function mfaResetCron() {
  const { data } = await db.from("mfa_resets").select("id,user_id").eq("status", "pending").lte("effective_at", new Date().toISOString()).limit(20);
  for (const r of data || []) {
    try {
      // Claim first, so two scheduler runs can't both act on it.
      const { data: claimed } = await db.from("mfa_resets").update({ status: "done", done_at: new Date().toISOString() }).eq("id", r.id).eq("status", "pending").select("id").maybeSingle();
      if (!claimed) continue;
      await removeFactors(r.user_id);
      const email = await emailOf(r.user_id);
      if (email) await notify([email], "Two-factor was removed from your Delivrie account", "", `Two-factor was removed from ${email}. Sign in with your password, then turn it on again in your profile: ${APP_URL}/profile\n\nIf you didn't ask for this, change your password now and contact support@delivrie.io.`, "security");
    } catch (e) { console.error("mfa reset", r.id, e); }
  }
}
