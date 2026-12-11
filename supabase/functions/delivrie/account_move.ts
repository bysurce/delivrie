// Moving SES sending to another AWS account (South Circle -> Surce) without customers touching their DNS.
//
// Every domain's DKIM key is Delivrie's own (domain_secrets, BYODKIM), SPF goes through _spf.delivrie.io and the
// MAIL FROM MX record only names the region. So the same domain can be set up in a second account, in the same
// region, and it verifies there straight away from the records already in DNS. Both accounts can hold the identity
// at once, which makes the move a switch rather than an outage:
//
//   1. Put the new account's keys in AWS_NEXT_ACCESS_KEY_ID / AWS_NEXT_SECRET_ACCESS_KEY (sending still uses AWS_*).
//   2. POST /admin/aws-move/prepare  — creates in the new account, per region in use: account-level suppression,
//      the SNS topic (subscribed to /events/ses), and per domain: the configuration set + event destination, the
//      identity with its stored DKIM key, the custom MAIL FROM, and the receipt rule for receiving domains.
//      Idempotent; safe to run again. Parked (unverified) domains only get their configuration set: verifyDomain
//      adds the identity once their DNS appears, in whichever account is sending by then.
//   3. GET /admin/aws-move — readiness: production access per region and each domain's DKIM status in the new account.
//   4. Switch: copy the AWS_NEXT_* values into AWS_*. Cached topic and region access are keyed by account
//      (credsTag), so the new account's are used from the next request. Events for mail the old account already
//      sent keep arriving on the same endpoint and are matched by message id as before.
//   5. In the old account, turn off its receipt rule set so inbound mail isn't split between accounts.
//
// Nothing here changes the database or deletes anything in either account.

import { AwsError, credsFromEnv, credsTag, sesv2, SES_RECEIVING_REGIONS, type AwsCreds } from "./aws.ts";
import { type Any, db, HttpError } from "./util.ts";
import { accountStatus, enableReceiving, ensureTopic, eventDestination, hasAws, creds, REGION_CANDIDATES, setMailFromDomain } from "./ses.ts";

const exists = (e: unknown) => e instanceof AwsError && (e.code === "AlreadyExistsException" || e.code === "AlreadyExists" || /already exists/i.test(e.message));

function nextCreds(): AwsCreds {
  const c = credsFromEnv("AWS_NEXT");
  if (!c) throw new HttpError(409, "not_configured", "Set AWS_NEXT_ACCESS_KEY_ID and AWS_NEXT_SECRET_ACCESS_KEY (the new AWS account's keys) as Edge Function secrets first.");
  return c;
}

async function nextAccount(c: AwsCreds, region: string) {
  try {
    const a = await sesv2(c, region, "GET", "/v2/email/account");
    return { region, production: !!a.ProductionAccessEnabled, sending: !!a.SendingEnabled, enforcement: a.EnforcementStatus || null, max_24h: a.SendQuota?.Max24HourSend ?? null, max_send_rate: a.SendQuota?.MaxSendRate ?? null };
  } catch (e) { return { region, error: (e as Error).message }; }
}

/** Regions to set up in the new account: every region a domain uses now, plus every region customers can pick
 *  (REGION_CANDIDATES) where the new account already has production access, so it can send there from the switch. */
async function regionsToPrepare(c: AwsCreds, domainRegions: string[]) {
  const extra = REGION_CANDIDATES.filter((r) => !domainRegions.includes(r));
  const checked = await Promise.all(extra.map((r) => nextAccount(c, r)));
  const ready = checked.filter((a: Any) => !a.error && a.production && a.sending).map((a) => a.region);
  return [...domainRegions, ...ready];
}

async function domainsInUse() {
  const { data, error } = await db.from("domains")
    .select("id,name,region,status,config_set,dkim_selector,return_path,tls,open_tracking,click_tracking,receiving_enabled,ses_parked_at,mailfrom_parked_at")
    .order("created_at", { ascending: true });
  if (error) throw new HttpError(500, "db_error", error.message);
  return data || [];
}

