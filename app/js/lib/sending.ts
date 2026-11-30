// Emails held for approval and the team-wide "Pause all sending" switch (server side: supabase/functions/delivrie/
// guardrails.ts). Shown as a banner on the Emails page and as a card in Settings → Team.
import { api } from "./sb.js";
import { esc, icon, toast, errToast, confirmModal, modal, ago } from "./ui.js";

type Held = { id: string; to: string[]; subject: string; created_at: string; held_reason: "approval" | "paused"; recipients: number; api_key: string | null };

async function load() {
  const [s, h] = await Promise.all([api("GET", "/sending"), api("GET", "/emails/held")]);
  return { s, approvals: (h.data as Held[]).filter((e) => e.held_reason === "approval") };
}

function review(list: Held[], done: () => void) {
  const row = (e: Held) => `<tr data-hid="${e.id}"><td style="max-width:220px"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((e.to || []).join(", "))}</div>${e.recipients > 1 ? `<div class="dim" style="font-size:calc(11.5px + var(--fs-up, 0px))">${e.recipients} recipients</div>` : ""}</td>
    <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.subject || "(no subject)")}</td><td class="dim">${esc(e.api_key || "")}</td><td class="r muted">${esc(ago(e.created_at))}</td></tr>`;
  const total = list.reduce((n, e) => n + (e.recipients || 0), 0);
  modal({ title: "Emails waiting for approval", size: "xl",
    body: `<p class="desc">An API key with an approval limit tried to send ${list.length === 1 ? "this" : "these"}: ${list.length.toLocaleString("en-US")} ${list.length === 1 ? "email" : "emails"} to ${total.toLocaleString("en-US")} ${total === 1 ? "recipient" : "recipients"}. Nothing has been sent. Approve to send them now (scheduled ones keep their time), or discard them.</p>
      <div class="table-wrap" style="max-height:340px;overflow:auto"><table class="t"><thead><tr><th>To</th><th>Subject</th><th>API key</th><th class="r">Held</th></tr></thead><tbody>${list.slice(0, 500).map(row).join("")}</tbody></table></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Close</button><button class="btn btn-secondary" data-discard>${icon("trash", 12)} Discard all</button><button class="btn btn-primary" data-approve>${icon("check", 12)} Approve and send all</button>`,
    onMount(m, close) {
      (m.querySelector("[data-approve]") as HTMLButtonElement).onclick = async () => {
        try { const r = await api("POST", "/emails/held/approve", { all: true }); toast(`${r.approved} emails approved and sending`); close(true); done(); } catch (e) { errToast(e); }
      };
      (m.querySelector("[data-discard]") as HTMLButtonElement).onclick = async () => {
        if (!(await confirmModal({ title: "Discard held emails", desc: `${list.length.toLocaleString("en-US")} emails will be canceled and never sent.`, confirm: "Discard", danger: true }))) return;
        try { const r = await api("POST", "/emails/held/discard", { all: true }); toast(`${r.discarded} emails discarded`); close(true); done(); } catch (e) { errToast(e); }
      };
    } });
}

async function setPaused(on: boolean, done: () => void) {
  if (on && !(await confirmModal({ title: "Pause all sending", desc: "The API will refuse new emails, and anything already queued (automations, scheduled emails, broadcasts) waits as Held until a person resumes sending here. Use it if a key or an agent is sending what it shouldn’t.", confirm: "Pause sending", danger: true }))) return;
  try {
    const r = await api("POST", on ? "/sending/pause" : "/sending/resume");
    toast(on ? "All sending paused" : `Sending resumed${r.released ? `: ${r.released} held emails are going out` : ""}`);
    done();
  } catch (e) { errToast(e); }
}

/** A banner for the Emails page: shown only while sending is paused or emails wait for approval. */
export async function sendingBanner(el: HTMLElement, refresh: () => void) {
  let d;
  try { d = await load(); } catch { el.innerHTML = ""; return; }
  const redo = () => { sendingBanner(el, refresh); refresh(); };
  const parts: string[] = [];
  if (d.s.paused) parts.push(`<div class="banner warn">${icon("pause", 14)}<span>All sending is paused${d.s.paused_by ? ` by ${esc(d.s.paused_by)}` : ""}, ${esc(ago(d.s.paused_at))}. New sends are refused and queued emails wait as Held.</span><button class="btn btn-secondary btn-sm" data-resume>${icon("play", 12)} Resume sending</button></div>`);
  if (d.approvals.length) parts.push(`<div class="banner warn">${icon("shield", 14)}<span>${d.approvals.length.toLocaleString("en-US")} ${d.approvals.length === 1 ? "email is" : "emails are"} waiting for your approval.</span><button class="btn btn-secondary btn-sm" data-review>Review</button></div>`);
  el.innerHTML = parts.join("");
  el.querySelector<HTMLButtonElement>("[data-resume]")?.addEventListener("click", () => setPaused(false, redo));
  el.querySelector<HTMLButtonElement>("[data-review]")?.addEventListener("click", () => review(d.approvals, redo));
}

/** Settings → Team: the pause switch, with the count of held emails. */
export async function sendingCard(el: HTMLElement) {
  let d;
  try { d = await load(); } catch { el.innerHTML = ""; return; }
  const redo = () => sendingCard(el);
  el.innerHTML = `<h3 class="section-title">Sending</h3><div class="card card-pad row-flex" style="gap:14px;margin-bottom:22px"><div class="grow">
      <div style="font-weight:500">${d.s.paused ? "All sending is paused" : "Pause all sending"}</div>
      <div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">${d.s.paused
        ? `Paused${d.s.paused_by ? ` by ${esc(d.s.paused_by)}` : ""} ${esc(ago(d.s.paused_at))}. ${d.s.held ? `${d.s.held.toLocaleString("en-US")} emails are held.` : "Nothing is waiting."} Only a person signed in here can resume.`
        : "An emergency stop: the API refuses new emails and queued ones wait until you resume. Any full access key can pause too, so a script or an agent can stop itself."}</div>
      ${d.approvals.length ? `<div style="margin-top:6px"><a href="/emails">${d.approvals.length.toLocaleString("en-US")} emails waiting for approval</a></div>` : ""}</div>
    ${d.s.paused ? `<button class="btn btn-primary btn-sm" data-resume>${icon("play", 12)} Resume sending</button>` : `<button class="btn btn-secondary btn-sm" data-pause>${icon("pause", 12)} Pause sending</button>`}</div>`;
  el.querySelector<HTMLButtonElement>("[data-pause]")?.addEventListener("click", () => setPaused(true, redo));
  el.querySelector<HTMLButtonElement>("[data-resume]")?.addEventListener("click", () => setPaused(false, redo));
}
