import { awsQuery, AwsError, credsFromEnv, credsTag, sesv2, SES_RECEIVING_REGIONS, SES_REGIONS, type AwsCreds } from "./aws.ts";
import { type Any, db, FUNCTION_URL, HttpError, setting, setSetting } from "./util.ts";
import { b64 } from "./mime.ts";
import { ensureTeamPool, teamPool } from "./dedicated.ts";

// SPF include customers add to their return-path subdomain. TXT _spf.delivrie.io = "v=spf1 include:amazonses.com ~all".
export const SPF_INCLUDE = "_spf.delivrie.io";

export function creds(): AwsCreds {
  const c = credsFromEnv();
  if (!c) throw new HttpError(503, "sending_not_configured", "Sending isn't available right now. Try again shortly, or contact support@delivrie.io.");
  return c;
}
export const hasAws = () => !!credsFromEnv();

export function regionLabel(r: string) { return `${SES_REGIONS[r] || r} (${r})`; }

// Regions customers can pick, in display order. A region is only offered once our SES account has production
// access there (otherwise it could only send to verified addresses). Access is checked with AWS and cached for
// 10 minutes, so a region appears on its own once AWS approves it. Ireland is always offered.
// Cape Town (af-south-1) is an opt-in AWS region: it must be enabled on the AWS account before SES works there.
export const REGION_CANDIDATES = ["eu-west-1", "us-east-1", "ca-central-1", "ap-southeast-1", "sa-east-1", "ap-northeast-1", "af-south-1"];
const DEFAULT_REGION = "eu-west-1";
const REGION_TTL = 10 * 60 * 1000;

export async function regionStatus(region: string, fresh = false): Promise<{ region: string; production: boolean; sending: boolean; checked_at: string; error?: string }> {
  // Keyed by account: a new AWS account starts in the sandbox, so its access is never taken from the old one's.
  const key = hasAws() ? `ses_region:${region}:${await credsTag(creds())}` : `ses_region:${region}`;
  if (!fresh) {
    try {
      const cached = JSON.parse((await setting(key)) || "null");
      if (cached && Date.now() - new Date(cached.checked_at).getTime() < REGION_TTL) return cached;
    } catch { /* recheck */ }
  }
  const a = await accountStatus(region);
  const out = { region, production: !!a.production, sending: a.sending !== false && !a.error, checked_at: new Date().toISOString(), ...(a.error ? { error: String(a.error).slice(0, 200) } : {}) };
  if (a.configured) await setSetting(key, JSON.stringify(out));
  return out;
}

/** Regions customers can send from right now. */
export async function sendingRegions(): Promise<string[]> {
  const st = await Promise.all(REGION_CANDIDATES.map((r) => regionStatus(r).catch(() => null)));
  const ok = REGION_CANDIDATES.filter((r, i) => r === DEFAULT_REGION || (st[i]?.production && st[i]?.sending));
  return ok.length ? ok : [DEFAULT_REGION];
}

const EVENT_TYPES_BASE = ["SEND", "DELIVERY", "BOUNCE", "COMPLAINT", "DELIVERY_DELAY", "REJECT", "RENDERING_FAILURE"];

/** SNS topic per region that SES publishes events (and inbound mail) to; auto-subscribed to this function. */
export async function ensureTopic(region: string, c: AwsCreds = creds()): Promise<string> {
  // Keyed by account, so switching keys to another AWS account makes (and subscribes) that account's topic.
  const cacheKey = `sns_topic:${region}:${await credsTag(c)}`;
  const cached = await setting(cacheKey);
  if (cached) return cached;
  const created = await awsQuery(c, region, "sns", { Action: "CreateTopic", Name: "delivrie-events" });
  const arn = created.value("TopicArn")!;
  const account = arn.split(":")[4];
  const policy = {
    Version: "2012-10-17",
    Statement: [{ Sid: "AllowSES", Effect: "Allow", Principal: { Service: "ses.amazonaws.com" }, Action: "sns:Publish", Resource: arn, Condition: { StringEquals: { "AWS:SourceAccount": account } } }],
  };
  await awsQuery(c, region, "sns", { Action: "SetTopicAttributes", TopicArn: arn, AttributeName: "Policy", AttributeValue: JSON.stringify(policy) });
  const token = await setting("link_secret");
  const endpoint = `${FUNCTION_URL}/events/ses?token=${encodeURIComponent(token)}`;
  const subs = await awsQuery(c, region, "sns", { Action: "ListSubscriptionsByTopic", TopicArn: arn });
  if (!subs.values("Endpoint").some((e) => e.replace(/&amp;/g, "&") === endpoint)) {
    await awsQuery(c, region, "sns", { Action: "Subscribe", TopicArn: arn, Protocol: "https", Endpoint: endpoint, ReturnSubscriptionArn: "true" });
  }
  await setSetting(cacheKey, arn);
  return arn;
}

