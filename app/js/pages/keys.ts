import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, toast, errToast, menu, modal, formModal, confirmModal, emptyState, skeletonRows, badge, selectHtml, bindSelects, codeBlock, drawer, on } from "../lib/ui.js";

const T = () => state.team.id;

// ------------------------------------------------------------ guardrails (see supabase/functions/delivrie/guardrails.ts)
const KEY_COLS = "id,name,prefix,permission,domain_id,inbox_id,pod_id,last_used_at,created_at,daily_limit,monthly_limit,expires_at,recipient_rule,recipient_domains,approval_over";
const n = (v) => Number(v).toLocaleString("en-US");
function guardBadges(k) {
  const out = [];
  if (k.expires_at) out.push(new Date(k.expires_at) <= new Date() ? badge("Expired", "red") : `<span title="${esc(fmtDateTime(k.expires_at))}">${badge("Expires " + ago(k.expires_at).replace(/ ago$/, ""), "gray")}</span>`);
  if (k.daily_limit) out.push(badge(`${n(k.daily_limit)}/day`, "gray"));
  if (k.monthly_limit) out.push(badge(`${n(k.monthly_limit)}/month`, "gray"));
  if (k.recipient_rule === "contacts") out.push(badge("Contacts only", "gray"));
  if (k.recipient_rule === "domains") out.push(`<span title="${esc((k.recipient_domains || []).join(", "))}">${badge("Set domains only", "gray")}</span>`);
  if (k.approval_over) out.push(badge(`Approval over ${n(k.approval_over)}`, "gray"));
  return out.join(" ");
}
const toDateInput = (iso) => iso ? new Date(iso).toISOString().slice(0, 10) : "";
function guardFields(k: any = {}) {
  const rule = k.recipient_rule || "any";
  return `<details class="guard" ${k.id ? "open" : ""}><summary style="cursor:pointer;font-weight:500;margin:4px 0 10px">Guardrails <span class="dim" style="font-weight:400">· for keys you give an AI agent</span></summary>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      <div class="field"><label>Emails per day</label><input class="input" name="daily_limit" inputmode="numeric" placeholder="No limit" value="${k.daily_limit || ""}"></div>
      <div class="field"><label>Emails per month</label><input class="input" name="monthly_limit" inputmode="numeric" placeholder="No limit" value="${k.monthly_limit || ""}"></div>
    </div>
    <div class="field"><label>Who it can email</label>
      <label class="radio-card"><input type="radio" name="rule" value="any" ${rule === "any" ? "checked" : ""}><div><div style="font-weight:500">Anyone</div></div></label>
      <label class="radio-card"><input type="radio" name="rule" value="contacts" ${rule === "contacts" ? "checked" : ""}><div><div style="font-weight:500">Only your contacts</div><div class="hint">And people who’ve emailed you, so an inbox agent can reply.</div></div></label>
      <label class="radio-card"><input type="radio" name="rule" value="domains" ${rule === "domains" ? "checked" : ""}><div><div style="font-weight:500">Only these domains</div><div class="hint">For example your own company’s domain while you test.</div></div></label>
      <input class="input ${rule === "domains" ? "" : "hidden"}" name="recipient_domains" placeholder="example.com, example.org" value="${esc((k.recipient_domains || []).join(", "))}" style="margin-top:6px">
      <div class="hint">The test addresses (like delivered@test.delivrie.io) always work.</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      <div class="field"><label>Hold sends to more than</label><input class="input" name="approval_over" inputmode="numeric" placeholder="Never hold" value="${k.approval_over || ""}"><div class="hint">Recipients. Bigger sends wait in Emails for a person to approve.</div></div>
      <div class="field"><label>Expires</label><input class="input" type="date" name="expires_at" value="${toDateInput(k.expires_at)}" min="${new Date(Date.now() + 86400e3).toISOString().slice(0, 10)}"><div class="hint">Leave empty to never expire.</div></div>
    </div></details>`;
}
function bindGuard(m) {
  m.querySelectorAll("input[name=rule]").forEach((r) => r.onchange = () => m.querySelector("[name=recipient_domains]").classList.toggle("hidden", m.querySelector("input[name=rule]:checked").value !== "domains"));
}
function readGuard(m) {
  const num = (name) => { const v = m.querySelector(`[name=${name}]`).value.replace(/[,\s]/g, ""); return v ? Number(v) : null; };
  const rule = m.querySelector("input[name=rule]:checked").value;
  const exp = m.querySelector("[name=expires_at]").value;
  return { daily_limit: num("daily_limit"), monthly_limit: num("monthly_limit"), approval_over: num("approval_over"), recipient_rule: rule,
    recipient_domains: rule === "domains" ? m.querySelector("[name=recipient_domains]").value.split(/[\s,]+/).filter(Boolean) : [],
    expires_at: exp ? new Date(exp + "T23:59:59Z").toISOString() : null };
}

