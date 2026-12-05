// Guardrails for API keys, mainly ones handed to AI agents. Every rule is optional and set per key:
//
//   daily_limit / monthly_limit  at most this many emails a day (UTC) / calendar month from this key → 429 key_limit_reached
//   expires_at                   the key stops working after this time → 401 api_key_expired (checked in authenticate)
//   recipient_rule               "contacts": only the team's contacts and people who've emailed it; "domains": only addresses at
//                                recipient_domains (subdomains included). The test addresses always work. → 403 restricted_api_key
//   approval_over                a send to more recipients than this (to + cc + bcc, across a whole batch) is saved as
//                                "held" until a person approves it in the dashboard. A key can never approve its own sends.
//
// Plus a team-wide switch: Settings → "Pause all sending" (teams.sending_held_at). While it's on, the API refuses new
// sends with 403 sending_held, and anything already queued (automations, scheduled emails, broadcasts) is held, not
// sent, until it's turned off.
import { type Any, asArray, bad, db, domainOf, emailOnly, HttpError } from "./util.ts";
import { TEST_ADDRESSES } from "./send.ts";

export type KeyRules = {
  id: string; name?: string; daily_limit?: number | null; monthly_limit?: number | null; expires_at?: string | null;
  recipient_rule?: "any" | "contacts" | "domains"; recipient_domains?: string[]; approval_over?: number | null;
};

const recipientsOf = (r: Any): string[] => [...(r.to || []), ...(r.cc || []), ...(r.bcc || [])].map((a: string) => emailOnly(a).toLowerCase());

/** Checks an API key's limits and recipient rule for these prepared email rows, and marks the rows that need approval. */
export async function applyKeyRules(key: KeyRules | null, teamId: string, rows: Any[]) {
  if (!key) return { held: false };
  for (const r of rows) r.api_key_id = key.id;
  const label = key.name ? `The API key "${key.name}"` : "This API key";

  // Limits: count what this key already sent today / this month, including held emails.
  const now = new Date();
  const count = async (from: Date) => (await db.from("emails").select("id", { count: "exact", head: true }).eq("api_key_id", key.id).gte("created_at", from.toISOString())).count || 0;
  if (key.daily_limit) {
    const used = await count(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())));
    if (used + rows.length > key.daily_limit) throw new HttpError(429, "key_limit_reached", `${label} can send ${key.daily_limit.toLocaleString("en-US")} emails a day and has sent ${used.toLocaleString("en-US")} today. It resets at midnight UTC, or raise the limit in API keys.`);
  }
  if (key.monthly_limit) {
    const used = await count(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    if (used + rows.length > key.monthly_limit) throw new HttpError(429, "key_limit_reached", `${label} can send ${key.monthly_limit.toLocaleString("en-US")} emails a month and has sent ${used.toLocaleString("en-US")} this month. Raise the limit in API keys.`);
  }

  // Recipient rule. The test addresses always pass, so an agent can be tried out safely.
  const rule = key.recipient_rule || "any";
  const everyone = [...new Set(rows.flatMap(recipientsOf))].filter((a) => !TEST_ADDRESSES[a]);
  if (rule === "domains") {
    const allowed = (key.recipient_domains || []).map((d) => d.toLowerCase().replace(/^@/, ""));
    const out = everyone.filter((a) => { const d = domainOf(a); return !allowed.some((x) => d === x || d.endsWith("." + x)); });
    if (out.length) throw new HttpError(403, "restricted_api_key", `${label} can only send to addresses at ${allowed.join(", ") || "no domains yet"}. Not allowed: ${out.slice(0, 5).join(", ")}${out.length > 5 ? ` and ${out.length - 5} more` : ""}.`);
  } else if (rule === "contacts" && everyone.length) {
    const known = new Set<string>();
    for (let i = 0; i < everyone.length; i += 200) {
      const { data } = await db.from("contacts").select("email").eq("team_id", teamId).in("email", everyone.slice(i, i + 200));
      for (const r of data || []) known.add(String(r.email).toLowerCase());
    }
    let out = everyone.filter((a) => !known.has(a));
    // People who've emailed the team count too, so an inbox agent can answer someone new.
    if (out.length && out.length <= 50) {
      const wrote = await Promise.all(out.map(async (a) => (await db.from("emails").select("id").eq("team_id", teamId).eq("direction", "inbound").ilike("from", `%${a.replace(/[%_\\]/g, "\\$&")}%`).limit(1)).data?.length ? a : null));
      out = out.filter((a) => !wrote.includes(a));
    }
    if (out.length) throw new HttpError(403, "restricted_api_key", `${label} can only send to your contacts and people who've emailed you. Not allowed: ${out.slice(0, 5).join(", ")}${out.length > 5 ? ` and ${out.length - 5} more` : ""}. Add them in Contacts first.`);
  }

  // Big sends wait for a person.
  const total = rows.reduce((n, r) => n + recipientsOf(r).length, 0);
  if (key.approval_over && total > key.approval_over) {
    for (const r of rows) { r.status = "held"; r.held_reason = "approval"; }
    return { held: true };
  }
  return { held: false };
}

/** Refuses broadcasts from a key whose approval threshold the audience is over: a person sends those from the dashboard. */
export function checkBroadcastApproval(key: KeyRules | null, recipients: number) {
  if (!key?.approval_over || recipients <= key.approval_over) return;
  throw new HttpError(403, "approval_required", `This broadcast goes to ${recipients.toLocaleString("en-US")} people, more than the ${key.approval_over.toLocaleString("en-US")} this API key may send to without approval. A person on your team can send it from Broadcasts in the dashboard.`);
}