export function eventDestination(topicArn: string, d: Any) {
  const types = [...EVENT_TYPES_BASE];
  if (d.open_tracking) types.push("OPEN");
  if (d.click_tracking) types.push("CLICK");
  return { Enabled: true, MatchingEventTypes: types, SnsDestination: { TopicArn: topicArn } };
}

async function generateDkimKey() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const priv = b64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey)));
  const pub = b64(new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey)));
  return { priv, pub };
}

export function buildRecords(d: Any, dkimPublic: string) {
  const recs: Any[] = [
    { group: "dkim", record: "DKIM", type: "TXT", name: `${d.dkim_selector}._domainkey`, value: `p=${dkimPublic}`, ttl: "Auto", priority: null, status: "not_started" },
    { group: "sending", record: "SPF", type: "MX", name: d.return_path, value: `feedback-smtp.${d.region}.amazonses.com`, ttl: "Auto", priority: 10, status: "not_started" },
    // _spf.delivrie.io (published by us) includes the sending servers, so customers never see a provider name here.
    { group: "sending", record: "SPF", type: "TXT", name: d.return_path, value: `v=spf1 include:${SPF_INCLUDE} ~all`, ttl: "Auto", priority: null, status: "not_started" },
    { group: "dmarc", record: "DMARC", type: "TXT", name: "_dmarc", value: "v=DMARC1; p=none;", ttl: "Auto", priority: null, status: "optional" },
  ];
  if (d.receiving_enabled) {
    // Receiving can live on a subdomain (in.example.com) so the root domain keeps its own mail provider.
    const sub = d.receiving_subdomain || "";
    recs.push({ group: "receiving", record: "MX", type: "MX", name: sub || "@", value: `inbound-smtp.${d.region}.amazonaws.com`, ttl: "Auto", priority: 10, status: "not_started" });
    if (sub) recs.push({ group: "receiving", record: "DMARC", type: "TXT", name: `_dmarc.${sub}`, value: "v=DMARC1; p=none;", ttl: "Auto", priority: null, status: "optional" });
  }
  return recs;
}

export async function createDomain(teamId: string, name: string, region: string, opts: Any = {}) {
  name = name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name)) throw new HttpError(422, "validation_error", "Enter a valid domain like mail.example.com");
  const available = await sendingRegions();
  if (!available.includes(region)) throw new HttpError(422, "validation_error", `Region ${region} isn't available. Available: ${available.join(", ")}`);
  const c = creds();
  const { data: existing } = await db.from("domains").select("id").eq("name", name).limit(1);
  if (existing?.length) throw new HttpError(409, "domain_exists", `${name} is already registered on Delivrie`);
  const { priv, pub } = await generateDkimKey();
  // Receiving on a domain that already gets mail elsewhere (Zoho, Google…) would take over its mail: use in.<domain>.
  const recvSub = opts.receiving_subdomain !== undefined ? (String(opts.receiving_subdomain || "").trim().toLowerCase() || null)
    : opts.receiving_enabled && (await otherMailServers(name)).length ? "in" : null;
  const { data: d, error } = await db.from("domains").insert({
    team_id: teamId, name, region, status: "not_started", return_path: opts.return_path || "send",
    receiving_enabled: !!opts.receiving_enabled, receiving_subdomain: recvSub, click_tracking: opts.click_tracking !== false, open_tracking: opts.open_tracking !== false, // tracking is on unless turned off: opens show in metrics from the first email
    tls: opts.tls === "enforced" ? "enforced" : "opportunistic",
  }).select().single();
  if (error) throw new HttpError(422, "validation_error", error.message);
  try {
    const configSet = `dlv-${d.id}`;
    // A team with dedicated IPs sends this domain through its pool in this region (created now if it's a new region).
    const pool = await ensureTeamPool(teamId, region);
    await sesv2(c, region, "POST", "/v2/email/configuration-sets", { ConfigurationSetName: configSet, DeliveryOptions: { TlsPolicy: d.tls === "enforced" ? "REQUIRE" : "OPTIONAL", ...(pool ? { SendingPoolName: pool } : {}) }, ReputationOptions: { ReputationMetricsEnabled: true }, SendingOptions: { SendingEnabled: true } });
    const topic = await ensureTopic(region, c);
    await sesv2(c, region, "POST", `/v2/email/configuration-sets/${configSet}/event-destinations`, { EventDestinationName: "delivrie", EventDestination: eventDestination(topic, d) });
    // The domain isn't given to Amazon yet: it waits, "parked", until its DKIM record shows up in DNS, and then
    // verifyDomain adds it to SES with this key and SES verifies it at once. A domain whose owner never adds the
    // records never reaches Amazon, so Amazon never emails the account owner about it.
    if (d.receiving_enabled) await enableReceiving(c, d);
    await db.from("domain_secrets").insert({ domain_id: d.id, dkim_private_key: priv });
    const records = buildRecords(d, pub);
    const now = new Date().toISOString();
    const { data: updated } = await db.from("domains").update({ config_set: configSet, records, status: "pending", ses_parked_at: now, mailfrom_parked_at: now }).eq("id", d.id).select().single();
    return updated;
  } catch (e) {
    // roll back so the user can retry cleanly
    await cleanupSes(c, d).catch(() => {});
    await db.from("domains").delete().eq("id", d.id);
    if (e instanceof AwsError) throw new HttpError(e.status >= 500 ? 502 : 422, "ses_error", `Amazon SES: ${e.message}`);
    throw e;
  }
}

