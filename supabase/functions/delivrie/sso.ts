// Single sign-on (SAML): turns a team's saved setup (sso_configs, Settings → Single sign-on) into a SAML provider in
// Supabase Auth through its admin API, for the team's verified domain. After that, people at that domain sign in
// through their identity provider; with "Require SSO" on, the API refuses their dashboard sessions that didn't.
import { type Any, db, HttpError, SUPABASE_URL } from "./util.ts";

const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = (path: string, init: RequestInit = {}) => fetch(`${SUPABASE_URL}/auth/v1/admin/sso${path}`, {
  ...init, signal: AbortSignal.timeout(20_000),
  headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json", ...(init.headers || {}) },
});

/** SSO is part of Enterprise (pricing page and plans). */
export const SSO_PLANS = new Set(["enterprise"]);

const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
/** IdP metadata from the three values an admin can paste instead of a metadata URL. */
function metadataXml(cfg: Any) {
  const cert = String(cfg.certificate || "").replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return `<?xml version="1.0"?><md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${escXml(cfg.entity_id)}"><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>${cert}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor><md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${escXml(cfg.sso_url)}"/><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${escXml(cfg.sso_url)}"/></md:IDPSSODescriptor></md:EntityDescriptor>`;
}

function explain(status: number, msg: string) {
  if (/saml.*(disabled|not enabled)/i.test(msg) || status === 404) return "SAML sign-in isn't switched on for Delivrie's authentication yet. A Delivrie admin turns it on in Supabase → Authentication → Sign In / Providers → SAML 2.0 (a Supabase Pro feature), then you can activate again.";
  if (/domain.*(already|taken|in use)/i.test(msg)) return "That domain is already set up for single sign-on by another account.";
  if (/metadata/i.test(msg)) return `Your identity provider's metadata didn't work: ${msg}`;
  return msg || `Supabase Auth returned ${status}`;
}

/** Creates or updates the team's SAML provider and marks its setup active. */
export async function activateSso(teamId: string) {
  const { data: cfg } = await db.from("sso_configs").select("*").eq("team_id", teamId).maybeSingle();
  if (!cfg) throw new HttpError(404, "not_found", "Save your single sign-on setup first");
  if (!cfg.domain) throw new HttpError(422, "validation_error", "Choose the verified domain your members sign in with");
  // The domain (or a subdomain of it) must be one the team proved it owns by verifying it in Delivrie.
  const { data: doms } = await db.from("domains").select("name").eq("team_id", teamId).eq("status", "verified");
  const d = String(cfg.domain).toLowerCase();
  if (!(doms || []).some((x: Any) => x.name === d || x.name.endsWith("." + d))) throw new HttpError(422, "domain_not_verified", `Verify ${d} (or a subdomain of it) in Domains first`);
  if (!cfg.metadata_url && !(cfg.sso_url && cfg.entity_id && cfg.certificate)) throw new HttpError(422, "validation_error", "Add a metadata URL, or the SSO URL, entity ID and certificate");
  const body: Any = {
    type: "saml", domains: [d],
    ...(cfg.metadata_url ? { metadata_url: cfg.metadata_url } : { metadata_xml: metadataXml(cfg) }),
    attribute_mapping: { keys: { email: { name: "email" }, name: { names: ["name", "displayName", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"] } } },
  };
  let res = cfg.supabase_provider_id
    ? await admin(`/providers/${cfg.supabase_provider_id}`, { method: "PUT", body: JSON.stringify(body) })
    : await admin("/providers", { method: "POST", body: JSON.stringify(body) });
  // The provider may have been removed on the Supabase side: create it again.
  if (res.status === 404 && cfg.supabase_provider_id) res = await admin("/providers", { method: "POST", body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 404 ? 503 : 422, "sso_activation_failed", explain(res.status, j?.msg || j?.message || j?.error_description || j?.error || ""));
  await db.from("sso_configs").update({ status: "active", supabase_provider_id: j.id || cfg.supabase_provider_id }).eq("team_id", teamId);
  return { object: "sso", status: "active", domain: d, provider_id: j.id || cfg.supabase_provider_id };
}

export async function deactivateSso(teamId: string) {
  const { data: cfg } = await db.from("sso_configs").select("supabase_provider_id").eq("team_id", teamId).maybeSingle();
  if (cfg?.supabase_provider_id) await admin(`/providers/${cfg.supabase_provider_id}`, { method: "DELETE" }).catch(() => null);
  await db.from("sso_configs").update({ status: "draft", enforce: false, supabase_provider_id: null }).eq("team_id", teamId);
  return { object: "sso", status: "draft" };
}

/** With "Require SSO" on, a member at the team's SSO domain must have signed in through it. */
export async function assertSsoSession(teamId: string, email: string | undefined, token: string) {
  if (!email) return;
  const { data: cfg } = await db.from("sso_configs").select("domain,enforce,status").eq("team_id", teamId).maybeSingle();
  if (!cfg || cfg.status !== "active" || !cfg.enforce || !cfg.domain) return;
  const dom = email.split("@")[1]?.toLowerCase() || "";
  if (dom !== cfg.domain && !dom.endsWith("." + cfg.domain)) return;
  let amr: Any[] = [];
  try { amr = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).amr || []; } catch { /* not a JWT */ }
  if (!amr.some((m: Any) => /sso/i.test(m?.method || ""))) throw new HttpError(403, "sso_required", `${cfg.domain} requires single sign-on. Log out and sign in with SSO.`);
}

/** Whether SAML is switched on for the project's Supabase Auth (for the self-test and the settings page). */
export async function ssoAvailable() {
  const res = await admin("/providers").catch(() => null);
  const j = await res?.json().catch(() => ({}));
  return { ok: !!res?.ok, status: res?.status || 0, message: res?.ok ? "SAML is on" : explain(res?.status || 0, j?.msg || j?.message || j?.error || "") };
}