// ------------------------------------------------------------ API keys
export async function apiKeys(ctx) {
  ctx.crumb("key", "API keys");
  const root = ctx.root;
  const { data: domains } = await sb.from("domains").select("id,name").eq("team_id", T());
  const dn = Object.fromEntries((domains || []).map((d) => [d.id, d.name]));
  let inboxes = [];
  try { inboxes = (await api("GET", "/inboxes")).data || []; } catch { /* the page still works without them */ }
  const ib = Object.fromEntries(inboxes.map((i) => [i.id, i.address]));
  let pods = [];
  try { pods = (await api("GET", "/pods")).data || []; } catch { /* the page still works without them */ }
  const pn = Object.fromEntries(pods.map((p) => [p.id, p.name]));
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>API keys</h1><div class="actions"><a class="btn btn-ghost" href="/docs#api-keys">${icon("book", 13)} Docs</a><button class="btn btn-primary" data-new>${icon("plus", 13)} Create API key</button></div></div><div data-body></div></div>`;
  const body = root.querySelector("[data-body]");
  let rows = [];
  async function load() {
    body.innerHTML = `<div class="table-wrap"><table class="t"><tbody>${skeletonRows(5, 3)}</tbody></table></div>`;
    const { data, error } = await sb.from("api_keys").select(KEY_COLS).eq("team_id", T()).order("created_at", { ascending: false });
    if (error) throw error; rows = data;
    body.innerHTML = rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Token</th><th>Permission</th><th>Last used</th><th>Guardrails</th><th class="r">Created</th><th></th></tr></thead><tbody>${rows.map((k) => `<tr><td><div class="cell">${icon("key", 13, "dim")}${esc(k.name)}</div></td><td class="mono dim">${esc(k.prefix)}•••••••••••</td><td>${k.pod_id ? `${badge("One pod", "purple")} <span class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(pn[k.pod_id] || "deleted pod")}</span>` : k.inbox_id ? `${badge("One inbox", "purple")} <span class="dim mono" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(ib[k.inbox_id] || "deleted inbox")}</span>` : k.permission === "full" ? badge("Full access", "yellow") : badge("Sending access", "blue")}${k.domain_id ? ` <span class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(dn[k.domain_id] || "deleted domain")}</span>` : ""}</td><td class="muted">${k.last_used_at ? ago(k.last_used_at) : "Never"}</td><td style="white-space:normal"><div style="display:flex;flex-wrap:wrap;gap:4px">${guardBadges(k) || `<span class="dim">None</span>`}</div></td><td class="r muted">${ago(k.created_at)}</td><td class="act"><button class="ibtn" aria-label="More actions" data-row="${k.id}">${icon("more")}</button></td></tr>`).join("")}</tbody></table></div>`
      : emptyState({ icon: "key", title: "No API keys yet", desc: "Create a key to send email and manage resources from your code.", action: `<button class="btn btn-primary" data-new>${icon("plus", 13)} Create API key</button>` });
  }
  const create = () => {
    modal({ title: "Create API key", body: `<div class="field"><label>Name</label><input class="input" name="name" placeholder="Production"></div>
      <div class="field"><label>Permission</label><label class="radio-card"><input type="radio" name="perm" value="full" checked><div><div style="font-weight:500">Full access</div><div class="hint">Create, read, update and delete everything.</div></div></label><label class="radio-card"><input type="radio" name="perm" value="sending"><div><div style="font-weight:500">Sending access</div><div class="hint">Only send emails. Best for production apps.</div></div></label><label class="radio-card"><input type="radio" name="perm" value="inbox"${inboxes.length ? "" : " disabled"}><div><div style="font-weight:500">One inbox</div><div class="hint">${inboxes.length ? "Read and answer one inbox and send from its address, nothing else. Best for giving an agent its own key." : `Create an inbox first in <a href="/inbox">Inbox</a>.`}</div></div></label></div>
${pods.length ? `<label class="radio-card" style="margin-top:-8px"><input type="radio" name="perm" value="pod"><div><div style="font-weight:500">One pod</div><div class="hint">Everything in one pod's inboxes, including making new inboxes in it. Best for a key per customer.</div></div></label>
      <div class="field hidden" data-podf><label>Pod</label>${selectHtml("pod", pods.map((p) => ({ value: p.id, label: `${p.name}${p.client_id ? ` (${p.client_id})` : ""}` })), pods[0]?.id || "")}</div>` : ""}
      <div class="field hidden" data-inboxf><label>Inbox</label>${selectHtml("inbox", inboxes.map((i) => ({ value: i.id, label: i.address })), inboxes[0]?.id || "")}<div class="hint" style="margin-top:6px">The key can only see this inbox's conversations and drafts, send from its address, and read emails to or from it.</div></div>
      <div class="field hidden" data-domf><label>Domain</label>${selectHtml("domain", [{ value: "", label: "All domains" }, ...(domains || []).map((d) => ({ value: d.id, label: d.name }))], "")}</div>
      ${guardFields()}`,
      foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Create</button>`,
      onMount(m, close) {
        bindSelects(m); bindGuard(m);
        m.querySelectorAll("input[name=perm]").forEach((r) => r.onchange = () => {
          const v = m.querySelector("input[name=perm]:checked").value;
          m.querySelector("[data-domf]").classList.toggle("hidden", v !== "sending");
          m.querySelector("[data-inboxf]").classList.toggle("hidden", v !== "inbox");
          m.querySelector("[data-podf]")?.classList.toggle("hidden", v !== "pod");
        });
        const go = async () => {
          const name = m.querySelector("[name=name]").value.trim(); if (!name) return toast("Name your key", "err");
          const perm = m.querySelector("input[name=perm]:checked").value;
          const inbox = perm === "inbox" ? m.querySelector("input[name=inbox]").value : null;
          const pod = perm === "pod" ? m.querySelector("input[name=pod]").value : null;
          if (perm === "inbox" && !inbox) return toast("Choose an inbox", "err");
          try { const r = await api("POST", "/api-keys", { name, permission: perm === "inbox" || perm === "pod" ? "full" : perm, domain_id: perm === "sending" ? m.querySelector("input[name=domain]").value || null : null, ...(inbox ? { inbox } : {}), ...(pod ? { pod } : {}), ...readGuard(m) }); close(true); reveal(name, r.token); load(); }
          catch (e) { errToast(e); }
        };
        m.querySelector("[data-ok]").onclick = go;
        m.querySelector("[name=name]").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      } });
  };
  function reveal(name, token) {
    modal({ title: "View API key", dismissable: false, body: `<p class="desc">Copy <b>${esc(name)}</b> now. For your security you won’t be able to see it again.</p><div class="input-wrap"><input class="input mono" readonly value="${esc(token)}" style="padding-right:36px"><span class="trail"><button class="ibtn" data-copy="${esc(token)}" data-copy-msg="API key copied">${icon("copy")}</button></span></div><div class="banner warn" style="margin:0">${icon("lock", 13)} Store it in an environment variable — never commit it or use it in browser code.</div>`,
      foot: `<button class="btn btn-primary" data-cancel>Done</button>` });
  }
  on(root, "click", "[data-new]", create);
  on(root, "click", "[data-row]", (_e, b) => { const k = rows.find((x) => x.id === b.dataset.row); menu(b, [
    { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename API key", fields: [{ name: "name", label: "Name", value: k.name }], validate: (v) => v.name, async onSubmit(v) { const { error } = await sb.from("api_keys").update({ name: v.name }).eq("id", k.id); if (error) throw error; toast("Renamed"); load(); } }) },
    { label: "Guardrails", icon: "shield", onClick: () => editGuard(k) },
    { label: "View logs", icon: "list", onClick: () => ctx.navigate(`/logs?key=${k.id}`) },
    { label: "Copy ID", icon: "copy", onClick: () => navigator.clipboard.writeText(k.id).then(() => toast("ID copied")) },
    { sep: true }, { label: "Delete", icon: "trash", danger: true, onClick: async () => { if (!(await confirmModal({ title: "Delete API key", desc: `Requests using <b>${esc(k.name)}</b> will fail immediately. This can’t be undone.`, confirm: "Delete key", typed: k.name }))) return; try { await api("DELETE", `/api-keys/${k.id}`); toast("API key deleted"); load(); } catch (e) { errToast(e); } } }], { align: "right" }); });
  function editGuard(k) {
    modal({ title: `Guardrails for ${esc(k.name)}`, body: `<p class="desc">Limits apply from the next request. Only a person signed in here can change them, never an API key.</p>${guardFields(k)}`,
      foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Save</button>`,
      onMount(m, close) {
        bindGuard(m);
        m.querySelector("[data-ok]").onclick = async () => {
          try { await api("PATCH", `/api-keys/${k.id}`, readGuard(m)); close(true); toast("Guardrails saved"); load(); }
          catch (e) { errToast(e); }
        };
      } });
  }
  if (ctx.query.new) { history.replaceState({}, "", "/api-keys"); create(); }
  await load();
}