export async function createIdentity(c: AwsCreds, d: Any, priv: string) {
  await sesv2(c, d.region, "POST", "/v2/email/identities", { EmailIdentity: d.name, ConfigurationSetName: d.config_set || `dlv-${d.id}`, DkimSigningAttributes: { DomainSigningSelector: d.dkim_selector, DomainSigningPrivateKey: priv } });
  // The custom MAIL FROM (send.example.com) only goes to Amazon once its MX record is right; until then SES uses its
  // own bounce address and mailFromWatch switches ours on when the record appears. Amazon never waits on a missing
  // or clashing record, so it never sends a "MAIL FROM setup failure" notice.
  const ready = await mailFromReady(d);
  if (ready) await setMailFromDomain(c, d);
  await db.from("domains").update({ mailfrom_parked_at: ready ? null : new Date().toISOString() }).eq("id", d.id);
}

/** The return-path host's MX record is exactly this region's feedback endpoint, with nothing else beside it. */
export async function mailFromReady(d: Any) {
  const want = `feedback-smtp.${d.region}.amazonses.com`;
  const mx = (await doh(`${d.return_path || "send"}.${d.name}`, "MX")).map((a) => a.toLowerCase());
  return mx.length > 0 && mx.every((a) => a.includes(want));
}
export const setMailFromDomain = (c: AwsCreds, d: Any) => sesv2(c, d.region, "PUT", `/v2/email/identities/${encodeURIComponent(d.name)}/mail-from`, { MailFromDomain: `${d.return_path || "send"}.${d.name}`, BehaviorOnMxFailure: "USE_DEFAULT_VALUE" });

// Parking: Amazon emails the account owner about every domain left unverified in SES for about 3 days. A domain whose
// DNS records haven't appeared after 2 days is taken out of SES (its key, records, configuration and receiving rule
// stay), and only our own DNS checks keep watching it. When the DKIM record shows up, verifyDomain puts it back in
// SES with the same key, so the customer's records never change and SES verifies it straight away.
export const PARK_AFTER_MS = 48 * 3600_000;
/** Nothing is taken out of Amazon without the owner having been emailed at least this long before. */
export const WARN_BEFORE_MS = 24 * 3600_000;
export async function parkDomain(d: Any) {
  if (!hasAws() || d.ses_parked_at || d.status === "verified") return d;
  await sesv2(creds(), d.region, "DELETE", `/v2/email/identities/${encodeURIComponent(d.name)}`).catch((e) => { if (!(e instanceof AwsError && e.status === 404)) throw e; });
  const recs = (Array.isArray(d.records) ? d.records : []).map((r: Any) => r.status === "failed" ? { ...r, status: "pending" } : r);
  const { data } = await db.from("domains").update({ ses_parked_at: new Date().toISOString(), status: "pending", records: recs }).eq("id", d.id).select().single();
  console.log("domain parked", d.name);
  return data || d;
}

