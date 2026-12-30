import { sb, state, loadTeams, setTeam, api, API_BASE, deviceId } from "../lib/sb.js";
import { esc, icon, toast, errToast } from "../lib/ui.js";
import { MARK, brandIcon } from "../lib/icons.js";
import { nextAfterAuth, takeNext, peekNext } from "../lib/intent.js";

/** Lets the API note where an email sign-up comes from; the sign-up is refused without it. Returns the error, if any. */
async function signupCheck(email: string): Promise<Error | null> {
  try {
    const res = await fetch(`${API_BASE}/public/signup-check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
    if (res.ok) return null;
    const body = await res.json().catch(() => ({}));
    return new Error(body.message || "Sign-up isn't available right now. Try again in a minute.");
  } catch { return new Error("Couldn't reach Delivrie. Check your connection and try again."); }
}

// Sign-in and sign-up screens in the website's look (Figma 1.3 · Sign up 748:101, 1.4 · Your goal 748:118): a centred
// column on the dark page with the warm horizon underneath.
function layout(root, inner, step = "") {
  root.innerHTML = `<div class="auth w-auth"><div class="w-auth-glow" aria-hidden="true"><i></i><b></b></div><main class="auth-body"><div class="auth-card">${inner}</div></main>
    ${step ? `<p class="w-auth-step">${step}</p>` : ""}</div>`;
  return root.querySelector(".auth-card");
}
const mark = `<a class="mark" href="/" data-native aria-label="Delivrie home">${MARK.replace('width="26" height="19"', 'width="36" height="27"')}</a>`;
function setBusy(btn, busy: boolean, label?: string) { btn.disabled = busy; btn.innerHTML = busy ? `<span class="spinner"></span>` : label; }
const pwField = (name, label, ph = "••••••••", hint = "") => `<div class="field"><label for="${name}">${label}</label><div class="input-wrap"><input class="input" id="${name}" name="${name}" type="password" placeholder="${ph}" autocomplete="${name === "password" ? "current-password" : "new-password"}" required><button type="button" class="ibtn trail" data-eye title="Show password">${icon("eye", 14)}</button></div>${hint}</div>`;
function bindEye(card) { card.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => { const i = b.parentElement.querySelector("input"); i.type = i.type === "password" ? "text" : "password"; b.innerHTML = icon(i.type === "password" ? "eye" : "eye-off", 14); })); }
async function oauth(provider) {
  localStorage.setItem("dlv_last_method", provider);
  const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo: `${location.origin}/confirm` } });
  if (error) errToast(new Error(error.message.includes("not enabled") ? `${provider === "github" ? "GitHub" : "Google"} sign-in isn't enabled yet. Use email and password.` : error.message));
}
function sso(last?: string) {
  const lu = (p) => last === p ? '<span class="last-used">Last used</span>' : "";
  return `<div class="sso"><button class="btn btn-white" style="position:relative" data-oauth="google">${brandIcon("google", 14)} Continue with Google${lu("google")}</button><button class="btn btn-secondary" style="position:relative" data-oauth="github">${brandIcon("github", 14)} Continue with GitHub${lu("github")}</button></div><div class="or">or</div>`;
}
function bindSso(card) { card.querySelectorAll("[data-oauth]").forEach((b) => b.addEventListener("click", () => oauth(b.dataset.oauth))); }

async function afterLogin(ctx) {
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") return ctx.navigate("/mfa");
  const { data } = await sb.auth.getSession();
  state.session = data.session; state.user = data.session?.user;
  await loadTeams();
  if (state.teams.length > 1 && !peekNext()) return ctx.navigate("/workspaces");
  ctx.navigate(nextAfterAuth());
}

export async function signup(ctx) {
  document.title = "Sign up to Delivrie";
  const card = layout(ctx.root, `${mark}<h1>Sign up to Delivrie</h1><p class="sub">Build and test free, no card. Send for real from $4 a month.</p>${sso()}
    <button type="button" class="btn btn-secondary btn-lg btn-block" data-email-open>${icon("mail", 14)} Continue with email</button>
    <form novalidate hidden><div class="field"><label for="email">Work email</label><input class="input" id="email" name="email" type="email" placeholder="you@company.com" autocomplete="email" required value="${esc(ctx.query.email || "")}"></div>
    ${pwField("password_new", "Password", "••••••••", '<div class="hint">At least 10 characters.</div>')}
    <button class="btn btn-primary btn-lg btn-block" type="submit">Create account</button></form>
    <p class="alt">Have an account? <a href="/login${location.search}">Sign in</a></p>
    <p class="legal">By signing up, you agree to our <a href="/terms" data-native>Terms of Service</a> and <a href="/privacy" data-native>Privacy Policy</a>.</p>`);
  card.querySelector("[data-email-open]").addEventListener("click", (e) => {
    // Figma 1.2 · Email: the same card becomes "Create your account".
    const f = card.querySelector("form"); f.hidden = false; (e.currentTarget as HTMLElement).remove();
    card.querySelector("h1").textContent = "Create your account";
    card.querySelectorAll(".sub, .sso, .or, .alt").forEach((x) => x.remove());
    card.querySelector(".legal").innerHTML = `By continuing you agree to the <a href="/terms" data-native>Terms</a> and <a href="/privacy" data-native>Privacy Policy</a>.`;
    card.querySelector("#email").focus();
  });
  bindEye(card); bindSso(card);
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = card.querySelector("#email").value.trim(), password = card.querySelector("#password_new").value;
    if (password.length < 10) return toast("Use at least 10 characters for your password", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    const refused = await signupCheck(email);
    if (refused) { setBusy(btn, false, "Create account"); return errToast(refused); }
    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { device_id: deviceId() } } });
    setBusy(btn, false, "Create account");
    // An email that already has an account comes back with no identities (or "already registered"): say so plainly
    // and offer sign-in with the email filled in, instead of pretending a code was sent.
    if ((error && /already (registered|exists)/i.test(error.message)) || (!error && data.user && !data.user.identities?.length)) {
      card.querySelector("[data-exists]")?.remove();
      const box = document.createElement("div"); box.className = "banner warn"; box.dataset.exists = ""; box.style.marginTop = "12px";
      box.className = "banner warn acct-exists";
      box.innerHTML = `${icon("alert", 14)}<span>There’s already a Delivrie account for <b>${esc(email)}</b>. <a href="/login?email=${encodeURIComponent(email)}${location.search ? "&" + location.search.slice(1) : ""}">Sign in instead</a> or <a href="/reset?email=${encodeURIComponent(email)}">reset your password</a>.</span>`;
      card.querySelector("form").appendChild(box);
      return;
    }
    if (error) return errToast(error);
    localStorage.setItem("dlv_last_method", "email");
    if (data.session) return afterLogin(ctx); // email confirmation disabled
    ctx.navigate(`/verify?type=signup&email=${encodeURIComponent(email)}`);
  });
}