// ------------------------------------------------------------ webhooks
export const EVENTS: [group: string, events: string[]][] = [
  ["Email", ["email.sent", "email.delivered", "email.delivery_delayed", "email.bounced", "email.complained", "email.opened", "email.clicked", "email.failed", "email.received"]],
  ["Contact", ["contact.created", "contact.updated", "contact.deleted", "contact.import.completed"]],
  ["Domain", ["domain.created", "domain.updated"]],
  ["Broadcast", ["broadcast.created", "broadcast.updated", "broadcast.scheduled", "broadcast.canceled", "broadcast.sending", "broadcast.sent", "broadcast.deleted"]],
  ["Inbox", ["inbox.email.received", "inbox.email.sent", "inbox.email.flagged", "inbox.thread.updated", "inbox.thread.labeled", "inbox.draft.created", "inbox.draft.sent", "inbox.draft.discarded", "inbox.note.created", "inbox.agent.completed", "inbox.agent.failed", "inbox.calendar.invite", "inbox.calendar.cancelled", "inbox.calendar.responded", "inbox.created", "inbox.updated", "inbox.deleted"]],
  ["Pod", ["pod.created", "pod.deleted"]],
];
const ALL = EVENTS.flatMap(([, e]) => e);

export async function webhooks(ctx) {
  ctx.crumb("webhook", "Webhooks");
  const root = ctx.root;
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>Webhooks</h1><div class="actions"><a class="btn btn-ghost" href="/docs#webhooks">${icon("book", 13)} Docs</a><button class="btn btn-primary" data-new>${icon("plus", 13)} Add webhook</button></div></div><div data-body></div></div>`;
  const body = root.querySelector("[data-body]");
  async function load() {
    const { data, error } = await sb.from("webhooks").select("id,endpoint,events,status,created_at").eq("team_id", T()).order("created_at", { ascending: false });
    if (error) throw error;
    body.innerHTML = data.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Endpoint</th><th>Status</th><th>Events</th><th class="r">Created</th></tr></thead><tbody>${data.map((w) => `<tr class="clickable" data-id="${w.id}"><td class="mono ellipsis" style="max-width:380px;font-size:calc(12.5px + var(--fs-up, 0px))">${esc(w.endpoint)}</td><td>${w.status === "enabled" ? badge("Enabled", "green") : badge("Disabled", "gray")}</td><td class="muted">${w.events.length === ALL.length ? "All events" : w.events.length === 1 ? esc(w.events[0]) : `${w.events.length} events`}</td><td class="r muted">${ago(w.created_at)}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState({ icon: "webhook", title: "No webhooks yet", desc: "Get a signed HTTP POST when emails are delivered, bounce, get opened, and more.", action: `<button class="btn btn-primary" data-new>${icon("plus", 13)} Add webhook</button>` });
  }
  on(root, "click", "tr[data-id]", (_e, tr) => ctx.navigate(`/webhooks/${tr.dataset.id}`));
  on(root, "click", "[data-new]", () => webhookModal(null, (id) => ctx.navigate(`/webhooks/${id}`)));
  if (ctx.query.new) { const ev = ctx.query.event; history.replaceState({}, "", "/webhooks"); webhookModal(ev ? { events: [ev] } : null, (id) => ctx.navigate(`/webhooks/${id}`)); }
  await load();
}