// Custom MAIL FROM (the return-path subdomain, e.g. send.example.com) on verified domains. SES checks for its MX
// record for 3 days, then gives up for good and emails the account owner. Every hour:
//   - SES gave up (FAILED) but the MX record is in DNS now: set it again, which makes SES look again and succeed.
//   - Still no MX record 2 days in (PENDING or FAILED): switch the custom MAIL FROM off, so SES uses its own
//     amazonses.com return path (mail still sends, and DKIM keeps DMARC passing) and has nothing to warn about.
//   - Switched off and the MX record has appeared: switch it back on.
export async function mailFromWatch(limit = 50) {
  if (!hasAws()) return { checked: 0 };
  const c = creds();
  const { data: doms } = await db.from("domains").select("id,name,region,return_path,records,created_at,verified_at,mailfrom_parked_at,mailfrom_checked_at").eq("status", "verified").order("mailfrom_checked_at", { ascending: true, nullsFirst: true }).limit(limit);
  let changed = 0;
  for (const d of doms || []) {
    const host = `${d.return_path || "send"}.${d.name}`;
    const want = `feedback-smtp.${d.region}.amazonses.com`;
    // Amazon only accepts the MAIL FROM host when its MX record is the only one, pointing at this region's feedback
    // endpoint. Leftover records from another provider (often an MX to feedback-smtp.us-east-1 and a second SPF
    // record) make every attempt fail, and each failure sends an "AWS Health Event" email to the account owner.
    const mxAll = (await doh(host, "MX")).map((a) => a.toLowerCase().replace(/\.$/, ""));
    const extraMx = mxAll.filter((a) => !a.includes(want));
    const spfAll = (await doh(host, "TXT")).filter((t) => /^v=spf1/i.test(t));
    const mxThere = mxAll.some((a) => a.includes(want)) && !extraMx.length;
    const setMailFrom = () => sesv2(c, d.region, "PUT", `/v2/email/identities/${encodeURIComponent(d.name)}/mail-from`, { MailFromDomain: host, BehaviorOnMxFailure: "USE_DEFAULT_VALUE" });
    const patch: Any = { mailfrom_checked_at: new Date().toISOString() };
    try {
      if (d.mailfrom_parked_at) {
        if (mxThere) { await setMailFrom(); patch.mailfrom_parked_at = null; changed++; console.log("mail-from back on", d.name); }
      } else {
        const id = await sesv2(c, d.region, "GET", `/v2/email/identities/${encodeURIComponent(d.name)}`);
        const st = id?.MailFromAttributes?.MailFromDomainStatus;
        const since = new Date(d.verified_at || d.created_at).getTime();
        if (st === "FAILED" && mxThere) { await setMailFrom(); changed++; console.log("mail-from retried", d.name); }
        else if ((st === "PENDING" || st === "FAILED") && !mxThere && Date.now() - since > PARK_AFTER_MS) {
          await sesv2(c, d.region, "PUT", `/v2/email/identities/${encodeURIComponent(d.name)}/mail-from`, {});
          patch.mailfrom_parked_at = new Date().toISOString(); changed++;
          console.log("mail-from off until its MX record appears", d.name);
        }
      }
      // Keep the dashboard's record list honest about the MX record.
      patch.records = (Array.isArray(d.records) ? d.records : []).map((r: Any) => {
        if (r.group === "sending" && r.type === "MX") return { ...r, status: mxThere ? "verified" : extraMx.length ? "conflict" : "pending", conflict: extraMx.length ? extraMx.map((a) => a.replace(/^\d+\s+/, "")) : undefined };
        if (r.group === "sending" && r.type === "TXT" && spfAll.length > 1) return { ...r, status: "conflict", conflict: spfAll.filter((t) => t.trim() !== String(r.value).trim()) };
        if (r.group === "sending" && r.type === "TXT" && r.status === "conflict") return { ...r, status: "verified", conflict: undefined };
        return r;
      });
    } catch (e) { console.error("mail-from watch", d.name, (e as Error).message); }
    await db.from("domains").update(patch).eq("id", d.id);
  }
  return { checked: (doms || []).length, changed };
}

// Amazon's account-level suppression list: SES itself skips addresses that hard-bounced or complained, and those
// skipped sends don't count against reputation. Turned on in every sending region (idempotent, checked hourly).
export async function ensureAccountSuppression() {
  if (!hasAws()) return;
  for (const region of await sendingRegions()) {
    await sesv2(creds(), region, "PUT", "/v2/email/account/suppression", { SuppressedReasons: ["BOUNCE", "COMPLAINT"] })
      .catch((e) => console.error("account suppression", region, (e as Error).message));
  }
}

/** Puts one address on SES's account-level suppression list in every sending region (Admin: stop emailing an address). */
export async function sesSuppress(email: string, reason: "BOUNCE" | "COMPLAINT" = "BOUNCE") {
  if (!hasAws()) throw new Error("AWS isn't set up");
  const out: Record<string, string> = {};
  for (const region of await sendingRegions()) {
    out[region] = await sesv2(creds(), region, "PUT", "/v2/email/suppression/addresses", { EmailAddress: email, Reason: reason })
      .then(() => "suppressed", (e) => `failed: ${(e as Error).message}`.slice(0, 200));
  }
  return out;
}