// Six code boxes (Figma 1.3 Verify email, 2.2 Two-factor, 2.3 Wrong code). Typing moves along, paste fills them all,
// and the last digit submits.
function otpBoxes(n = 6) { return `<div class="otp" role="group" aria-label="Code">${Array.from({ length: n }, (_, i) => `<input inputmode="numeric" pattern="[0-9]*" data-i="${i}" aria-label="Digit ${i + 1}"${i === 0 ? ' autocomplete="one-time-code"' : ""}>`).join("")}</div>`; }
function bindOtp(card, done: (code: string) => void) {
  const ins = [...card.querySelectorAll(".otp input")] as HTMLInputElement[];
  ins[0].focus();
  const wrap = card.querySelector(".otp");
  ins.forEach((inp, i) => {
    inp.addEventListener("input", () => {
      wrap.classList.remove("bad"); card.querySelector("[data-err]")?.setAttribute("hidden", "");
      const v = inp.value.replace(/\D/g, "");
      if (v.length > 1) { v.slice(0, ins.length - i).split("").forEach((c, n) => ins[i + n].value = c); } else inp.value = v;
      const next = ins.find((x) => !x.value); (next || ins[ins.length - 1]).focus();
      if (ins.every((x) => x.value)) done(ins.map((x) => x.value).join(""));
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !inp.value && ins[i - 1]) { ins[i - 1].value = ""; ins[i - 1].focus(); } });
    inp.addEventListener("paste", (e) => { const t = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, ins.length); if (t.length === ins.length) { e.preventDefault(); t.split("").forEach((c, n) => ins[n].value = c); done(t); } });
  });
  return {
    code: () => ins.map((x) => x.value).join(""),
    fail: (msg: string) => { wrap.classList.add("bad"); const er = card.querySelector("[data-err]"); if (er) { er.textContent = msg; er.removeAttribute("hidden"); } ins[ins.length - 1].focus(); ins[ins.length - 1].select(); },
    clear: () => { ins.forEach((x) => x.value = ""); ins[0].focus(); },
  };
}

