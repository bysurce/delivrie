// SES Tenants: per-tenant reputation isolation inside our single Amazon SES account. Each Delivrie team maps to one
// SES tenant; every send is tagged with that tenant, so SES tracks the team's bounce/complaint rate on its own and,
// with an automated reputation policy, pauses just that tenant when it goes bad — instead of pausing the whole
// account, which is what the shared pool did to us in November 2026. This is the AWS-native version of "one bad user
// can't take down the platform", and unlike dedicated IPs it needs no warm-up and costs ~$0.005/tenant/month (first
// 1,000/region free).
//
// Gated behind SES_TENANTS=true (default off) so it's adopted deliberately — after the account is reinstated and the
// Essentials "Tenants" add-on is enabled. While off, nothing here runs and sending is byte-for-byte unchanged.
//
// Endpoints (SES v2, confirmed against the API reference):
//   CreateTenant                     POST /v2/email/tenants                     { TenantName, Tags }
//   CreateTenantResourceAssociation  POST /v2/email/tenants/resources           { TenantName, ResourceArn }
//   UpdateReputationEntityPolicy     PUT  /v2/email/reputation/entities/RESOURCE/{tenantArn}/policy  { ReputationEntityPolicy }
//   SendEmail                        POST /v2/email/outbound-emails             { ..., TenantName }
import { type AwsCreds, AwsError, sesv2 } from "./aws.ts";
import { type Any, db } from "./util.ts";

const envGet = (k: string) => Deno.env.get(k) ?? "";
export const TENANTS_ENABLED = envGet("SES_TENANTS") === "true";
const ACCOUNT_ID = () => envGet("AWS_ACCOUNT_ID");

/** The SES TenantName for a team: deterministic, ≤64 chars, only letters/numbers/hyphens/underscores. */
export const tenantName = (teamId: string) => `dlv-${teamId}`;

/** AWS-managed reputation policy ARN for a region. `strict` pauses on any finding, `standard` on high-severity only. */
const policyArn = (region: string, policy: "standard" | "strict" | "none") => `arn:aws:ses:${region}:aws:reputation-policy/${policy}`;

/** New/unproven senders get `strict` (auto-pause on any reputation finding); aged, paying ones get `standard`. */
export function tenantPolicy(team: { created_at?: string | null; plan_transactional?: string | null }): "standard" | "strict" {
  const ageDays = team.created_at ? (Date.now() - new Date(team.created_at).getTime()) / 864e5 : 0;
  const trusted = ageDays >= 30 && ["pro", "scale", "enterprise"].includes(team.plan_transactional || "free");
  return trusted ? "standard" : "strict";
}

const ignore = (codes: string[]) => (e: unknown) => { if (!(e instanceof AwsError && codes.includes(e.code))) throw e; };

// Creates the tenant for a team in a region (idempotent), sets its reputation policy, and records it. Returns the
// tenant name, or null if tenants are off or provisioning failed (the caller then sends without a tenant).
async function ensureTenant(creds: AwsCreds, teamId: string, region: string): Promise<string | null> {
  if (!TENANTS_ENABLED) return null;
  const name = tenantName(teamId);
  const { data: row } = await db.from("ses_tenants").select("name").eq("team_id", teamId).eq("region", region).maybeSingle();
  if (row) return row.name;

  let arn: string | undefined;
  try {
    const r = await sesv2(creds, region, "POST", "/v2/email/tenants", { TenantName: name, Tags: [{ Key: "delivrie_team", Value: teamId }] });
    arn = r?.TenantArn;
  } catch (e) {
    // Already created in a past run but missing from our table (rare): we won't have the ARN, so skip policy below.
    if (!(e instanceof AwsError && e.code === "AlreadyExistsException")) { console.error("createTenant", e); return null; }
  }

  const { data: team } = await db.from("teams").select("created_at,plan_transactional").eq("id", teamId).maybeSingle();
  const policy = team ? tenantPolicy(team) : "strict";
  if (arn) {
    // The reputation policy is the auto-pause mechanism; without it SES still tracks per-tenant metrics, so this is
    // best-effort and never blocks provisioning.
    await sesv2(creds, region, "PUT", `/v2/email/reputation/entities/RESOURCE/${encodeURIComponent(arn)}/policy`, { ReputationEntityPolicy: policyArn(region, policy) })
      .catch((e) => console.error("tenant policy", name, e));
  }
  await db.from("ses_tenants").upsert({ team_id: teamId, region, name, arn: arn || null, policy }, { onConflict: "team_id,region" });
  return name;
}

// Associates one resource ARN (an identity or configuration set) with the tenant. Idempotent.
async function associate(creds: AwsCreds, name: string, region: string, resourceArn: string) {
  await sesv2(creds, region, "POST", "/v2/email/tenants/resources", { TenantName: name, ResourceArn: resourceArn })
    .catch(ignore(["AlreadyExistsException"]));
}

// Remember which (team, region, domain) we've already provisioned this process, so the send path only hits AWS the
// first time a domain sends after tenants are enabled — subsequent sends are a no-op.
const provisioned = new Set<string>();

/**
 * Called on the send path: makes sure the team's tenant exists, the policy is set, and the sending domain's identity
 * and configuration set are associated with it, then returns the TenantName to tag the send with. Everything is
 * best-effort — on any failure it returns null and the email is sent without a tenant (never blocked). The first send
 * from a domain does the AWS work; later sends hit the in-memory cache.
 */
export async function tenantForSend(creds: AwsCreds, teamId: string, region: string, domain: string, configSet: string): Promise<string | null> {
  if (!TENANTS_ENABLED) return null;
  const acct = ACCOUNT_ID();
  if (!acct) { console.error("tenantForSend: AWS_ACCOUNT_ID not set"); return null; }
  const key = `${teamId}|${region}|${domain}`;
  if (provisioned.has(key)) return tenantName(teamId);
  try {
    const name = await ensureTenant(creds, teamId, region);
    if (!name) return null;
    await associate(creds, name, region, `arn:aws:ses:${region}:${acct}:identity/${domain}`);
    await associate(creds, name, region, `arn:aws:ses:${region}:${acct}:configuration-set/${configSet}`);
    provisioned.add(key);
    return name;
  } catch (e) {
    console.error("tenantForSend", key, e);
    return null;
  }
}

/** Drops a domain from the in-memory provisioning cache (e.g. if a send failed on a tenant error, so it re-provisions). */
export function forgetTenantDomain(teamId: string, region: string, domain: string) {
  provisioned.delete(`${teamId}|${region}|${domain}`);
}