function webhookModal(w, done) {
  const sel = new Set(w?.events || ["email.delivered", "email.bounced", "email.complained"]);
  const editing = !!w?.id;
  modal({ title: editing ? "Edit webhook" : "Add webhook", size: "lg", body: `<div class="field"><label>Endpoint URL</label><input class="input mono" name="endpoint" placeholder="https://example.com/webhooks/delivrie" value="${esc(w?.endpoint || "")}"><span class="hint">Must be HTTPS and respond with a 2xx within 15 seconds.</span></div>
    <div class="field"><div class="row-flex"><label class="label">Events</label><span class="grow"></span><button class="btn btn-ghost btn-sm" data-allev>Select all</button></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;border:1px solid var(--border);border-radius:8px;padding:12px">${EVENTS.map(([g, list]) => `<div><div class="dim" style="font-size:calc(12px + var(--fs-up, 0px));margin-bottom:6px">${g}</div>${list.map((e) => `<label class="row-flex" style="padding:3px 0;font-size:calc(12.5px + var(--fs-up, 0px))"><input type="checkbox" class="checkbox" value="${e}" ${sel.has(e) ? "checked" : ""}><span class="mono">${e.split(".").slice(1).join(".")}</span></label>`).join("")}</div>`).join("")}</div></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>${editing ? "Save" : "Add webhook"}</button>`,
    onMount(m, close) {
      m.querySelector("[data-allev]").onclick = () => { const boxes = [...m.querySelectorAll(".checkbox")]; const all = boxes.every((b) => b.checked); boxes.forEach((b) => b.checked = !all); };
      m.querySelector("[data-ok]").onclick = async () => {
        const endpoint = m.querySelector("[name=endpoint]").value.trim(); const events = [...m.querySelectorAll(".checkbox:checked")].map((b) => b.value);
        if (!/^https:\/\/[^\s/]+\.[^\s]+/.test(endpoint)) return toast("Enter an https:// URL", "err");
        if (!events.length) return toast("Choose at least one event", "err");
        try {
          if (editing) { const { error } = await sb.from("webhooks").update({ endpoint, events }).eq("id", w.id); if (error) throw error; toast("Webhook saved"); close(true); done(w.id); }
          else { const r = await api("POST", "/webhooks", { endpoint, events }); toast("Webhook added"); close(true); done(r.id); }
        } catch (e) { errToast(e); }
      };
    } });
}