// One screen for every emailed code: sign-up confirmation, sign-in code and password reset.
// Emailed codes are 6 digits (Supabase Auth → Email → "Email OTP length"). Keep this in step with that setting.
const CODE_FLOWS = {
  signup: { title: "Check your email", resend: (email) => sb.auth.resend({ type: "signup", email }) },
  email: { title: "Check your email", resend: (email) => sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }) },
  recovery: { title: "Check your inbox", resend: (email) => sb.auth.resetPasswordForEmail(email) },
};
export async function verify(ctx) {
  const email = ctx.query.email || "";
  const type = CODE_FLOWS[ctx.query.type] ? ctx.query.type : "signup";
  const flow = CODE_FLOWS[type];
  document.title = "Enter your code · Delivrie";
  // Figma 1.3 · Verify email and 3.2 · Check inbox
  const card = layout(ctx.root, `${mark}<h1>${flow.title}</h1><p class="sub">${type === "recovery" ? `If ${esc(email)} has an account, a 6-digit code is on its way. It works for 10 minutes.` : `We sent a 6-digit code to ${esc(email)}.`}</p>
    ${otpBoxes()}<p class="err-line" data-err hidden></p>
    <p class="sub left center">No email? <a href="#" data-resend></a></p>`);
  const rs = card.querySelector("[data-resend]") as HTMLAnchorElement;
  let left = 0, tick = null;
  const countdown = (s: number) => {
    left = s; clearInterval(tick);
    const paint = () => { rs.textContent = left > 0 ? `Resend in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Resend"; rs.classList.toggle("off", left > 0); };
    paint(); tick = setInterval(() => { if (!rs.isConnected) return clearInterval(tick); left--; paint(); if (left <= 0) clearInterval(tick); }, 1000);
  };
  countdown(60);
  let busy = false;
  const otp = bindOtp(card, async (token) => {
    if (busy) return; busy = true;
    const { data, error } = await sb.auth.verifyOtp({ email, token, type });
    busy = false;
    if (error) return otp.fail(/expired/i.test(error.message) ? "That code has expired. Ask for a new one." : "That code didn’t work. Check it and try again.");
    state.session = data.session; state.user = data.session?.user;
    localStorage.setItem("dlv_last_method", "email");
    if (type === "recovery") return ctx.navigate("/reset/new", { replace: true });
    if (type === "signup") {
      const inv = localStorage.getItem("dlv_invite");
      if (inv) { localStorage.removeItem("dlv_invite"); const { data: tid } = await sb.rpc("accept_invite", { invite_token: inv }); await loadTeams(); if (tid) { setTeam(tid); return ctx.navigate("/welcome?joined=1", { replace: true }); } }
      await loadTeams();
      const go = nextAfterAuth("/onboarding");
      if (state.team) toast("Account confirmed. Welcome to Delivrie");
      return ctx.navigate(go === "/new-team" ? "/new-team?welcome=1" : go);
    }
    afterLogin(ctx);
  });
  rs.addEventListener("click", async (e) => {
    e.preventDefault();
    if (left > 0) return;
    const { error } = await flow.resend(email);
    if (error) return errToast(/rate|seconds/i.test(error.message) ? new Error("Wait a minute before asking for another code.") : error);
    toast("New code sent"); otp.clear(); countdown(60);
  });
}

// Two ways in:
// - A link from one of Delivrie's emails (today, the team invite): /confirm?token_hash=…&type=…. Nothing happens until the
//   person clicks, because email security scanners open links before people do and would use up the one-time link.
// - Back from Google, GitHub or SSO with ?code= (PKCE) or #access_token. They've just signed in, so there's nothing to
//   confirm: detectSessionInUrl finishes the exchange and we carry on. (The router still asks for a two-factor code if needed.)
export async function confirm(ctx) {
  const tokenHash = ctx.query.token_hash, type = ctx.query.type;
  const fromEmail = !!(tokenHash && type);
  const invite = type === "invite";
  document.title = invite ? "Join your team on Delivrie" : fromEmail ? "Confirm your account" : "Signing in";
  const card = layout(ctx.root, `${mark}<h1>${invite ? "Join your team" : fromEmail ? "Confirm your account" : "Signing you in"}</h1>
    <p class="sub" data-msg>${invite ? "You’ve been invited to a Delivrie workspace. Accept to join it and finish setting up your account." : fromEmail ? "Click below to confirm your email address and finish setting up your workspace." : "One moment…"}</p>
    <button class="btn btn-primary btn-lg btn-block" data-go ${fromEmail ? "" : "hidden"}>${invite ? "Accept invite" : "Confirm account"}</button>
    <p class="legal">Trouble ${invite ? "joining" : "signing in"}? Email <a class="y" href="mailto:support@delivrie.io">support@delivrie.io</a></p>`);
  const msg = card.querySelector("[data-msg]"), btn = card.querySelector("[data-go]") as HTMLButtonElement;
  const expired = "This link is invalid or has expired. Log in or request a new link.";
  const failed = (text: string) => {
    card.querySelector("h1").textContent = text === expired ? "This link has expired" : invite ? "Couldn’t accept the invite" : "Couldn’t sign you in";
    msg.textContent = text;
    btn.hidden = false; btn.disabled = false; btn.textContent = "Back to log in";
    btn.onclick = () => ctx.navigate("/login");
  };
  const finish = async (session) => {
    state.session = session; state.user = session.user;
    // accept a pending invite carried through sign-up
    const inv = localStorage.getItem("dlv_invite");
    if (inv) { localStorage.removeItem("dlv_invite"); const { data: tid } = await sb.rpc("accept_invite", { invite_token: inv }); await loadTeams(); if (tid) { setTeam(tid); return ctx.navigate("/welcome?joined=1", { replace: true }); } }
    await loadTeams();
    const go = nextAfterAuth("/onboarding");
    if (state.team && fromEmail) toast(invite ? `You’ve joined ${state.team.name || "the team"}` : "Account confirmed. Welcome to Delivrie");
    ctx.navigate(go === "/new-team" ? "/new-team?welcome=1" : go, { replace: true });
  };

  const linkError = ctx.query.error_description || new URLSearchParams(location.hash.slice(1)).get("error_description");
  if (linkError) return failed(linkError);

  if (fromEmail) {
    btn.onclick = async () => {
      setBusy(btn, true);
      const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) return failed(/expired|invalid/i.test(error.message) ? expired : error.message);
      history.replaceState(null, "", "/confirm"); // the link is used up now
      if (type === "email_change") { toast("Email address updated"); return ctx.navigate("/profile", { replace: true }); }
      const session = data.session || (await sb.auth.getSession()).data.session;
      if (!session) return failed(expired);
      await finish(session);
    };
    return;
  }

  // Back from a sign-in provider: wait briefly for the session exchange, then carry on.
  let session = null;
  for (let i = 0; i < 20 && !session; i++) { session = (await sb.auth.getSession()).data.session; if (!session) await new Promise((r) => setTimeout(r, 250)); }
  if (!session) return failed("We couldn’t finish signing you in. Try again from the log-in page.");
  await finish(session);
}

export async function login(ctx) {
  document.title = "Log in · Delivrie";
  const last = localStorage.getItem("dlv_last_method");
  // Figma 2.1 · Sign in: Google and SSO, then email and password. GitHub stays for people who signed up with it.
  const lu = (p) => last === p ? '<span class="last-used">Last used</span>' : "";
  const social = `<div class="sso"><button class="btn btn-white" style="position:relative" data-oauth="google">${brandIcon("google", 14)} Continue with Google${lu("google")}</button>${last === "github" ? `<button class="btn btn-secondary" style="position:relative" data-oauth="github">${brandIcon("github", 14)} Continue with GitHub${lu("github")}</button>` : ""}<button class="btn btn-secondary" style="position:relative" data-sso>${icon("lock", 13)} Continue with SSO</button></div>`;
  const card = layout(ctx.root, `${mark}<h1>Sign in to Delivrie</h1>${social}
    <form novalidate style="position:relative">${last === "email" ? '<span class="last-used" style="top:-8px">Last used</span>' : ""}<div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" placeholder="you@company.com" autocomplete="email" required value="${esc(ctx.query.email || "")}"></div>
    <div class="field"><label for="password" class="label">Password</label><div class="input-wrap"><input class="input" id="password" type="password" placeholder="••••••••" autocomplete="current-password"><button type="button" class="ibtn trail" data-eye>${icon("eye", 14)}</button></div><a href="/reset" class="forgot">Forgot password?</a></div>
    <button class="btn btn-primary btn-lg btn-block" type="submit">Sign in</button></form>
    <p class="sub left">New here? <a href="/signup${location.search}">Create an account</a> · <a href="#" data-code>Email me a code</a></p>
    <p class="legal">By signing in, you agree to our <a href="/terms" data-native>Terms of Service</a> and <a href="/privacy" data-native>Privacy Policy</a>.</p>`);
  bindEye(card); bindSso(card);
  if (ctx.query.deleted) toast("Your account has been deleted");
  card.querySelector("[data-code]").addEventListener("click", async (e) => {
    e.preventDefault();
    const email = card.querySelector("#email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { card.querySelector("#email").focus(); return toast("Enter your email first", "err"); }
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) return errToast(/signups not allowed|not found/i.test(error.message) ? new Error("No account uses that email. Sign up instead.") : error);
    ctx.navigate(`/verify?type=email&email=${encodeURIComponent(email)}`);
  });
  // Single sign-on (Figma 9.9): teams with SAML set up sign in through their identity provider.
  const ssoFor = async (email) => { const { data } = await sb.rpc("sso_for_email", { p_email: email }); return data?.[0] || null; };
  const startSso = async (domain) => {
    localStorage.setItem("dlv_last_method", "sso");
    const { data, error } = await sb.auth.signInWithSSO({ domain, options: { redirectTo: `${location.origin}/confirm` } });
    if (error) return errToast(error);
    location.href = data.url;
  };
  card.querySelector("[data-sso]").addEventListener("click", async (e) => {
    e.preventDefault();
    const email = card.querySelector("#email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { card.querySelector("#email").focus(); return toast("Enter your work email first", "err"); }
    const s = await ssoFor(email);
    if (!s) return toast(`Single sign-on isn’t set up for ${email.split("@")[1]}. Log in with your password.`, "info", 5000);
    startSso(s.domain);
  });
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    const enforced = await ssoFor(card.querySelector("#email").value.trim()).catch(() => null);
    if (enforced?.enforce) { setBusy(btn, false, "Log in"); toast(`${enforced.domain} requires single sign-on. Taking you to your identity provider.`, "info"); return startSso(enforced.domain); }
    const { error } = await sb.auth.signInWithPassword({ email: card.querySelector("#email").value.trim(), password: card.querySelector("#password").value });
    setBusy(btn, false, "Log in");
    // A banned or stopped account can't sign in; send them to the review request form instead of a dead end.
    if (error && /banned/i.test(error.message)) return ctx.navigate(`/review?email=${encodeURIComponent(card.querySelector("#email").value.trim())}`);
    if (error && /confirm/i.test(error.message)) {
      const email = card.querySelector("#email").value.trim();
      await sb.auth.resend({ type: "signup", email });
      toast("Confirm your email first. We sent you a new code.", "info");
      return ctx.navigate(`/verify?type=signup&email=${encodeURIComponent(email)}`);
    }
    if (error) { card.querySelector("#password").classList.add("error"); return toast("Invalid email or password. Try again or reset it.", "err"); }
    localStorage.setItem("dlv_last_method", "email");
    afterLogin(ctx);
  });
}

export async function mfa(ctx) {
  document.title = "Enter your 2FA code · Delivrie";
  // Figma 2.2 · Two-factor and 2.3 · Wrong code
  const card = layout(ctx.root, `${mark}<h1>Enter your 2FA code</h1><p class="sub">Open your authenticator app.</p>
    ${otpBoxes()}<p class="err-line" data-err hidden></p>
    <button class="btn btn-primary btn-lg btn-block" data-go>Verify</button>
    <p class="sub left center">Lost your phone? <a href="#" data-rec>Use a recovery code</a></p>`);
  const btn = card.querySelector("[data-go]");
  const otp = bindOtp(card, () => go());
  async function go() {
    const code = otp.code();
    if (code.length !== 6) return otp.fail("Enter all six digits.");
    setBusy(btn, true);
    const { data: f } = await sb.auth.mfa.listFactors();
    const factors = (f?.totp || []).filter((x) => x.status === "verified");
    if (!factors.length) { setBusy(btn, false, "Verify"); return afterLogin(ctx); }
    // With more than one authenticator, the code can come from any of them.
    let ok = false;
    for (const factor of factors) if (!(await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code })).error) { ok = true; break; }
    setBusy(btn, false, "Verify");
    if (!ok) return otp.fail("That code didn’t work. Codes change every 30 seconds.");
    afterLogin(ctx);
  }
  btn.addEventListener("click", go);
  card.querySelector("[data-rec]").addEventListener("click", (e) => { e.preventDefault(); recoveryCode(ctx); });
}

// Lost the authenticator: sign in with a recovery code (the password was already checked), or, with no codes either,
// ask for a reset (confirmed from the account's email, then 72 hours' wait). See supabase/functions/delivrie/mfa.ts.
function recoveryCode(ctx) {
  document.title = "Use a recovery code · Delivrie";
  const card = layout(ctx.root, `${mark}<h1>Use a recovery code</h1><p class="sub">Enter one of the recovery codes you saved when you turned on two-factor. Each code works once.</p>
    <div class="field"><input class="input" data-code autocomplete="one-time-code" autocapitalize="off" spellcheck="false" placeholder="k7m2q-x9pfd" style="font-family:var(--mono);text-align:center;font-size:calc(16px + var(--fs-up, 0px))"></div>
    <p class="err-line" data-err hidden></p>
    <button class="btn btn-primary btn-lg btn-block" data-go>Sign in</button>
    <p class="sub left center"><a href="#" data-back>Use my authenticator</a> · <a href="#" data-noc>I don’t have my codes</a></p>`);
  const input = (card.querySelector("[data-code]") as HTMLInputElement), err = (card.querySelector("[data-err]") as HTMLElement), btn = (card.querySelector("[data-go]") as HTMLButtonElement);
  const fail = (m: string) => { err.textContent = m; err.hidden = false; };
  input.focus();
  const go = async () => {
    err.hidden = true;
    if (input.value.replace(/[^a-z0-9]/gi, "").length !== 10) return fail("Recovery codes have ten letters and numbers, like k7m2q-x9pfd.");
    setBusy(btn, true);
    try {
      await api("POST", "/account/mfa/recover", { code: input.value });
      await sb.auth.refreshSession();
      toast("Signed in. Your old authenticator was removed: set up a new one now.", "info", 6000);
      ctx.navigate("/profile?mfa=required#security", { replace: true });
    } catch (e) { setBusy(btn, false, "Sign in"); fail((e as Error).message); }
  };
  btn.addEventListener("click", go);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  card.querySelector("[data-back]").addEventListener("click", (e) => { e.preventDefault(); ctx.navigate("/mfa", { replace: true }); });
  card.querySelector("[data-noc]").addEventListener("click", (e) => { e.preventDefault(); resetRequest(ctx); });
}

function resetRequest(ctx) {
  document.title = "Reset two-factor · Delivrie";
  const card = layout(ctx.root, `${mark}<h1>Reset two-factor</h1><p class="sub">Lost your authenticator and your recovery codes? We can remove two-factor from your account.</p>
    <ol class="sub left" style="padding-left:18px;margin:4px 0 14px;display:grid;gap:6px"><li>We email you a link. Open it to confirm.</li><li>For your security, two-factor is removed 72 hours later. We tell you and your team admins, and anyone with access to your email can cancel.</li><li>Then sign in with your password and set up a new authenticator.</li></ol>
    <p class="err-line" data-err hidden></p>
    <button class="btn btn-primary btn-lg btn-block" data-go>Email me the link</button>
    <p class="sub left center"><a href="#" data-back>Back</a></p>`);
  const btn = (card.querySelector("[data-go]") as HTMLButtonElement), err = (card.querySelector("[data-err]") as HTMLElement);
  btn.addEventListener("click", async () => {
    setBusy(btn, true);
    try {
      const r = await api("POST", "/account/mfa/reset");
      layout(ctx.root, `${mark}<h1>Check your email</h1><p class="sub">We sent a link to ${esc(r.to || "your email")}. Open it within 24 hours to start the 72-hour wait.</p><a class="btn btn-secondary btn-lg btn-block" href="/login" data-out>Back to sign in</a>`);
      ctx.root.querySelector("[data-out]")?.addEventListener("click", async (e) => { e.preventDefault(); await sb.auth.signOut(); location.href = "/login"; });
    } catch (e) { setBusy(btn, false, "Email me the link"); err.textContent = (e as Error).message; err.hidden = false; }
  });
  card.querySelector("[data-back]").addEventListener("click", (e) => { e.preventDefault(); recoveryCode(ctx); });
}

// The links in the reset emails: /mfa-reset?t=… confirms (starts the 72 hours), &cancel=1 cancels. No sign-in needed.
export async function mfaReset(ctx) {
  const cancel = ctx.query.cancel === "1";
  document.title = `${cancel ? "Cancel" : "Confirm"} two-factor reset · Delivrie`;
  const card = layout(ctx.root, `${mark}<h1>${cancel ? "Cancel the two-factor reset?" : "Confirm the two-factor reset"}</h1>
    <p class="sub">${cancel ? "Two-factor stays on, and nothing changes on the account." : "Two-factor will be removed from your account 72 hours from now. You and your team admins get an email, with a link to cancel."}</p>
    <p class="err-line" data-err hidden></p>
    <button class="btn ${cancel ? "btn-danger" : "btn-primary"} btn-lg btn-block" data-go>${cancel ? "Cancel the reset" : "Confirm the reset"}</button>`);
  const btn = (card.querySelector("[data-go]") as HTMLButtonElement), err = (card.querySelector("[data-err]") as HTMLElement);
  btn.addEventListener("click", async () => {
    setBusy(btn, true);
    try {
      const res = await fetch(`${API_BASE}/public/mfa-reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: ctx.query.t || "", action: cancel ? "cancel" : "confirm" }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message || "That didn’t work. Open the link from the email again.");
      layout(ctx.root, `${mark}<h1>${cancel ? "Reset cancelled" : "Reset confirmed"}</h1><p class="sub">${cancel ? "Two-factor stays on. If you didn’t ask for the reset, change your password: someone else knows it." : `Two-factor will be removed on ${esc(new Date(j.effective_at || Date.now() + 72 * 3600e3).toLocaleString())}. We’ll email you when it’s done.`}</p><a class="btn btn-secondary btn-lg btn-block" href="/login">Go to sign in</a>`);
    } catch (e) { setBusy(btn, false, cancel ? "Cancel the reset" : "Confirm the reset"); err.textContent = (e as Error).message; err.hidden = false; }
  });
}