export const hasGuardrails = (k: Any) => !!k && !!(k.daily_limit || k.monthly_limit || k.expires_at || (k.recipient_rule && k.recipient_rule !== "any") || k.approval_over);

/** Only a person signed in to the dashboard may approve held emails or resume sending: never an API key or connected app. */
export function needPerson(c: Any) {
  if (c.apiKey || c.app || !c.userId) throw new HttpError(403, "approval_required", "Only a person signed in to the Delivrie dashboard can do this. API keys and connected apps can't approve their own sends.");
}

/** Held emails: approve (back to the queue, or to their scheduled time) or discard. */
export async function releaseHeld(teamId: string, ids: string[] | "all", action: "approve" | "discard", by: string) {
  let q = db.from("emails").select("id,scheduled_at").eq("team_id", teamId).eq("status", "held").eq("held_reason", "approval");
  if (ids !== "all") {
    if (!ids.length) throw bad("Pass `ids`, or `all: true`");
    q = q.in("id", ids.slice(0, 1000));
  }
  const { data } = await q.limit(5000);
  const list = data || [];
  if (!list.length) return { count: 0, ids: [] as string[] };
  const now = Date.now();
  const at = (e: Any) => e.scheduled_at && new Date(e.scheduled_at).getTime() > now;
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    if (action === "discard") {
      await db.from("emails").update({ status: "canceled", held_reason: null }).in("id", chunk.map((e: Any) => e.id)).eq("status", "held");
    } else {
      const later = chunk.filter(at).map((e: Any) => e.id), nowIds = chunk.filter((e: Any) => !at(e)).map((e: Any) => e.id);
      if (later.length) await db.from("emails").update({ status: "scheduled", held_reason: null }).in("id", later).eq("status", "held");
      if (nowIds.length) await db.from("emails").update({ status: "queued", held_reason: null }).in("id", nowIds).eq("status", "held");
    }
  }
  await db.from("email_events").insert(list.map((e: Any) => ({ email_id: e.id, team_id: teamId, type: action === "discard" ? "canceled" : "approved", data: { by } })));
  return { count: list.length, ids: list.map((e: Any) => e.id) };
}

/** Pause or resume all sending for the team. Resuming puts emails held by the pause back in the queue. */
export async function setSendingHeld(teamId: string, on: boolean, by: string) {
  if (on) {
    await db.from("teams").update({ sending_held_at: new Date().toISOString(), sending_held_by: by }).eq("id", teamId).is("sending_held_at", null);
    // Anything already queued is held now rather than sent.
    await db.from("emails").update({ status: "held", held_reason: "paused" }).eq("team_id", teamId).eq("status", "queued").eq("direction", "outbound");
    return { paused: true };
  }
  await db.from("teams").update({ sending_held_at: null, sending_held_by: null }).eq("id", teamId);
  const { data } = await db.from("emails").update({ status: "queued", held_reason: null }).eq("team_id", teamId).eq("status", "held").eq("held_reason", "paused").select("id");
  return { paused: false, released: (data || []).length, ids: (data || []).map((e: Any) => e.id) };
}

// ---------------------------------------------------------------- the key fields
export const KEY_COLUMNS = "id,name,prefix,permission,domain_id,inbox_id,pod_id,last_used_at,created_at,daily_limit,monthly_limit,expires_at,recipient_rule,recipient_domains,approval_over";
/**
 * The optional guardrails a key can carry (see guardrails.ts), read from a create or update body. Only fields that
 * were passed are returned; pass null to clear one.
 */
export function keyRulesFrom(b: Any) {
  const out: Any = {};
  const count = (k: string) => {
    if (!(k in (b || {}))) return;
    const v = b[k];
    if (v === null || v === "" || v === 0) { out[k] = null; return; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 10_000_000) throw bad(`\`${k}\` must be a whole number from 1 to 10,000,000, or null for no limit`);
    out[k] = n;
  };
  count("daily_limit"); count("monthly_limit"); count("approval_over");
  if ("expires_at" in (b || {})) {
    if (!b.expires_at) out.expires_at = null;
    else {
      const t = new Date(b.expires_at);
      if (isNaN(t.getTime())) throw bad("`expires_at` must be an ISO 8601 date, like 2026-12-31T00:00:00Z");
      if (t.getTime() <= Date.now()) throw bad("`expires_at` must be in the future");
      out.expires_at = t.toISOString();
    }
  }
  if ("recipient_rule" in (b || {})) {
    const r = b.recipient_rule || "any";
    if (!["any", "contacts", "domains"].includes(r)) throw bad("`recipient_rule` must be any, contacts or domains");
    out.recipient_rule = r;
  }
  if ("recipient_domains" in (b || {})) {
    const list = asArray(b.recipient_domains).map((d: string) => String(d).trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
    if (list.some((d: string) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) throw bad("`recipient_domains` must be domain names, like example.com");
    out.recipient_domains = [...new Set(list)].slice(0, 50);
  }
  if (out.recipient_rule === "domains" && "recipient_domains" in out && !out.recipient_domains.length) throw bad("Add at least one domain to `recipient_domains`, or choose another `recipient_rule`");
  return out;
}