/** Takes one address off SES's account-level suppression list in every sending region (not there is fine). */
export async function sesUnsuppress(email: string) {
  if (!hasAws()) return {};
  const out: Record<string, string> = {};
  for (const region of await sendingRegions()) {
    out[region] = await sesv2(creds(), region, "DELETE", `/v2/email/suppression/addresses/${encodeURIComponent(email).replace(/%40/g, "@")}`)
      .then(() => "removed", (e) => (e instanceof AwsError && e.status === 404) ? "not listed" : `failed: ${(e as Error).message}`.slice(0, 200));
  }
  return out;
}

async function cleanupSes(c: AwsCreds, d: Any) {
  await sesv2(c, d.region, "DELETE", `/v2/email/identities/${encodeURIComponent(d.name)}`).catch(() => {});
  await sesv2(c, d.region, "DELETE", `/v2/email/configuration-sets/dlv-${d.id}`).catch(() => {});
  if (d.receiving_enabled) await disableReceiving(c, d).catch(() => {});
}

export async function deleteDomain(d: Any) {
  if (hasAws()) await cleanupSes(creds(), d);
  await db.from("domains").delete().eq("id", d.id);
}

/** The mail servers a domain already uses that aren't Delivrie's (e.g. ["mx.zoho.com"]). Empty when there are none. */
export async function otherMailServers(name: string): Promise<string[]> {
  const mx = await doh(name, "MX");
  return [...new Set(mx.map((v) => v.split(/\s+/).pop()!.replace(/\.$/, "").toLowerCase()).filter((h) => h && !/inbound-smtp\.[a-z0-9-]+\.amazonaws\.com$/.test(h)))];
}
/** A friendly name for a mail provider from its MX host. */
export function mailProviderName(hosts: string[]) {
  const h = hosts.join(" ");
  const known: [RegExp, string][] = [[/zoho/, "Zoho Mail"], [/google|gmail/, "Google Workspace"], [/outlook|protection\.outlook|office365/, "Microsoft 365"], [/protonmail|proton\.ch/, "Proton Mail"], [/fastmail|messagingengine/, "Fastmail"], [/mimecast/, "Mimecast"], [/pphosted|proofpoint/, "Proofpoint"], [/secureserver/, "GoDaddy email"], [/titan\.email/, "Titan Mail"], [/hostinger/, "Hostinger email"], [/namecheap|privateemail/, "Namecheap Private Email"], [/yandex/, "Yandex Mail"], [/icloud/, "iCloud Mail"]];
  return known.find(([re]) => re.test(h))?.[1] || null;
}

export async function doh(name: string, type: string): Promise<string[]> {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" } });
    const j = await r.json();
    return (j.Answer || []).filter((a: Any) => a.type === (type === "TXT" ? 16 : type === "MX" ? 15 : 5)).map((a: Any) => String(a.data).replace(/^"|"$/g, "").replace(/"\s*"/g, ""));
  } catch { return []; }
}