// Figma 2.4 · Pick workspace: shown after sign-in when the account belongs to more than one.
export async function pickTeam(ctx) {
  document.title = "Pick a workspace · Delivrie";
  if (!state.teams.length) await loadTeams();
  if (state.teams.length < 2) return ctx.navigate(state.teams.length ? "/emails" : "/new-team", { replace: true });
  const ids = state.teams.map((t) => t.id);
  const { data: mem } = await sb.from("team_members").select("team_id").in("team_id", ids);
  const count = (id) => (mem || []).filter((m) => m.team_id === id).length;
  const roleName = (r) => r ? r[0].toUpperCase() + r.slice(1) : "Member";
  const card = layout(ctx.root, `${mark}<h1>Pick a workspace</h1><p class="sub">You’re a member of ${state.teams.length}.</p>
    <div class="ws-pick">${state.teams.map((t, i) => `<button class="ws-row" data-team="${t.id}"><span class="ws-av${i === 0 ? " y" : ""}">${t.avatar_url ? `<img src="${esc(t.avatar_url)}" alt="">` : esc((t.name || "?")[0].toUpperCase())}</span><span class="ws-t"><b>${esc(t.name)}</b><small>${roleName(t.role)} · ${count(t.id) || 1} member${count(t.id) === 1 ? "" : "s"}</small></span>${icon("chevron-right", 14)}</button>`).join("")}</div>`);
  card.querySelectorAll("[data-team]").forEach((b: HTMLElement) => b.addEventListener("click", () => { setTeam(b.dataset.team); ctx.navigate(takeNext() || "/emails"); }));
}