/** Sets up every domain in the new account. Returns what was done per domain; nothing is deleted or rewritten. */
export async function prepareNextAccount(opts: { offset?: number; limit?: number } = {}) {
  const c = nextCreds();
  if (hasAws() && (await credsTag(c)) === (await credsTag(creds()))) throw new HttpError(409, "same_account", "AWS_NEXT_* holds the same keys as AWS_*: nothing to move.");
  const all = await domainsInUse();
  const regions = await regionsToPrepare(c, [...new Set(all.map((d: Any) => d.region as string))]);
  const accounts = await Promise.all(regions.map((r) => nextAccount(c, r)));
  const broken = accounts.find((a: Any) => a.error);
  if (broken) throw new HttpError(502, "ses_error", `New account, ${broken.region}: ${(broken as Any).error}`);

  const setup: Any = {};
  for (const region of regions) {
    await sesv2(c, region, "PUT", "/v2/email/account/suppression", { SuppressedReasons: ["BOUNCE", "COMPLAINT"] });
    setup[region] = { topic: await ensureTopic(region, c) };
  }

  const offset = Math.max(0, opts.offset || 0), limit = Math.min(200, Math.max(1, opts.limit || 200));
  const batch = all.slice(offset, offset + limit);
  const results: Any[] = [];
  for (const d of batch as Any[]) {
    const r: Any = { domain: d.name, region: d.region, status: d.status, steps: [] as string[] };
    try {
      const configSet = d.config_set || `dlv-${d.id}`;
      await sesv2(c, d.region, "POST", "/v2/email/configuration-sets", { ConfigurationSetName: configSet, DeliveryOptions: { TlsPolicy: d.tls === "enforced" ? "REQUIRE" : "OPTIONAL" }, ReputationOptions: { ReputationMetricsEnabled: true }, SendingOptions: { SendingEnabled: true } })
        .then(() => r.steps.push("configuration set"), (e) => { if (!exists(e)) throw e; });
      const dest = eventDestination(setup[d.region].topic, d);
      await sesv2(c, d.region, "POST", `/v2/email/configuration-sets/${configSet}/event-destinations`, { EventDestinationName: "delivrie", EventDestination: dest })
        .then(() => r.steps.push("event destination"), async (e) => {
          if (!exists(e)) throw e;
          await sesv2(c, d.region, "PUT", `/v2/email/configuration-sets/${configSet}/event-destinations/delivrie`, { EventDestination: dest });
        });
      if (d.ses_parked_at) {
        r.steps.push("parked: identity added when its DNS appears");
      } else {
        const { data: sec } = await db.from("domain_secrets").select("dkim_private_key").eq("domain_id", d.id).maybeSingle();
        if (!sec?.dkim_private_key) throw new Error("no stored DKIM key");
        await sesv2(c, d.region, "POST", "/v2/email/identities", { EmailIdentity: d.name, ConfigurationSetName: configSet, DkimSigningAttributes: { DomainSigningSelector: d.dkim_selector, DomainSigningPrivateKey: sec.dkim_private_key } })
          .then(() => r.steps.push("identity"), (e) => { if (!exists(e)) throw e; });
        if (!d.mailfrom_parked_at) { await setMailFromDomain(c, d); r.steps.push("mail from"); }
      }
      if (d.receiving_enabled && SES_RECEIVING_REGIONS.has(d.region)) { await enableReceiving(c, d); r.steps.push("receipt rule"); }
      r.ok = true;
    } catch (e) {
      r.ok = false; r.error = (e as Error).message;
      console.error("aws move", d.name, r.error);
    }
    results.push(r);
  }
  return { accounts, regions: setup, offset, done: offset + batch.length, total: all.length, failed: results.filter((r) => !r.ok).length, results };
}

/** Readiness before the switch: both accounts' standing per region and each domain's state in the new account. */
export async function nextAccountReadiness() {
  const c = nextCreds();
  const all = await domainsInUse();
  const regions = [...new Set([...all.map((d: Any) => d.region as string), ...REGION_CANDIDATES])];
  const [current, next] = await Promise.all([Promise.all(regions.map((r) => accountStatus(r))), Promise.all(regions.map((r) => nextAccount(c, r)))]);
  const domains: Any[] = [];
  for (const d of all as Any[]) {
    if (d.ses_parked_at) { domains.push({ domain: d.name, status: d.status, next: "parked" }); continue; }
    try {
      const id = await sesv2(c, d.region, "GET", `/v2/email/identities/${encodeURIComponent(d.name)}`);
      domains.push({ domain: d.name, status: d.status, next: id?.VerifiedForSendingStatus ? "verified" : (id?.DkimAttributes?.Status || "pending").toLowerCase(), mail_from: (id?.MailFromAttributes?.MailFromDomainStatus || "off").toLowerCase() });
    } catch (e) {
      domains.push({ domain: d.name, status: d.status, next: e instanceof AwsError && e.status === 404 ? "missing" : "error", error: e instanceof AwsError && e.status === 404 ? undefined : (e as Error).message });
    }
  }
  const verifiedNow = domains.filter((x) => x.status === "verified");
  const notReady = verifiedNow.filter((x) => x.next !== "verified");
  const used = new Set(all.map((d: Any) => d.region));
  const sandboxed = next.filter((a: Any) => used.has(a.region) && (!a.production || !a.sending)).map((a: Any) => a.region);
  return {
    ready: !notReady.length && !sandboxed.length,
    blockers: [
      ...sandboxed.map((r) => `New account has no production access (or sending is paused) in ${r}: request it in the SES console before switching.`),
      ...(notReady.length ? [`${notReady.length} verified domain(s) not yet verified in the new account: ${notReady.slice(0, 10).map((x) => x.domain).join(", ")}${notReady.length > 10 ? "…" : ""}`] : []),
    ],
    // After the switch, customers can pick every region here where the new account has production access.
    regions_after_switch: next.filter((a: Any) => a.production && a.sending).map((a: Any) => a.region),
    current, next, domains,
  };
}