/** Checks DNS + SES status and updates the domain. Returns the updated row. */
export async function verifyDomain(d: Any) {
  const recs: Any[] = Array.isArray(d.records) ? d.records : [];
  // Our own DNS look-ups give per-record feedback while SES catches up.
  let dkimSeen = false; // the DKIM record is in public DNS right now
  for (const r of recs) {
    const fqdn = r.name === "@" ? d.name : `${r.name}.${d.name}`;
    const answers = await doh(fqdn, r.type);
    const found = r.type === "MX" ? answers.some((a) => a.toLowerCase().includes(String(r.value).toLowerCase())) : answers.some((a) => a.replace(/\s+/g, "") === String(r.value).replace(/\s+/g, "") || (r.record === "DMARC" && a.startsWith("v=DMARC1")) || (r.record === "SPF" && a.startsWith("v=spf1") && (a.includes(SPF_INCLUDE) || a.includes("amazonses.com"))));
    if (r.group === "dkim" && found) dkimSeen = true;
    if (r.status !== "optional" || found) r.status = found ? "verified" : (r.status === "not_started" ? "pending" : r.status === "verified" ? "verified" : "pending");
  }
  let status = d.status;
  let verifiedAt = d.verified_at;
  let resubmittedAt = d.dkim_resubmitted_at || null;
  let parkedAt = d.ses_parked_at || null;
  if (hasAws() && parkedAt && dkimSeen) {
    // The records are in DNS now: put the domain back in SES with its key, then check it as usual below.
    const { data: sec } = await db.from("domain_secrets").select("dkim_private_key").eq("domain_id", d.id).maybeSingle();
    if (sec?.dkim_private_key) {
      try { await createIdentity(creds(), d, sec.dkim_private_key); }
      catch (e) { if (!(e instanceof AwsError && (e.code === "AlreadyExistsException" || /already exists/i.test(e.message)))) throw e; }
      parkedAt = null;
      resubmittedAt = new Date().toISOString();
      await db.from("domains").update({ ses_parked_at: null }).eq("id", d.id);
      console.log("domain unparked", d.name);
    }
  }
  if (hasAws() && parkedAt) {
    status = "pending"; // still waiting for the customer's DNS records; SES isn't involved yet
  } else if (hasAws()) {
    const c = creds();
    try {
      const id = await sesv2(c, d.region, "GET", `/v2/email/identities/${encodeURIComponent(d.name)}`);
      const dkim = id?.DkimAttributes?.Status;
      const mailFrom = id?.MailFromAttributes?.MailFromDomainStatus;
      for (const r of recs) {
        if (r.group === "dkim" && dkim === "SUCCESS") r.status = "verified";
        if (r.group === "dkim" && dkim === "FAILED") r.status = "failed";
        if (r.group === "sending" && mailFrom === "SUCCESS") r.status = "verified";
        if (r.group === "sending" && mailFrom === "FAILED") r.status = "failed";
      }
      if (id?.VerifiedForSendingStatus || dkim === "SUCCESS") { status = "verified"; verifiedAt = verifiedAt || new Date().toISOString(); }
      else if (dkim === "FAILED") status = "failed";
      else if (dkim === "TEMPORARY_FAILURE") status = "temporary_failure";
      else status = "pending";
      // SES re-checks a waiting domain less and less often, so records added a while after the domain was created
      // can sit unnoticed for hours (and after 72 hours SES gives up). When the DKIM record is already in DNS but
      // SES hasn't verified it, hand SES the same key again: that makes it look straight away.
      if (status !== "verified" && dkimSeen && (!resubmittedAt || Date.now() - new Date(resubmittedAt).getTime() > 15 * 60_000)) {
        try {
          const { data: sec } = await db.from("domain_secrets").select("dkim_private_key").eq("domain_id", d.id).maybeSingle();
          if (sec?.dkim_private_key) {
            await sesv2(c, d.region, "PUT", `/v2/email/identities/${encodeURIComponent(d.name)}/dkim/signing`, { SigningAttributesOrigin: "EXTERNAL", SigningAttributes: { DomainSigningSelector: d.dkim_selector, DomainSigningPrivateKey: sec.dkim_private_key } });
            resubmittedAt = new Date().toISOString();
            status = "pending";
            for (const r of recs) if (r.group === "dkim" && r.status === "failed") r.status = "verified"; // it is in DNS
          }
        } catch (e) { console.error("dkim resubmit failed", d.name, (e as Error).message); }
      }
    } catch (e) {
      if (e instanceof AwsError && e.status === 404) status = "failed";
      else throw e;
    }
  }
  const anyFound = recs.some((r) => r.status === "verified");
  const mx = recs.find((r) => r.group === "receiving" && r.type === "MX");
  const receivingVerifiedAt = mx?.status === "verified" ? (d.receiving_verified_at || new Date().toISOString()) : null;
  const { data } = await db.from("domains").update({
    records: recs, status, verified_at: verifiedAt, last_checked_at: new Date().toISOString(), receiving_verified_at: receivingVerifiedAt, dkim_resubmitted_at: resubmittedAt,
    dns_found_at: d.dns_found_at || (anyFound ? new Date().toISOString() : null),
  }).eq("id", d.id).select().single();
  return data;
}