export async function webhook(ctx) {
  const id = ctx.params.id;
  const { data: w } = await sb.from("webhooks").select("*").eq("id", id).maybeSingle();
  if (!w) return ctx.navigate("/webhooks", { replace: true });
  ctx.crumb("webhook", w.endpoint.replace(/^https:\/\//, ""), ["Webhooks", "/webhooks"]);
  const root = ctx.root;
  let filter = "";
  root.innerHTML = `<div class="page wide"><div class="page-head"><div><div class="eyebrow">${w.status === "enabled" ? badge("Enabled", "green") : badge("Disabled", "gray")}</div><h1 class="mono ellipsis" style="font-size:18px;margin-top:6px;max-width:640px">${esc(w.endpoint)}</h1></div>
    <div class="actions"><button class="btn btn-secondary" data-test>${icon("zap", 13)} Send test event</button><button class="btn btn-secondary" data-edit>${icon("edit", 13)} Edit</button><button class="ibtn boxed" data-more>${icon("more")}</button></div></div>
    <div class="facts" style="grid-template-columns:2fr 1fr 1fr"><div><div class="k">Signing secret</div><div class="v row-flex"><span class="mono" data-secret>whsec_••••••••••••••••</span><button class="ibtn" data-reveal title="Reveal">${icon("eye", 13)}</button><button class="ibtn" data-copy="${esc(w.signing_secret)}" data-copy-msg="Signing secret copied">${icon("copy", 13)}</button></div></div><div><div class="k">Events</div><div class="v">${w.events.length === ALL.length ? "All events" : w.events.length + " events"}</div></div><div><div class="k">Created</div><div class="v">${fmtDateTime(w.created_at)}</div></div></div>
    <div class="row-flex" style="margin:22px 0 10px"><h3 class="section-title" style="margin:0">Deliveries</h3><span class="grow"></span><div class="seg-tabs" style="margin:0"><button class="seg-tab on" data-f="">All</button><button class="seg-tab" data-f="ok">Succeeded</button><button class="seg-tab" data-f="fail">Failed</button></div><button class="ibtn boxed" data-reload title="Refresh">${icon("refresh", 13)}</button></div>
    <div data-body></div>
    <h3 class="section-title">Verifying signatures</h3><p class="muted" style="margin-bottom:10px">Each request carries <span class="mono">webhook-id</span>, <span class="mono">webhook-timestamp</span> and <span class="mono">webhook-signature</span> headers (Standard Webhooks). Verify with the <span class="mono">standardwebhooks</span> or <span class="mono">svix</span> library:</p>
    ${codeBlock(`import { Webhook } from "standardwebhooks";\n\nconst wh = new Webhook(process.env.DELIVRIE_WEBHOOK_SECRET.replace("whsec_", ""));\n\nexport async function POST(req) {\n  const payload = await req.text();\n  const event = wh.verify(payload, Object.fromEntries(req.headers));\n  // event.type === "email.delivered" ...\n  return new Response("ok");\n}`)}</div>`;
  const body = root.querySelector("[data-body]");
  let rows = [];
  async function load() {
    body.innerHTML = `<div class="table-wrap"><table class="t"><tbody>${skeletonRows(5, 4)}</tbody></table></div>`;
    let q = sb.from("webhook_deliveries").select("id,event_id,event_type,status_code,attempts,delivered,next_attempt_at,created_at,updated_at").eq("webhook_id", id).order("created_at", { ascending: false }).limit(100);
    if (filter === "ok") q = q.eq("delivered", true); if (filter === "fail") q = q.eq("delivered", false);
    const { data, error } = await q; if (error) throw error; rows = data;
    body.innerHTML = rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Event</th><th>Status</th><th>Attempts</th><th>Event ID</th><th class="r">Created</th></tr></thead><tbody>${rows.map((d) => `<tr class="clickable" data-id="${d.id}"><td class="mono" style="font-size:calc(12.5px + var(--fs-up, 0px))">${esc(d.event_type)}</td><td>${d.delivered ? badge(String(d.status_code || 200), "green") : d.next_attempt_at ? badge(d.status_code ? `${d.status_code} · retrying` : "Retrying", "yellow") : badge(d.status_code ? String(d.status_code) : "Failed", "red")}</td><td class="muted">${d.attempts}</td><td class="mono dim" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(d.event_id)}</td><td class="r muted">${ago(d.created_at)}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState({ icon: "webhook", title: filter ? "Nothing here" : "No deliveries yet", desc: "Events matching this webhook show up here. Send a test event to try your endpoint." });
  }
  on(root, "click", "[data-f]", (_e, b) => { filter = b.dataset.f; root.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b)); load(); });
  on(root, "click", "[data-reload]", load);
  on(root, "click", "[data-reveal]", (_e, b) => { const s = root.querySelector("[data-secret]"); const shown = s.textContent.startsWith("whsec_•"); s.textContent = shown ? w.signing_secret : "whsec_••••••••••••••••"; b.innerHTML = icon(shown ? "eye-off" : "eye", 13); });
  on(root, "click", "[data-test]", async (_e, b) => { b.disabled = true; try { const r = await api("POST", `/webhooks/${id}/test`); toast(r.delivered ? `Test delivered (${r.status_code})` : `Your endpoint returned ${r.status_code || "no response"}`, r.delivered ? "ok" : "err"); load(); } catch (e) { errToast(e); } b.disabled = false; });
  on(root, "click", "[data-edit]", () => webhookModal(w, () => ctx.navigate(`/webhooks/${id}`, { replace: true })));
  on(root, "click", "[data-more]", (_e, b) => menu(b, [
    { label: w.status === "enabled" ? "Disable" : "Enable", icon: w.status === "enabled" ? "x-circle" : "check-circle", onClick: async () => { await sb.from("webhooks").update({ status: w.status === "enabled" ? "disabled" : "enabled" }).eq("id", id); toast(w.status === "enabled" ? "Webhook disabled" : "Webhook enabled"); ctx.navigate(`/webhooks/${id}`, { replace: true }); } },
    { label: "Copy ID", icon: "copy", onClick: () => navigator.clipboard.writeText(id).then(() => toast("ID copied")) },
    { sep: true }, { label: "Delete", icon: "trash", danger: true, onClick: async () => { if (!(await confirmModal({ title: "Delete webhook", desc: "We’ll stop sending events to this endpoint immediately.", confirm: "Delete" }))) return; await sb.from("webhooks").delete().eq("id", id); toast("Webhook deleted"); ctx.navigate("/webhooks"); } }], { align: "right" }));
  on(root, "click", "tr[data-id]", async (_e, tr) => {
    const { data: d } = await sb.from("webhook_deliveries").select("*").eq("id", tr.dataset.id).single();
    drawer({ title: esc(d.event_type), wide: true, body: `<div class="kv"><span class="k">Status</span><span>${d.delivered ? badge("Delivered", "green") : d.next_attempt_at ? badge("Retrying " + ago(d.next_attempt_at).replace(" ago", ""), "yellow") : badge("Failed", "red")}</span><span class="k">Response code</span><span>${d.status_code ?? "—"}</span><span class="k">Attempts</span><span>${d.attempts}</span><span class="k">Last attempt</span><span>${fmtDateTime(d.updated_at, true)}</span><span class="k">Event ID</span><span class="mono" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(d.event_id)}</span></div>
      <div><div class="label" style="margin-bottom:6px">Payload</div>${codeBlock(JSON.stringify(d.payload, null, 2), { lang: "json", max: 320 })}</div>
      <div><div class="label" style="margin-bottom:6px">Response</div>${d.response_body ? codeBlock(d.response_body, { lang: "txt", lines: false, max: 200 }) : '<p class="dim">No response body</p>'}</div>
      <div><button class="btn btn-secondary" data-replay>${icon("refresh", 13)} Replay</button></div>`,
      onMount(dr) { dr.querySelector("[data-replay]").onclick = async (e) => { const btn = e.currentTarget; btn.disabled = true; try { const r = await api("POST", `/webhook-deliveries/${d.id}/replay`); toast(r.delivered ? "Replayed successfully" : `Endpoint returned ${r.status_code || "no response"}`, r.delivered ? "ok" : "err"); load(); } catch (err) { errToast(err); } btn.disabled = false; }; } });
  });
  await load();
}


// Developers → MCP (Figma 744:3865): connect Claude, Cursor, Claude Code or any MCP client to Delivrie.
export async function mcpPage(ctx) {
  ctx.crumb("code", "MCP");
  const URL_ = `${location.origin}/api/mcp`;
  const cursor = `cursor://anysphere.cursor-deeplink/mcp/install?name=delivrie&config=${btoa(JSON.stringify({ url: URL_ }))}`;
  const cards = [
    ["C", "#d97757", "Claude", "Add as a connector", "claude"],
    ["Cu", "#f2f2f4", "Cursor", "One-click install", "cursor"],
    ["CC", "#d97757", "Claude Code", "Run one command", "code"],
    ["…", "#5f626c", "Other", "Use the server URL.", "other"],
  ];
  ctx.root.innerHTML = `<div class="page wide"><div class="page-head"><h1>MCP</h1><div class="actions"><a class="btn btn-ghost" href="/docs/mcp">${icon("plus", 12)} Docs</a></div></div>
    <div class="set-body mcp-p"><p class="muted" style="margin:0">Let AI agents send email, read logs and manage your audience.</p>
      <div class="mcp-cards">${cards.map(([a, c, n, d, k]) => `<div class="mcp-c"><span class="av" style="background:${c};color:${c === "#f2f2f4" ? "#141414" : "#fff"}">${a}</span><b>${n}</b><span class="muted">${d}</span><button class="btn btn-secondary btn-sm" data-mcp="${k}">Connect</button></div>`).join("")}</div>
      <div class="field"><span class="label">Server URL</span><div class="row-flex" style="gap:8px"><input class="input mono" readonly value="${esc(URL_)}"><button class="btn btn-secondary" data-copy-url>${icon("copy", 13)} Copy</button></div></div>
      <p class="hint">Sign-in happens in the browser with your Delivrie account, and you choose what the agent may do. You can revoke access any time in Connected apps.</p></div></div>`;
  const copy = (t, msg) => navigator.clipboard.writeText(t).then(() => toast(msg));
  ctx.root.querySelector("[data-copy-url]").addEventListener("click", () => copy(URL_, "Server URL copied"));
  ctx.root.querySelectorAll("[data-mcp]").forEach((b) => b.addEventListener("click", () => {
    const k = (b as HTMLElement).dataset.mcp;
    if (k === "cursor") { location.href = cursor; return; }
    const steps = k === "claude"
      ? `<ol class="steps-ol"><li>In Claude, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li><li>Name it Delivrie and paste the server URL.</li><li>Sign in with your Delivrie account and approve what Claude may do.</li></ol>${codeBlock(URL_)}<a class="btn btn-secondary" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open Claude ${icon("arrow-up-right", 12)}</a>`
      : k === "code" ? `<p class="desc">Run this in your terminal, then start Claude Code and sign in when it asks.</p>${codeBlock(`claude mcp add --transport http delivrie ${URL_}`, { lang: "sh" })}`
      : `<p class="desc">Add a remote MCP server in your client with this URL. It signs in with OAuth, or send <span class="mono">Authorization: Bearer dlv_…</span> with an API key.</p>${codeBlock(URL_)}`;
    modal({ title: `Connect ${cards.find((c) => c[4] === k)[2]}`, body: steps, foot: `<button class="btn btn-primary" data-cancel>Done</button>` });
  }));
}