export async function reset(ctx) {
  document.title = "Reset your password · Delivrie";
  // Figma 3.1 · Forgot password. The email carries a 6-digit code (see supabase/templates/recovery.html).
  const card = layout(ctx.root, `${mark}<h1>Reset your password</h1><p class="sub">We’ll email you a code.</p>
    <form novalidate><div class="field"><label for="email">Email</label><input class="input" id="email" type="email" placeholder="you@company.com" autocomplete="email" value="${esc(ctx.query.email || "")}"></div>
    <button class="btn btn-primary btn-lg btn-block" type="submit">Send reset code</button></form><p class="sub left">Remembered it? <a href="/login">Sign in</a></p>`);
  card.querySelector("#email").focus();
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = card.querySelector("#email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { card.querySelector("#email").classList.add("error"); return toast("Enter the email on your account", "err"); }
    const btn = e.target.querySelector("button"); setBusy(btn, true);
    const { error } = await sb.auth.resetPasswordForEmail(email);
    setBusy(btn, false, "Send reset code");
    if (error) return errToast(error);
    ctx.navigate(`/verify?type=recovery&email=${encodeURIComponent(email)}`);
  });
}

// 0–4: length, mixed case, digits, symbols.
function strength(pw: string) {
  if (!pw) return 0;
  let s = pw.length >= 10 ? 1 : 0;
  if (s && /[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (s && /\d/.test(pw)) s++;
  if (s && (/[^A-Za-z0-9]/.test(pw) || pw.length >= 16)) s++;
  return s;
}
const STRENGTH = ["Too short", "Weak", "Fair", "Good", "Strong"];

export async function resetNew(ctx) {
  document.title = "Set a new password · Delivrie";
  if (ctx.query.token_hash && ctx.query.type === "recovery") {
    const { error } = await sb.auth.verifyOtp({ token_hash: ctx.query.token_hash, type: "recovery" });
    history.replaceState(null, "", "/reset/new");
    if (error) { toast("This reset link is invalid or has expired. Request a new one.", "err", 6000); return ctx.navigate("/reset", { replace: true }); }
  }
  // Figma 3.3 · New password
  const card = layout(ctx.root, `${mark}<h1>Set a new password</h1>
    <form novalidate>${pwField("pw1", "New password")}<div class="pw-meter" data-meter><i></i><i></i><i></i><i></i></div><div class="pw-label" data-label></div>
    ${pwField("pw2", "Confirm")}
    <label class="chk-row"><input type="checkbox" data-others checked> Sign out of other devices</label>
    <button class="btn btn-primary btn-lg btn-block" type="submit" disabled>Save password</button></form>`);
  bindEye(card);
  const p1 = card.querySelector("#pw1"), p2 = card.querySelector("#pw2"), btn = card.querySelector("button[type=submit]");
  const meter = card.querySelector("[data-meter]"), label = card.querySelector("[data-label]");
  const check = () => {
    const s = strength(p1.value);
    meter.dataset.s = String(s);
    label.textContent = p1.value ? STRENGTH[s] : ""; label.dataset.s = String(s);
    p2.classList.toggle("error", !!p2.value && p1.value !== p2.value);
    btn.disabled = !(p1.value.length >= 10 && p1.value === p2.value);
  };
  p1.addEventListener("input", check); p2.addEventListener("input", check);
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault(); setBusy(btn, true);
    const others = (card.querySelector("[data-others]") as HTMLInputElement).checked;
    const { error } = await sb.auth.updateUser({ password: p1.value });
    if (error) { setBusy(btn, false, "Save password"); return errToast(error); }
    if (others) await sb.auth.signOut({ scope: "others" }).catch(() => {});
    api("POST", "/account/password-changed").catch(() => {});
    const { data } = await sb.auth.getSession();
    state.session = data.session; state.user = data.session?.user;
    await loadTeams().catch(() => {});
    // Figma 3.4 · Done
    const done = layout(ctx.root, `${mark}<h1>Password changed</h1><p class="sub">${others ? "You’ve been signed out everywhere else." : "Use it next time you sign in."}</p>
      <div class="ok-note">${icon("check", 13)} We emailed ${esc(state.user?.email || "you")} to confirm the change.</div>
      <button class="btn btn-primary btn-lg btn-block" data-go>Continue${state.team ? ` to ${esc(state.team.name)}` : ""}</button>`);
    done.querySelector("[data-go]").addEventListener("click", () => afterLogin(ctx));
  });
}