export async function updateDomainConfig(d: Any, patch: Any) {
  const next = { ...d, ...patch };
  const c = creds();
  const configSet = d.config_set || `dlv-${d.id}`;
  let mfPark: string | null | undefined; // set when the return path changes
  if ("click_tracking" in patch || "open_tracking" in patch) {
    const topic = await ensureTopic(d.region, c);
    await sesv2(c, d.region, "PUT", `/v2/email/configuration-sets/${configSet}/event-destinations/delivrie`, { EventDestination: eventDestination(topic, next) });
  }
  if ("tls" in patch) {
    // Setting delivery options replaces them, so keep the team's dedicated IP pool on.
    const pool = await teamPool(d.team_id, d.region);
    await sesv2(c, d.region, "PUT", `/v2/email/configuration-sets/${configSet}/delivery-options`, { TlsPolicy: next.tls === "enforced" ? "REQUIRE" : "OPTIONAL", ...(pool ? { SendingPoolName: pool } : {}) });
  }
  if ("return_path" in patch && patch.return_path !== d.return_path) {
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(next.return_path)) throw new HttpError(422, "validation_error", "Return path must be a single subdomain label like send");
    // A parked domain isn't in SES; the new return path is used when it's put back (createIdentity reads the row).
    if (!d.ses_parked_at) {
      if (await mailFromReady(next)) { await setMailFromDomain(c, next); mfPark = null; }
      else { await sesv2(c, d.region, "PUT", `/v2/email/identities/${encodeURIComponent(d.name)}/mail-from`, {}); mfPark = new Date().toISOString(); }
    }
  }
  // Turning receiving on for a domain whose mail is handled elsewhere: receive on in.<domain> unless a subdomain was
  // chosen, so the existing mailboxes keep working.
  if (patch.receiving_enabled && !d.receiving_enabled && !("receiving_subdomain" in patch) && !d.receiving_subdomain && (await otherMailServers(d.name)).length) patch.receiving_subdomain = "in";
  if ("receiving_subdomain" in patch) {
    const sub = String(patch.receiving_subdomain || "").trim().toLowerCase().replace(new RegExp(`\\.?${d.name.replace(/\./g, "\\.")}$`), "");
    if (sub && !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(sub)) throw new HttpError(422, "validation_error", "Receiving subdomain must look like in or inbound");
    patch.receiving_subdomain = sub || null; next.receiving_subdomain = sub || null;
  }
  if ("receiving_mode" in patch && !["all", "specific"].includes(patch.receiving_mode)) throw new HttpError(422, "validation_error", "receiving_mode must be all or specific");
  if ("receiving_addresses" in patch) {
    const list = (Array.isArray(patch.receiving_addresses) ? patch.receiving_addresses : String(patch.receiving_addresses || "").split(/[\s,]+/)).map((a: string) => String(a).trim().toLowerCase()).filter(Boolean);
    const host = next.receiving_subdomain ? `${next.receiving_subdomain}.${d.name}` : d.name;
    patch.receiving_addresses = [...new Set(list.map((a: string) => a.includes("@") ? a : `${a}@${host}`))];
  }
  if ("receiving_forward_to" in patch) {
    const list = [...new Set((Array.isArray(patch.receiving_forward_to) ? patch.receiving_forward_to : String(patch.receiving_forward_to || "").split(/[\s,;]+/)).map((a: string) => String(a).trim().toLowerCase()).filter(Boolean))] as string[];
    if (list.length > 5) throw new HttpError(422, "validation_error", "You can forward to at most 5 addresses");
    for (const a of list) {
      if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(a)) throw new HttpError(422, "validation_error", `Invalid forwarding address: ${a}`);
      // Forwarding back into the domain it arrived on would loop.
      const host = a.split("@")[1];
      if (host === d.name || host.endsWith("." + d.name)) throw new HttpError(422, "validation_error", `Forward to an address outside ${d.name}, like a Gmail or company inbox`);
    }
    patch.receiving_forward_to = list;
  }
  if ("receiving_enabled" in patch && patch.receiving_enabled !== d.receiving_enabled) {
    if (patch.receiving_enabled) await enableReceiving(c, next); else await disableReceiving(c, next);
  }
  // keep DNS record list in sync with return path / receiving
  const dkimRec = (d.records || []).find((r: Any) => r.group === "dkim");
  const pub = dkimRec ? String(dkimRec.value).replace(/^p=/, "") : "";
  let records = d.records;
  if (("return_path" in patch || "receiving_enabled" in patch || "receiving_subdomain" in patch) && pub) {
    const fresh = buildRecords(next, pub);
    records = fresh.map((r) => ({ ...r, status: (d.records || []).find((o: Any) => o.type === r.type && o.name === r.name && o.value === r.value)?.status || r.status }));
  }
  const allowed: Any = {};
  for (const k of ["click_tracking", "open_tracking", "tls", "return_path", "receiving_enabled", "sending_enabled", "receiving_subdomain", "receiving_mode", "receiving_addresses", "receiving_forward_to"]) if (k in patch) allowed[k] = patch[k];
  if (mfPark !== undefined) allowed.mailfrom_parked_at = mfPark;
  const { data } = await db.from("domains").update({ ...allowed, records }).eq("id", d.id).select().single();
  return data;
}

