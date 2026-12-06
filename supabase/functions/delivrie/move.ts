// Moving all of a domain's mail to Delivrie from another provider (Zoho, Google Workspace, Microsoft 365…).
//
// Delivrie can't change anyone's DNS, so moving is the customer's choice and their change: they pick "Move all mail
// to Delivrie" on the Receiving page, Delivrie switches receiving to the domain itself and shows the records to
// change, then watches public DNS and emails the team's admins as it goes:
//
//   waiting  the old provider's MX records are still the only ones
//   mixed    Delivrie's MX is there but the old provider's is too, so some mail still goes there
//   done     only Delivrie's MX is left: everything for the domain arrives in Delivrie
//   stalled  nothing changed for two days (one reminder)
//
// "Go back" puts receiving back on in.<domain> and lists the provider's records to restore.
import { type Any, db, HttpError } from "./util.ts";
import { doh, mailProviderName, otherMailServers, updateDomainConfig, verifyDomain } from "./ses.ts";

const STALL_MS = 2 * 86400e3;
const ours = (mx: string[]) => mx.some((v) => /inbound-smtp\.[a-z0-9-]+\.amazonaws\.com\.?$/i.test(v.split(/\s+/).pop() || ""));

/** Where the move stands, from the domain's public MX records right now. */
export async function moveState(d: Any) {
  const [mx, others] = await Promise.all([doh(d.name, "MX"), otherMailServers(d.name)]);
  const delivrie = ours(mx);
  return { delivrie, others, status: delivrie && !others.length ? "done" : delivrie ? "mixed" : "waiting" };
}

export async function startMove(d: Any) {
  if (!d.receiving_enabled) throw new HttpError(422, "validation_error", "Turn on receiving for this domain first");
  const others = await otherMailServers(d.name);
  const now = new Date().toISOString();
  const updated = await updateDomainConfig(d, { receiving_subdomain: "" });
  const move = { status: others.length ? "waiting" : "done", provider: mailProviderName(others), servers: others, started_at: now, done_at: others.length ? null : now, notified: [] as string[] };
  await db.from("domains").update({ receiving_move: move }).eq("id", d.id);
  return { ...updated, receiving_move: move };
}

export async function cancelMove(d: Any) {
  const servers: string[] = d.receiving_move?.servers || [];
  const updated = await updateDomainConfig(d, { receiving_subdomain: "in" });
  await db.from("domains").update({ receiving_move: null }).eq("id", d.id);
  return { ...updated, receiving_move: null, restore: servers };
}

/** Re-checks DNS for a domain being moved, updates it, and says what changed (for the dashboard and the scheduler). */
export async function checkMove(d: Any) {
  const m = d.receiving_move;
  if (!m || m.status === "done") return { domain: d, changed: null as string | null };
  const s = await moveState(d);
  let status = s.status;
  if (status === "waiting" && Date.now() - new Date(m.started_at).getTime() > STALL_MS) status = "stalled";
  const next = { ...m, status, current_servers: s.others, checked_at: new Date().toISOString(), ...(status === "done" ? { done_at: new Date().toISOString() } : {}) };
  await db.from("domains").update({ receiving_move: next }).eq("id", d.id);
  // Once Delivrie's MX is public, verify so the record shows Verified and mail is accepted.
  let row = { ...d, receiving_move: next };
  if (s.delivrie) row = { ...(await verifyDomain(row).catch(() => row)), receiving_move: next };
  return { domain: row, changed: status !== m.status ? status : null };
}

/** The scheduler: checks every move in progress, and emails the admins once per stage. */
export async function moveCron(send: (teamId: string, subject: string, text: string) => Promise<unknown>, appUrl: string) {
  const { data } = await db.from("domains").select("*").not("receiving_move", "is", null).limit(50);
  for (const d of data || []) {
    const m = d.receiving_move;
    if (!m || m.status === "done" && (m.notified || []).includes("done")) continue;
    try {
      const { domain, changed } = await checkMove(d);
      const st = domain.receiving_move?.status;
      const notified: string[] = domain.receiving_move?.notified || [];
      if (!st || notified.includes(st) || (!changed && st !== "done")) continue;
      const provider = m.provider || "your previous provider";
      const link = `${appUrl}/domains/${d.id}/receiving`;
      const msg: Record<string, [string, string]> = {
        mixed: [`Almost there: remove ${provider}'s records for ${d.name}`, `We can see Delivrie's MX record on ${d.name}, but ${provider}'s are still there too (${(domain.receiving_move.current_servers || []).join(", ")}). While both are there, some mail still goes to ${provider}.\n\nDelete ${provider}'s MX records at your DNS provider to finish moving. Steps: ${link}`],
        done: [`All mail for ${d.name} now comes to Delivrie`, `${d.name} now points only at Delivrie, so every email sent to an address @${d.name} arrives in Delivrie. ${provider} no longer receives mail for it.\n\nRead it in the Inbox, or create inboxes for the addresses you use: ${link}`],
        stalled: [`${d.name} still gets its mail through ${provider}`, `You chose to move ${d.name}'s mail to Delivrie two days ago, but its DNS still points only at ${provider}, so nothing has arrived in Delivrie yet.\n\nTo finish, delete ${provider}'s MX records and add Delivrie's. Or, to keep ${provider}, choose Go back on the Receiving page. Steps: ${link}`],
      };
      if (!msg[st]) continue;
      await send(d.team_id, msg[st][0], msg[st][1]);
      await db.from("domains").update({ receiving_move: { ...domain.receiving_move, notified: [...notified, st] } }).eq("id", d.id);
    } catch (e) { console.error("move cron", d.name, e); }
  }
}