const GOALS = [["send", "send", "Send transactional email"], ["broadcasts", "users", "Send broadcasts and newsletters"], ["agents", "sparkle", "Give my AI agents email"],
  ["inbox", "inbox", "Receive and reply to email"], ["automations", "zap", "Run automations"]];
// Where each first goal leads once the team exists.
const GOAL_NEXT = { agents: "/docs/quickstart-claude-code", broadcasts: "/broadcasts", inbox: "/domains", automations: "/automations" };
const ROLES = ["Developer", "Founder", "Product", "Marketing", "Support", "Other"];
const STACKS = ["Next.js", "Node.js", "Python", "Ruby on Rails", "PHP / Laravel", "Go", "Other"];
const VOLUMES = ["Under 10k", "10k – 100k", "100k – 1M", "Over 1M"];
const sel = (id, label, opts, val?) => `<div class="field"><label for="${id}">${label}</label><select class="input" id="${id}">${opts.map((o) => `<option${o === val ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;

export async function newTeam(ctx) {
  let goals: string[] = [];
  try { goals = JSON.parse(localStorage.getItem("dlv_goals") || "[]"); } catch { /* none yet */ }
  const afterSetup = () => {
    const first = goals.find((k) => GOAL_NEXT[k]);
    return takeNext() || (first && !goals.includes("send") ? GOAL_NEXT[first] : "/onboarding");
  };

  // Figma 1.6 · About you (step 3 of 3), once the workspace exists.
  if (ctx.query.about && state.team) {
    document.title = "A bit about you · Delivrie";
    const m = state.user?.user_metadata || {};
    const card = layout(ctx.root, `${mark}<h1>A bit about you</h1><p class="sub">Helps us show the right examples.</p>
      <form novalidate>${sel("role", "Your role", ROLES, m.job_role)}${sel("stack", "Your stack", STACKS, m.stack)}${sel("vol", "Emails a month", VOLUMES, m.volume)}
      <button class="btn btn-primary btn-lg btn-block" type="submit">Finish</button></form>`, "Step 3 of 3");
    card.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = (id) => (card.querySelector("#" + id) as HTMLSelectElement).value;
      const stack = v("stack");
      sb.auth.updateUser({ data: { job_role: v("role"), stack, volume: v("vol") } }).catch(() => {});
      // Show the matching SDK first on Get started.
      const lang = { "Python": "Python", "Ruby on Rails": "Ruby", "PHP / Laravel": "PHP", "Go": "Go" }[stack] || "Node.js";
      try { localStorage.setItem("dlv_lang", lang); } catch { /* ignore */ }
      ctx.navigate(afterSetup());
    });
    return;
  }

  // Figma 1.4 · Your goal (step 1 of 3)
  if (!ctx.query.team && !goals.length) {
    document.title = "What do you want to do first? · Delivrie";
    const g = layout(ctx.root, `${mark}<h1>What do you want to do first?</h1><p class="sub">Pick all that apply. We’ll set things up for you.</p>
      <div class="goals" role="group" aria-label="Goals">${GOALS.map(([k, ic, t]) => `<button type="button" class="goal" aria-pressed="false" data-goal="${k}">${icon(ic, 15)}<span>${t}</span><span class="grow"></span><span class="tick">${icon("check", 14)}</span></button>`).join("")}</div>
      <button class="btn btn-primary btn-lg btn-block" data-go>Continue</button>`, "Step 1 of 3");
    g.querySelectorAll("[data-goal]").forEach((b) => b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"))));
    g.querySelector("[data-go]").addEventListener("click", () => {
      const picked = [...g.querySelectorAll('[data-goal][aria-pressed="true"]')].map((b) => (b as HTMLElement).dataset.goal);
      try { localStorage.setItem("dlv_goals", JSON.stringify(picked.length ? picked : ["send"])); } catch { /* ignore */ }
      sb.auth.updateUser({ data: { goals: picked } }).catch(() => {});
      ctx.navigate("/new-team?team=1" + (ctx.query.welcome ? "&welcome=1" : ""), { replace: true });
    });
    return;
  }

  // Figma 1.5 · Workspace (step 2 of 3)
  document.title = "Name your workspace · Delivrie";
  let regions = [{ id: "eu-west-1", label: "Ireland (eu-west-1)" }];
  try { const r = await fetch("/api/public/regions").then((x) => x.json()); if (r?.data?.length) regions = r.data; } catch { /* keep default */ }
  const pretty = (r) => { const m = /^(.*) \((.*)\)$/.exec(r.label); return m ? `${m[1]} · ${m[2]}` : r.label; };
  const card = layout(ctx.root, `${mark}<h1>Name your workspace</h1><p class="sub">Usually your company or product.</p>
    <form novalidate><div class="field"><label for="tn">Workspace name</label><input class="input" id="tn" placeholder="Acme" autocomplete="organization"></div>
    <div class="field"><label for="rg">Region</label><select class="input" id="rg">${regions.map((r) => `<option value="${esc(r.id)}">${esc(pretty(r))}</option>`).join("")}</select><div class="hint">Where your data and sending live.</div></div>
    <button class="btn btn-primary btn-lg btn-block" type="submit">Continue</button></form>`, "Step 2 of 3");
  card.querySelector("#tn").focus();
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = card.querySelector("#tn").value.trim();
    if (!name) { card.querySelector("#tn").classList.add("error"); return toast("Name your workspace", "err"); }
    const btn = e.target.querySelector("button"); setBusy(btn, true);
    const { data, error } = await sb.rpc("create_team", { team_name: name });
    if (error) { setBusy(btn, false, "Continue"); return errToast(error); }
    sb.auth.updateUser({ data: { region: card.querySelector("#rg").value } }).then(({ data: u }) => { if (u?.user) state.user = u.user; }).catch(() => {});
    await loadTeams(); setTeam(data);
    if (ctx.query.welcome) toast("Account confirmed. Welcome to Delivrie");
    ctx.navigate("/new-team?about=1", { replace: true });
  });
}

