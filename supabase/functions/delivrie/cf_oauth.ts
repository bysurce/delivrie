// "Sign in with Cloudflare" for domain DNS setup.
//
// Instead of the customer creating and pasting a scoped API token, they authorize Delivrie's Cloudflare OAuth app
// (Cloudflare opened self-serve public OAuth clients in 2026). The flow:
//   1. dashboard calls createCfOauthRequest → we store the PKCE verifier against a random `state` and return the
//      Cloudflare authorize URL; the browser goes there.
//   2. Cloudflare sends the browser back to /domains/cloudflare/callback with a code; index.ts exchanges it here
//      (exchangeCfCode), uses the resulting access token exactly like a pasted token (add-only DNS), stores the
//      outcome (storeCfResult), and redirects back to the dashboard.
//   3. the dashboard reads the outcome for its own team (readCfResult) and shows it.
// A partner app can pass return_to (an https address on CLOUDFLARE_RETURN_HOSTS): the browser then goes back there with
// ?cf=<state> or ?cf_error=<reason>, and the partner reads the outcome with GET /domains/cloudflare/result.
// The access token is used once for that one setup and never stored. Turned on only when both secrets are set, so the
// pasted-token flow keeps working until then.
import { type Any, APP_URL, db, HttpError, randomToken } from "./util.ts";

const AUTHORIZE = "https://dash.cloudflare.com/oauth2/auth";
const TOKEN = "https://dash.cloudflare.com/oauth2/token";

const CLIENT_ID = Deno.env.get("CLOUDFLARE_OAUTH_CLIENT_ID") || "";
const CLIENT_SECRET = Deno.env.get("CLOUDFLARE_OAUTH_CLIENT_SECRET") || "";
// The scopes to request (Cloudflare needs them named explicitly, or the consent screen shows 0 permissions).
// zone.read + dns.write match the client's registered scopes; override with CLOUDFLARE_OAUTH_SCOPES if they change.
const SCOPES = Deno.env.get("CLOUDFLARE_OAUTH_SCOPES") || "zone.read dns.write";
const REDIRECT = Deno.env.get("CLOUDFLARE_OAUTH_REDIRECT") || `${APP_URL}/api/domains/cloudflare/callback`;

export const cfOauthConfigured = () => !!CLIENT_ID;

// Partner apps (Encirco) may start the sign-in and have the browser come back to their own page. Only https
// addresses on these hosts are accepted, so the callback can't be used to send people anywhere else.
const RETURN_HOSTS = (Deno.env.get("CLOUDFLARE_RETURN_HOSTS") || "encir.co,www.encir.co").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
export function checkReturnTo(v: unknown): string | null {
  if (v == null || v === "") return null;
  let u: URL;
  try { u = new URL(String(v)); } catch { throw new HttpError(422, "validation_error", "return_to must be a full https address"); }
  if (u.protocol !== "https:" || !RETURN_HOSTS.includes(u.hostname.toLowerCase()) || u.username || u.password) {
    throw new HttpError(422, "validation_error", "return_to must be an https address on an approved partner site");
  }
  u.hash = "";
  return u.toString();
}

export class CfOauthError extends Error {
  reason: string;
  constructor(reason: string, message: string) { super(message); this.reason = reason; }
}

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Starts an authorization: stores the PKCE verifier against a fresh state, returns where to send the browser. */
export async function createCfOauthRequest(teamId: string, userId: string | null, domainId: string, returnTo: string | null = null): Promise<{ url: string; state: string }> {
  if (!cfOauthConfigured()) throw new HttpError(422, "cloudflare_oauth_unavailable", "Signing in with Cloudflare isn't set up yet. Paste an API token instead.");
  const state = randomToken(24);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  await db.from("cf_oauth_requests").insert({ state, team_id: teamId, user_id: userId, domain_id: domainId, code_verifier: verifier, return_to: returnTo });
  const q = new URLSearchParams({
    response_type: "code", client_id: CLIENT_ID, redirect_uri: REDIRECT, state,
    code_challenge: challenge, code_challenge_method: "S256",
  });
  if (SCOPES) q.set("scope", SCOPES);
  return { url: `${AUTHORIZE}?${q.toString()}`, state };
}

/** The pending request for a state (only while it's still pending). */
export async function cfOauthRequest(state: string): Promise<Any | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(state || "")) return null;
  const { data } = await db.from("cf_oauth_requests").select("*").eq("state", state).maybeSingle();
  if (!data || data.status !== "pending") return null;
  if (Date.now() - new Date(data.created_at).getTime() > 60 * 60e3) return null;
  return data;
}

/** Exchanges the authorization code for an access token (PKCE verifier from the stored request). */
export async function exchangeCfCode(req: Any, code: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: CLIENT_ID, code_verifier: req.code_verifier });
  if (CLIENT_SECRET) body.set("client_secret", CLIENT_SECRET);
  let r: Response;
  try { r = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body, signal: AbortSignal.timeout(15000) }); }
  catch { throw new CfOauthError("cloudflare_unreachable", "Couldn't reach Cloudflare to finish signing in."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new CfOauthError("token", `Cloudflare wouldn't complete the sign-in${j.error_description ? `: ${String(j.error_description).slice(0, 160)}` : ""}.`);
  return String(j.access_token);
}

/** Records the outcome of the setup against the request, for the dashboard to read back. */
export async function storeCfResult(state: string, patch: { status: "done" | "error"; result?: Any; error?: string }) {
  await db.from("cf_oauth_requests").update(patch).eq("state", state);
}

/** The dashboard reads the outcome for its own team, once, then the row is cleared. */
export async function readCfResult(teamId: string, state: string): Promise<Any | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(state || "")) return null;
  const { data } = await db.from("cf_oauth_requests").select("*").eq("state", state).eq("team_id", teamId).maybeSingle();
  if (!data) return null;
  if (data.status !== "pending") await db.from("cf_oauth_requests").delete().eq("state", state);
  return { status: data.status, result: data.result || null, error: data.error || null, domain_id: data.domain_id };
}