// ---------- Inbound (SES receiving) ----------
export async function ruleSet(c: AwsCreds, region: string): Promise<string> {
  const active = await awsQuery(c, region, "ses-v1", { Action: "DescribeActiveReceiptRuleSet" });
  const name = active.value("Name");
  if (name) return name;
  await awsQuery(c, region, "ses-v1", { Action: "CreateReceiptRuleSet", RuleSetName: "delivrie" }).catch((e) => { if (!(e instanceof AwsError && e.code === "AlreadyExists")) throw e; });
  await awsQuery(c, region, "ses-v1", { Action: "SetActiveReceiptRuleSet", RuleSetName: "delivrie" });
  return "delivrie";
}
export async function enableReceiving(c: AwsCreds, d: Any) {
  if (!SES_RECEIVING_REGIONS.has(d.region)) throw new HttpError(422, "validation_error", `Receiving isn't available in ${regionLabel(d.region)}. Use Ireland (eu-west-1), N. Virginia (us-east-1) or Oregon (us-west-2).`);
  const topic = await ensureTopic(d.region, c);
  const rs = await ruleSet(c, d.region);
  await awsQuery(c, d.region, "ses-v1", {
    Action: "CreateReceiptRule", RuleSetName: rs, "Rule.Name": `dlv-${d.id}`, "Rule.Enabled": "true", "Rule.ScanEnabled": "true", "Rule.TlsPolicy": "Optional",
    "Rule.Recipients.member.1": d.name, "Rule.Recipients.member.2": `.${d.name}`,
    "Rule.Actions.member.1.SNSAction.TopicArn": topic, "Rule.Actions.member.1.SNSAction.Encoding": "Base64",
  }).catch((e) => { if (!(e instanceof AwsError && e.code === "AlreadyExists")) throw e; });
}
async function disableReceiving(c: AwsCreds, d: Any) {
  const rs = await ruleSet(c, d.region);
  await awsQuery(c, d.region, "ses-v1", { Action: "DeleteReceiptRule", RuleSetName: rs, RuleName: `dlv-${d.id}` }).catch(() => {});
}

export async function accountStatus(region = "eu-west-1") {
  if (!hasAws()) return { configured: false };
  try {
    const a = await sesv2(creds(), region, "GET", "/v2/email/account");
    return { configured: true, enforcement: a.EnforcementStatus || null, production: !!a.ProductionAccessEnabled, sending: !!a.SendingEnabled, max_send_rate: a.SendQuota?.MaxSendRate, max_24h: a.SendQuota?.Max24HourSend, sent_24h: a.SendQuota?.SentLast24Hours, region };
  } catch (e) { return { configured: true, error: (e as Error).message, region }; }
}

/** Amazon's own reputation numbers for a region: the bounce and complaint rates SES publishes to CloudWatch
 *  (Reputation.BounceRate / Reputation.ComplaintRate, the figures behind its warnings and reviews), the 14-day
 *  peak, and the account's enforcement status. Needs cloudwatch:GetMetricStatistics on the Delivrie IAM user. */
export async function sesReputation(region: string) {
  const c = creds();
  const end = new Date(), start = new Date(end.getTime() - 14 * 86400e3);
  const metric = async (name: string) => {
    const r = await awsQuery(c, region, "monitoring", {
      Action: "GetMetricStatistics", Namespace: "AWS/SES", MetricName: name, "Statistics.member.1": "Average",
      Period: "3600", StartTime: start.toISOString(), EndTime: end.toISOString(),
    });
    const tag = (x: string, t: string) => x.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
    const pts = [...r.xml.matchAll(/<member>([\s\S]*?)<\/member>/g)]
      .map((m) => ({ at: tag(m[1], "Timestamp") || "", v: Number(tag(m[1], "Average")) }))
      .filter((p) => p.at && Number.isFinite(p.v)).sort((a, b) => a.at.localeCompare(b.at));
    const last = pts[pts.length - 1];
    return { rate: last ? last.v : null, at: last?.at || null, peak_14d: pts.length ? Math.max(...pts.map((p) => p.v)) : null, series: pts.filter((_, i) => i % 6 === 0 || i === pts.length - 1).map((p) => [p.at, p.v]) };
  };
  const out: Any = { region, label: regionLabel(region) };
  const [acct, bounce, complaint] = await Promise.allSettled([accountStatus(region), metric("Reputation.BounceRate"), metric("Reputation.ComplaintRate")]);
  if (acct.status === "fulfilled") Object.assign(out, { enforcement: acct.value.enforcement || null, sending: acct.value.sending, sent_24h: acct.value.sent_24h, max_24h: acct.value.max_24h });
  if (bounce.status === "fulfilled") out.bounce = bounce.value;
  if (complaint.status === "fulfilled") out.complaint = complaint.value;
  const err = [bounce, complaint].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (err) {
    const e = err.reason;
    out.error = e instanceof AwsError && /AccessDenied|not authorized/i.test(`${e.code} ${e.message}`)
      ? "Delivrie's AWS user can't read CloudWatch yet. Add cloudwatch:GetMetricStatistics to its IAM policy."
      : String(e?.message || e);
  }
  return out;
}