const roleLabel = (r) => r === "admin" ? "Admin" : r === "owner" ? "Owner" : r ? r[0].toUpperCase() + r.slice(1) : "Member";

export async function invite(ctx) {
  document.title = "Join your team · Delivrie";
  const card = layout(ctx.root, `${mark}<h1>Join your team</h1><p class="sub" data-msg>Loading invite…</p><div data-act class="inv-act"></div>`);
  const msg = card.querySelector("[data-msg]"), act = card.querySelector("[data-act]");
  let info;
  try { info = await fetch(`/api/public/invite?token=${encodeURIComponent(ctx.params.token)}`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.message); return j; }); }
  catch (e) { card.querySelector("h1").textContent = "This invite has expired"; msg.textContent = e.message; act.innerHTML = `<a class="btn btn-secondary btn-lg btn-block" href="/login">Back to sign in</a>`; return; }
  // Figma 4.2 · Accept
  document.title = `Join ${info.team} · Delivrie`;
  card.querySelector("h1").textContent = `Join ${info.team}`;
  msg.innerHTML = `${info.invited_by ? `${esc(info.invited_by)} invited` : "You’re invited:"} ${esc(info.email)} as ${roleLabel(info.role)}.`;
  const join = async (btn) => {
    setBusy(btn, true);
    const { data: teamId, error } = await sb.rpc("accept_invite", { invite_token: ctx.params.token });
    if (error) { setBusy(btn, false, `Join ${esc(info.team)}`); return errToast(error); }
    await loadTeams(); setTeam(teamId); ctx.navigate("/welcome?joined=1");
  };
  const { data } = await sb.auth.getSession();
  if (data.session) {
    state.user = data.session.user;
    const other = (state.user.email || "").toLowerCase() !== (info.email || "").toLowerCase();
    act.innerHTML = `${other ? `<p class="sub">You’re signed in as ${esc(state.user.email)}.</p>` : ""}<button class="btn btn-primary btn-lg btn-block" data-accept>Join ${esc(info.team)}</button>`;
    act.querySelector("[data-accept]").addEventListener("click", (e) => join(e.currentTarget));
    return;
  }
  localStorage.setItem("dlv_invite", ctx.params.token);
  act.innerHTML = `<button class="btn btn-white btn-block" data-oauth="google">${brandIcon("google", 14)} Continue with Google</button>
    <form novalidate><div class="field"><label for="fn">Your name</label><input class="input" id="fn" autocomplete="name" placeholder="Your name"></div>
    ${pwField("password_new", "Password", "At least 10 characters")}
    <button class="btn btn-primary btn-lg btn-block" type="submit">Join ${esc(info.team)}</button></form>`;
  bindEye(card); bindSso(card);
  card.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = card.querySelector("#fn").value.trim(), password = card.querySelector("#password_new").value;
    if (password.length < 10) return toast("Use at least 10 characters for your password", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    const refused = await signupCheck(info.email);
    if (refused) { setBusy(btn, false, `Join ${esc(info.team)}`); return errToast(refused); }
    const { data: su, error } = await sb.auth.signUp({ email: info.email, password, options: { data: { ...(name ? { full_name: name } : {}), device_id: deviceId() } } });
    setBusy(btn, false, `Join ${esc(info.team)}`);
    if (error) return errToast(error);
    // An existing account comes back with no identities: sign in instead, then accept.
    if (su.user && !su.user.identities?.length) { toast(`${info.email} already has an account. Sign in to join.`, "info", 5000); return ctx.navigate(`/login?next=${encodeURIComponent(location.pathname)}`); }
    localStorage.setItem("dlv_last_method", "email");
    if (su.session) { state.session = su.session; state.user = su.user; localStorage.removeItem("dlv_invite"); return join(btn); }
    ctx.navigate(`/verify?type=signup&email=${encodeURIComponent(info.email)}`);
  });
}

// Figma 4.3 · Joined: where a new teammate lands.
export async function welcome(ctx) {
  const first = (state.user?.user_metadata?.full_name || "").split(" ")[0];
  ctx.crumb("sparkle", `Welcome${first ? `, ${first}` : ""}`);
  if (ctx.query.joined) toast(`You joined ${state.team.name}`, "ok");
  const head = (n) => sb.from(n).select("id", { count: "exact", head: true }).eq("team_id", state.team.id);
  const [k, w, d, dv] = await Promise.all([head("api_keys"), head("webhooks"), head("domains"), head("domains").eq("status", "verified")]).catch(() => [{}, {}, {}, {}] as any[]);
  const n = (r) => r?.count ?? 0;
  const pl = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  const doms = n(d) ? `${pl(n(d), "domain", "domains")}${n(dv) === n(d) ? (n(d) === 1 ? ", verified" : ", all verified") : `, ${n(dv)} verified`}` : "No domains yet";
  ctx.root.innerHTML = `<div class="welcome"><p class="muted">You’re ${/^[aeiou]/i.test(roleLabel(state.role)) ? "an" : "a"} ${roleLabel(state.role)} in ${esc(state.team.name)}. Here’s where to start.</p>
    <div class="welcome-cards">
      <a class="wcard" href="/api-keys">${icon("key", 15)}<b>API keys</b><span>${n(k) ? `${pl(n(k), "key", "keys")} in this workspace` : "Create your first key"}</span></a>
      <a class="wcard" href="/webhooks">${icon("code", 15)}<b>Webhooks</b><span>${n(w) ? pl(n(w), "endpoint", "endpoints") : "No endpoints yet"}</span></a>
      <a class="wcard" href="/domains">${icon("globe", 15)}<b>Domains</b><span>${doms}</span></a>
    </div></div>`;
}
