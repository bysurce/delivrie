import { attAttr } from "../lib/attachments.js";
import { sb, state, api, must, API_BASE } from "../lib/sb.js";
import { receivingIntro, setupModal, received } from "./receiving.js";
import { initials, esc, icon, statusIcon, statusCell, ago, fmtDateTime, num, plural, toast, errToast, menu, modal, drawer, codeBlock, emptyState, skeletonRows, pager, debounce, download, csv, copyText, selectHtml, bindSelects, TZ } from "../lib/ui.js";
import { sendingBanner } from "../lib/sending.js";

const RANGES = [["1", "Today"], ["2", "Yesterday"], ["3", "Last 3 days"], ["7", "Last 7 days"], ["15", "Last 15 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]];
const STATUSES = ["delivered", "opened", "clicked", "bounced", "complained", "delivery_delayed", "sent", "queued", "scheduled", "held", "failed", "canceled", "suppressed"];
const LABEL = { delivered: "Delivered", opened: "Opened", clicked: "Clicked", bounced: "Bounced", complained: "Complained", delivery_delayed: "Delayed", sent: "Sent", queued: "Queued", scheduled: "Scheduled", held: "Held", failed: "Failed", canceled: "Canceled", suppressed: "Suppressed", received: "Received" };
const PAGE = 20;

function rangeBounds(r) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (r === "2") { const s = new Date(d); s.setDate(s.getDate() - 1); return [s, d]; }
  const s = new Date(d); s.setDate(s.getDate() - (Number(r) - 1)); return [s, null];
}

function buildQuery(f, select = "*", count = true) {
  let q = sb.from("emails").select(select, count ? { count: "exact" } : undefined).eq("team_id", state.team.id).eq("direction", f.tab === "receiving" ? "inbound" : "outbound");
  const [from, to] = rangeBounds(f.range);
  q = q.gte("created_at", from.toISOString());
  if (to) q = q.lt("created_at", to.toISOString());
  if (f.status) q = q.eq("status", f.status);
  if (f.key) q = q.eq("api_key_id", f.key);
  if (f.q) { const s = f.q.replace(/[,%()]/g, " ").trim().toLowerCase(); if (s) q = q.or(`subject.ilike.%${s}%,to_text.ilike.%${s}%,from.ilike.%${s}%`); }
  return q.order("created_at", { ascending: false });
}

// Figma Emails 1.1 · All emails, 1.2 · Filter menu, 1.3 · Filtered: bounced. Statuses and receiving are in the section
// panel (main.ts); the header has search, Filters, the date range and Send email.
const TONE = { delivered: "green", opened: "green", clicked: "green", bounced: "red", complained: "red", failed: "red", held: "yellow", delivery_delayed: "yellow", scheduled: "blue", suppressed: "purple", received: "green" };
const tagOf = (e) => { const t = (e.tags || []).find((x) => x?.name === "category") || (e.tags || [])[0]; return t ? String(t.value || t.name || "") : ""; };
export async function list(ctx) {
  ctx.crumb("mail", "Emails");
  const f = { tab: ctx.query.tab || "sending", q: ctx.query.q || "", range: ctx.query.range || "30", status: ctx.query.status || "", key: ctx.query.key || "", page: +ctx.query.page || 1 };
  const { data: keys } = await sb.from("api_keys").select("id,name").eq("team_id", state.team.id);
  const root = ctx.root;
  const sync = () => { const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === "page" && v === 1) && !(k === "range" && v === "30") && !(k === "tab" && v === "sending"))); history.replaceState({}, "", "/emails" + (p.toString() ? "?" + p : "")); };
  const inbound = f.tab === "receiving";
  const title = inbound ? "Received" : f.status ? LABEL[f.status] || "Emails" : "Emails";
  root.innerHTML = `<div class="page em-page">
    <div class="page-head"><h1>${esc(title)}<span class="cnt" data-count></span></h1>
      <div class="actions"><div class="em-search" data-search hidden><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="${inbound ? "Search by sender or subject" : "Search by recipient or subject"}" value="${esc(f.q)}"></div>
        <button class="ibtn boxed" data-search-btn aria-label="Search">${icon("search", 14)}</button>
        <button class="btn btn-secondary" data-filters>${icon("filter", 13)} Filters<span class="em-fn" data-fn></span></button>
        <div class="em-range">${selectHtml("range", RANGES.map(([v, l]) => ({ value: v, label: l })), f.range)}</div>
        ${inbound ? `<button class="btn btn-secondary" data-recv-setup>${icon("inbox", 13)} Receiving setup</button>` : `<button class="btn btn-primary" data-compose>${icon("plus", 13)} Send email</button>`}
        <button class="ibtn boxed" data-more aria-label="More">${icon("more", 14)}</button></div></div>
    <div data-sending></div>
    <div data-body></div></div>`;
  if (f.q) { root.querySelector("[data-search]").hidden = false; }
  const body = root.querySelector("[data-body]");
  const fn = () => { const n = [f.status, f.key, f.q].filter(Boolean).length; root.querySelector("[data-fn]").textContent = n ? ` · ${n}` : ""; };
  fn();
  // Paused sending and emails waiting for approval (lib/sending.ts).
  sendingBanner(root.querySelector("[data-sending]"), () => load());
  let last = { rows: [], count: 0 };
  async function load() {
    sync(); fn();
    body.innerHTML = `<div class="em-list">${Array.from({ length: 6 }, () => '<div class="em-row sk"><i></i><i></i><i></i></div>').join("")}</div>`;
    const { data, count, error } = await buildQuery(f, "id,from,to,subject,status,created_at,scheduled_at,tags" + (inbound ? ",attachments" : "")).range((f.page - 1) * PAGE, f.page * PAGE - 1);
    if (error) throw error;
    last = { rows: data, count };
    root.querySelector("[data-count]").textContent = count ? `(${num(count)})` : "";
    if (!count) {
      const filtered = f.q || f.status || f.key;
      if (inbound && !filtered) {
        const { data: recv } = await sb.from("domains").select("id,name,receiving_subdomain,receiving_verified_at").eq("team_id", state.team.id).eq("receiving_enabled", true);
        if (!recv?.length) { body.innerHTML = receivingIntro(); return; }
        const d = recv[0], h = d.receiving_subdomain ? `${d.receiving_subdomain}.${d.name}` : d.name;
        body.innerHTML = emptyState({ icon: "inbox", title: "No received emails yet", desc: d.receiving_verified_at ? `Send a test to anything@${esc(h)} and it shows up here.` : `Finish adding the MX record for ${esc(h)}, then mail sent to it shows up here.`, action: `<a class="btn btn-secondary" href="/domains/${d.id}/receiving">${d.receiving_verified_at ? "Receiving settings" : "Finish setup"}</a>` });
        return;
      }
      body.innerHTML = filtered ? emptyState({ icon: "search", title: "No emails match", desc: "Try a different search or widen the date range." })
        : emptyState({ icon: "mail", title: inbound ? "No received emails yet" : "No emails yet", desc: inbound ? "Turn on receiving for a domain and emails sent to it show up here." : "Send your first email from the API, SMTP or your coding agent and it shows up here with live status.", action: inbound ? `<a class="btn btn-secondary" href="/domains">Go to domains</a>` : `<button class="btn btn-primary" data-compose>${icon("plus", 13)} Send email</button> <a class="btn btn-secondary" href="/docs/send-email">Read the docs</a>` });
      return;
    }
    const who = (e) => inbound ? (e.from || "").replace(/\s*<.*>/, "").replace(/"/g, "") || e.from : `${e.to?.[0] || ""}${e.to?.length > 1 ? ` +${e.to.length - 1}` : ""}`;
    body.innerHTML = `<div class="em-list" role="list">${data.map((e) => { const tag = tagOf(e); return `<a class="em-row" role="listitem" href="/emails/${e.id}" data-id="${e.id}">
        <span class="to ellipsis">${esc(who(e))}</span><span class="subj ellipsis">${esc(e.subject || "(no subject)")}${inbound && e.attachments?.length ? ` <span class="dim">${icon("paperclip", 11)} ${e.attachments.length}</span>` : ""}</span>
        ${tag ? `<span class="tagc">${esc(tag)}</span>` : ""}<span class="when" title="${esc(fmtDateTime(e.created_at, true))}">${e.status === "scheduled" ? "Scheduled · " + fmtDateTime(e.scheduled_at) : ago(e.created_at)}</span>
        <span class="badge ${TONE[e.status] || "gray"}">${esc(LABEL[e.status] || e.status)}</span>
        <button class="ibtn em-more" data-row="${e.id}" aria-label="Actions">${icon("more")}</button></a>`; }).join("")}</div>${pager(f.page, count, PAGE, "email")}`;
  }
  const filtersMenu = (anchor) => menu(anchor, [
    { header: "Filter by" },
    { label: "Status", icon: "check-circle", right: f.status ? LABEL[f.status] : "Any", onClick: () => setTimeout(() => menu(anchor, [{ label: "Any status", checked: !f.status, onClick: () => { f.status = ""; f.page = 1; ctx.navigate("/emails?" + new URLSearchParams({ ...(f.range !== "30" ? { range: f.range } : {}) })); } },
      ...["delivered", "opened", "clicked", "bounced", "complained", "held", "delivery_delayed", "suppressed", "scheduled", "failed"].map((s) => ({ label: LABEL[s], checked: f.status === s, onClick: () => ctx.navigate(`/emails?status=${s}${f.range !== "30" ? `&range=${f.range}` : ""}`) }))], { align: "right" })) },
    { label: "API key", icon: "key", right: f.key ? (keys || []).find((k) => k.id === f.key)?.name || "One" : "All", onClick: () => setTimeout(() => menu(anchor, [{ label: "All API keys", checked: !f.key, onClick: () => { f.key = ""; f.page = 1; load(); } }, ...(keys || []).map((k) => ({ label: k.name, checked: f.key === k.id, onClick: () => { f.key = k.id; f.page = 1; load(); } }))], { align: "right" })) },
    { label: inbound ? "Sender or subject contains…" : "Recipient contains…", icon: "search", onClick: () => openSearch() },
    ...(f.status || f.key || f.q ? [{ sep: true }, { label: "Clear filters", icon: "x", onClick: () => ctx.navigate("/emails" + (inbound ? "?tab=receiving" : "")) }] : []),
  ], { align: "right", width: 250 });
  const openSearch = () => { const s = root.querySelector("[data-search]"); s.hidden = false; s.querySelector("input").focus(); };
  root.addEventListener("click", (e) => {
    const t = e.target as any;
    if (t.closest("[data-recv-setup]")) { setupModal(ctx); return; }
    if (t.closest("[data-compose]")) { compose(() => load()); return; }
    if (t.closest("[data-search-btn]")) { const s = root.querySelector("[data-search]"); if (s.hidden) openSearch(); else if (!f.q) s.hidden = true; return; }
    const fb = t.closest("[data-filters]"); if (fb) { filtersMenu(fb); return; }
    const pg = t.closest("[data-page]"); if (pg && !pg.disabled) { f.page = +pg.dataset.page; load(); return; }
    const rowBtn = t.closest("[data-row]");
    if (rowBtn) { e.preventDefault(); e.stopPropagation(); const em = last.rows.find((r) => r.id === rowBtn.dataset.row); menu(rowBtn, [
      { label: "View email", icon: "mail", onClick: () => ctx.navigate(`/emails/${em.id}`) },
      { label: "Copy ID", icon: "copy", onClick: () => copyText(em.id, "Email ID copied") },
      ...(em.status === "scheduled" ? [{ sep: true }, { label: "Cancel send", icon: "x-circle", danger: true, onClick: async () => { try { await api("POST", `/emails/${em.id}/cancel`); toast("Scheduled email canceled"); load(); } catch (err) { errToast(err); } } }] : []),
    ], { align: "right" }); return; }
    const more = t.closest("[data-more]");
    if (more) menu(more, [{ label: "Export", icon: "download", onClick: () => exportEmails(f, last.count) }, { label: "Send with the API", icon: "code", onClick: () => apiDrawer() }], { align: "right" });
  });
  root.querySelector("[data-q]").addEventListener("input", debounce((e) => { f.q = e.target.value; f.page = 1; load(); }, 300));
  bindSelects(root, (name, value) => { f[name] = value; f.page = 1; load(); });
  await load();
  if (ctx.query.setup) setupModal(ctx);
  if (ctx.query.compose) compose(() => load());
}

// Figma Emails 2.1 · Compose, 2.2 · Filled in, 2.3 · Invalid address, 2.4 · Sent: send one email from the dashboard.
async function compose(onSent: () => void) {
  const [{ data: doms }, { data: tpls }] = await Promise.all([
    sb.from("domains").select("name,status").eq("team_id", state.team.id).eq("status", "verified").order("name"),
    sb.from("templates").select("id,name,alias,status").eq("team_id", state.team.id).not("published_version", "is", null).order("name"),
  ]);
  const senders = (doms || []).map((d) => `${state.team.name || "Team"} <hello@${d.name}>`);
  drawer({
    title: "Send email",
    body: `<form class="em-compose" novalidate>
      <label class="fl">From${senders.length ? `<input class="input" name="from" list="em-from" value="${esc(senders[0])}" autocomplete="off"><datalist id="em-from">${senders.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>` : `<div class="em-nosender">${icon("alert", 13)}<span>Verify a domain to send from it. <a href="/domains">Add a domain</a></span></div><input class="input" name="from" placeholder="Name <you@yourdomain.com>">`}</label>
      <label class="fl">To<input class="input" name="to" type="email" placeholder="you@company.com" autocomplete="off"><span class="err" data-err-to hidden>Enter a valid email address</span></label>
      <label class="fl">Subject<input class="input" name="subject" placeholder="Enter a subject"></label>
      <label class="fl" data-msg>Message<textarea class="textarea" name="text" rows="8" placeholder="Write your message…"></textarea></label>
      <div class="em-row2"><span class="dim">Template</span><div style="width:180px">${selectHtml("template", [{ value: "", label: "None" }, ...(tpls || []).map((t) => ({ value: t.alias || t.id, label: t.name }))], "")}</div>
        <label class="em-chk"><input type="checkbox" name="schedule"> Schedule</label><input class="input" type="datetime-local" name="at" hidden style="width:210px"></div>
      <p class="err" data-err hidden></p>
      <div class="em-foot"><button type="button" class="btn btn-ghost" data-x-cancel>Cancel</button><button class="btn btn-primary" type="submit">${icon("send", 13)} Send email</button></div></form>`,
    onMount(d, close) {
      const form = d.querySelector("form");
      bindSelects(d, (name, value) => { if (name === "template") (d.querySelector("[data-msg]") as HTMLElement).hidden = !!value; });
      d.querySelector("[name=schedule]").addEventListener("change", (e) => { (d.querySelector("[name=at]") as HTMLElement).hidden = !(e.target as HTMLInputElement).checked; });
      d.querySelector("[data-x-cancel]").addEventListener("click", () => close());
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
        const err = d.querySelector("[data-err]"), errTo = d.querySelector("[data-err-to]");
        const okTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v.to || "").trim());
        errTo.hidden = okTo; form.querySelector("[name=to]").classList.toggle("error", !okTo);
        if (!okTo) return;
        const body: Record<string, unknown> = { from: v.from, to: v.to.trim(), subject: v.subject };
        if (v.template) body.template = { id: v.template }; else body.text = v.text;
        if (v.schedule && v.at) body.scheduled_at = new Date(v.at).toISOString();
        const btn = form.querySelector("[type=submit]"); btn.disabled = true;
        try { await api("POST", "/emails", body); close(); toast(body.scheduled_at ? "Email scheduled" : `Email sent to ${v.to.trim()}`); onSent(); }
        catch (x) { err.textContent = (x as Error).message; err.hidden = false; btn.disabled = false; }
      });
      (form.querySelector(senders.length ? "[name=to]" : "[name=from]") as HTMLInputElement).focus();
    },
  });
}

function apiDrawer() {
  const send = `curl -X POST '${API_BASE}/emails' \\
  -H 'Authorization: Bearer dlv_your_api_key' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "from": "Acme <orders@yourdomain.com>",
    "to": ["customer@example.com"],
    "subject": "Your order is confirmed",
    "html": "<p>Thanks for your order!</p>",
    "tags": [{ "name": "category", "value": "transactional" }]
  }'`;
  const batch = `curl -X POST '${API_BASE}/emails/batch' \\
  -H 'Authorization: Bearer dlv_your_api_key' \\
  -H 'Content-Type: application/json' \\
  -d '[
    { "from": "Acme <hi@yourdomain.com>", "to": "a@example.com", "subject": "Hi A", "text": "Hello" },
    { "from": "Acme <hi@yourdomain.com>", "to": "b@example.com", "subject": "Hi B", "text": "Hello" }
  ]'`;
  const get = `curl '${API_BASE}/emails/<email_id>' \\
  -H 'Authorization: Bearer dlv_your_api_key'`;
  drawer({ title: "API", wide: true, body: `<p class="muted">Send with one request. Every call shows up here with live status.</p><h4 class="label">Send email</h4>${codeBlock(send, { lang: "sh" })}<h4 class="label">Send batch</h4>${codeBlock(batch, { lang: "sh" })}<h4 class="label">Retrieve email</h4>${codeBlock(get, { lang: "sh" })}<a class="btn btn-secondary" href="/docs#send-email">Read the docs ${icon("arrow-up-right", 12)}</a>` });
}

async function exportEmails(f, count) {
  const ok = await modal({ title: "Export emails", body: `<p class="desc">Export ${plural(count, "email")} matching your current filters (${esc(RANGES.find((r) => r[0] === f.range)?.[1])}${f.status ? ", " + LABEL[f.status] : ""}${f.q ? `, “${esc(f.q)}”` : ""}) as a CSV file.</p>`, foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Export</button>`, onMount(m, close) { m.querySelector("[data-ok]").onclick = () => close(true); } });
  if (!ok) return;
  let done = 0, cancelled = false;
  const rows = [["id", "from", "to", "subject", "status", "created_at", "sent_at"]];
  await modal({
    title: "Exporting emails", dismissable: false,
    body: `<p class="desc" data-p>Preparing… 0 of ${num(count)}</p><div class="meter"><i style="width:0%"></i></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button>`,
    async onMount(m, close) {
      m.querySelector("[data-cancel]").onclick = () => { cancelled = true; close(); };
      try {
        for (let from = 0; from < count && !cancelled; from += 1000) {
          const data = must(await buildQuery(f, "id,from,to,subject,status,created_at,sent_at", false).range(from, from + 999));
          for (const e of data) rows.push([e.id, e.from, (e.to || []).join(";"), e.subject, e.status, e.created_at, e.sent_at]);
          done = Math.min(count, from + data.length);
          m.querySelector("[data-p]").textContent = `Exporting… ${num(done)} of ${num(count)}`;
          m.querySelector(".meter i").style.width = `${Math.round((done / Math.max(1, count)) * 100)}%`;
          if (!data.length) break;
        }
        if (!cancelled) {
          download(`delivrie-emails-${new Date().toISOString().slice(0, 10)}.csv`, csv(rows));
          m.querySelector(".modal-body").innerHTML = `<div class="row-flex" style="gap:10px"><span style="color:var(--green-2)">${icon("check-circle", 18)}</span><span>Export ready. ${plural(rows.length - 1, "email")} downloaded.</span></div>`;
          m.querySelector(".modal-foot").innerHTML = `<button class="btn btn-secondary" data-cancel>Done</button>`;
          m.querySelector("[data-cancel]").onclick = () => close();
        }
      } catch (e) { errToast(e); close(); }
    },
  });
}

// ---------------------------------------------------------------- detail
const EVENT_INFO = {
  sent: ["Sent", "Delivrie’s mail servers accepted the message and are delivering it."],
  delivered: ["Delivered", "The recipient’s mail server accepted the message and returned a success response. This confirms delivery to the server, not the inbox."],
  opened: ["Opened", "The recipient’s mail client loaded the tracking pixel. Privacy features in Apple Mail can trigger opens automatically."],
  clicked: ["Clicked", "The recipient clicked a tracked link."],
  bounced: ["Bounced", "The receiving server rejected the message."],
  complained: ["Complained", "The recipient marked this email as spam. The address was suppressed and the contact unsubscribed."],
  delivery_delayed: ["Delayed", "Delivery is being retried. The receiving server temporarily deferred the message."],
  failed: ["Failed", "Delivrie couldn’t send this email."],
  scheduled: ["Scheduled", "The email is queued to send at its scheduled time."],
  canceled: ["Canceled", "The scheduled send was canceled."],
  suppressed: ["Suppressed", "Every recipient is on your suppression list, so nothing was sent."],
  unsubscribed: ["Unsubscribed", "The recipient unsubscribed using this email’s link."],
  received: ["Received", "Delivrie received this message on one of your inbound domains."],
};

export async function detail(ctx) {
  const root = ctx.root;
  const e = must(await sb.from("emails").select("*").eq("team_id", state.team.id).eq("id", ctx.params.id).maybeSingle());
  if (!e) { root.innerHTML = `<div class="page narrow">${emptyState({ icon: "mail", title: "Email not found", desc: "It may belong to another team.", action: '<a class="btn btn-secondary" href="/emails">Back to emails</a>' })}</div>`; return; }
  const events = must(await sb.from("email_events").select("*").eq("email_id", e.id).order("created_at"));
  const domain = e.domain_id ? must(await sb.from("domains").select("*").eq("id", e.domain_id).maybeSingle()) : null;
  const inbound = e.direction === "inbound";
  if (inbound) return received(ctx, e, events);
  const title = inbound ? e.from : e.to?.[0];
  ctx.crumb("mail", title, ["Emails", "/emails" + (inbound ? "?tab=receiving" : "")]);
  let tab = "preview";
  const tlEvents = events.filter((ev) => EVENT_INFO[ev.type]);
  // Figma Emails 1.4 · Email detail, 1.5 · Events and raw source.
  const at = (t) => events.find((ev) => ev.type === t)?.created_at;
  const dms = at("delivered") && e.created_at ? new Date(at("delivered")).getTime() - new Date(e.created_at).getTime() : null;
  const opens = events.filter((ev) => ev.type === "opened").length, clicks = events.filter((ev) => ev.type === "clicked").length;
  const tagList = (e.tags || []).map((t) => `<span class="badge blue">${esc(t.value || t.name)}</span>`).join(" ");
  tab = "overview";
  root.innerHTML = `<div class="page ed-page">
    <div class="page-head"><a class="ibtn boxed" href="/emails" aria-label="Back to emails">${icon("arrow-left", 14)}</a><span class="badge ${TONE[e.status] || "gray"}">${esc(LABEL[e.status] || e.status)}</span><h1 class="ellipsis">${esc(e.subject || "(no subject)")}</h1>
      <div class="actions"><button class="ibtn boxed" data-copy="${e.id}" data-copy-msg="Email ID copied" aria-label="Copy ID">${icon("copy", 14)}</button><button class="btn btn-secondary" data-share>${icon("external", 13)} Share link</button><button class="ibtn boxed" data-more aria-label="More">${icon("more")}</button></div></div>
    <p class="ed-sub">${esc(e.from)} → ${esc((e.to || []).join(", "))} · ${esc(fmtDateTime(e.created_at))}</p>
    ${e.error ? `<div class="banner warn">${icon("alert", 14)} ${esc(e.error)}</div>` : ""}
    <div class="ed-tabs" role="tablist">${[["overview", "Overview"], ["events", "Events"], ["html", "HTML"], ["plain text", "Plain text"], ["insights", "Insights"]].map(([k, l]) => `<button class="seg-tab" data-view="${k}">${l}</button>`).join("")}</div>
    <div data-view-body></div>
    <template data-overview><div class="ed-stats"><div><span>Delivery</span><b>${dms != null ? (dms < 1000 ? `${dms} ms` : `${(dms / 1000).toFixed(2)}s`) : "—"}</b></div><div><span>Opens</span><b>${num(opens)}</b></div><div><span>Clicks</span><b>${num(clicks)}</b></div><div><span>Recipients</span><b>${num((e.to || []).length + (e.cc || []).length + (e.bcc || []).length)}</b></div></div>
      <div class="ed-prev"><iframe class="preview-frame" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe></div>
      <dl class="ed-meta">${e.template_id ? `<dt>Template</dt><dd><span class="tagc" data-tpl>Template</span></dd>` : ""}${e.api_key_id ? `<dt>API key</dt><dd data-key>—</dd>` : ""}${tagList ? `<dt>Tags</dt><dd>${tagList}</dd>` : ""}<dt>ID</dt><dd class="mono">${esc(e.id)}</dd></dl>
      ${e.attachments?.length ? `<h3 class="section-title">Attachments</h3><div class="chip-row">${e.attachments.map((a, i) => `<span class="pill" ${attAttr(e.id, a, i, e.direction === "inbound")}>${icon("download", 12)} ${esc(a.filename)} <span class="dim">${a.size ? Math.ceil(a.size / 1024) + " KB" : ""}</span></span>`).join("")}</div>` : ""}</template>
    <template data-events><div class="card"><div class="row-flex card-pad" style="padding-bottom:6px"><h3>Email events</h3><span class="dim" style="margin-left:auto;font-size:12px">Times in ${esc(TZ)}</span></div>
      <div class="timeline" style="padding:6px 14px 14px">${tlEvents.length ? tlEvents.map((ev, i) => `<div class="tl-item" data-ev="${i}"><div class="tl-dot">${statusIcon(ev.type === "sent" ? "sent" : ev.type, 13)}</div><div class="n">${EVENT_INFO[ev.type][0]}</div><div class="t">${fmtDateTime(ev.created_at, ev.type === "sent" || ev.type === "delivered")}</div></div>`).join("") : `<div class="dim" style="padding:10px">${e.status === "queued" ? "Queued for sending…" : "No events yet."}</div>`}</div></div></template>
  </div>`;
  if (e.template_id) sb.from("templates").select("alias,name").eq("id", e.template_id).maybeSingle().then(({ data }) => { const x = root.querySelector("[data-tpl]"); if (x && data) x.textContent = data.alias || data.name; });
  if (e.api_key_id) sb.from("api_keys").select("name").eq("id", e.api_key_id).maybeSingle().then(({ data }) => { const x = root.querySelector("[data-key]"); if (x && data) x.textContent = data.name; });
  const vb = root.querySelector("[data-view-body]");
  const drawView = () => {
    root.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === tab));
    if (tab === "events") { vb.innerHTML = (root.querySelector("[data-events]") as HTMLTemplateElement).innerHTML; return; }
    if (tab === "overview") {
      vb.innerHTML = (root.querySelector("[data-overview]") as HTMLTemplateElement).innerHTML;
      const fr = vb.querySelector("iframe");
      fr.srcdoc = e.html || `<pre style="font:14px/1.6 -apple-system,sans-serif;white-space:pre-wrap;padding:20px;margin:0">${esc(e.text || "(no content)")}</pre>`;
      fr.onload = () => { try { fr.style.height = Math.min(1600, Math.max(240, fr.contentDocument.documentElement.scrollHeight + 4)) + "px"; } catch {} };
    } else if (tab === "plain text") vb.innerHTML = `<div style="padding:14px">${codeBlock(e.text || "(no plain-text part)", { lang: "text", lines: false })}</div>`;
    else if (tab === "html") vb.innerHTML = `<div style="padding:14px">${codeBlock(e.html || "(no HTML part)", { lang: "html", max: 560 })}</div>`;
    else if (tab === "headers") vb.innerHTML = `<div style="padding:14px">${codeBlock(Object.entries(e.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n") || "(none)", { lang: "text" })}</div>`;
    else vb.innerHTML = insights(e, domain);
  };
  drawView();
  root.addEventListener("click", (ev) => {
    const v = (ev.target as Element).closest<HTMLElement>("[data-view]"); if (v) { tab = v.dataset.view; drawView(); }
    const it = (ev.target as Element).closest<HTMLElement>("[data-ev]"); if (it) eventDrawer(tlEvents[+it.dataset.ev]);
    if ((ev.target as Element).closest<HTMLElement>("[data-share]")) shareModal(e);
    const more = (ev.target as Element).closest<HTMLElement>("[data-more]");
    if (more) menu(more, [
      { label: "Share email", icon: "link", onClick: () => shareModal(e) },
      { label: "Copy ID", icon: "copy", onClick: () => copyText(e.id, "Email ID copied") },
      ...(e.status === "scheduled" ? [{ label: "Cancel send", icon: "x-circle", danger: true, onClick: async () => { try { await api("POST", `/emails/${e.id}/cancel`); toast("Scheduled email canceled"); ctx.navigate(location.pathname, { replace: true }); } catch (err) { errToast(err); } } }] : []),
    ], { align: "right" });
  });
}

function eventDrawer(ev) {
  const [label, desc] = EVENT_INFO[ev.type] || [ev.type, ""];
  const d = ev.data || {};
  const rows = [["Timestamp", fmtDateTime(ev.created_at, true)]];
  if (d.latency_ms != null) rows.push(["Latency", `${num(d.latency_ms)} ms`]);
  if (d.mx_host) rows.push(["MX host", `<span class="mono">${esc(d.mx_host)}</span>`]);
  if (d.type) rows.push(["Type", esc(d.type + (d.sub_type ? ` · ${d.sub_type}` : ""))]);
  if (d.link) rows.push(["Link", `<a class="link" href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.link)}</a>`]);
  if (d.user_agent) rows.push(["User agent", esc(d.user_agent)]);
  if (d.ip) rows.push(["IP", `<span class="mono">${esc(d.ip)}</span>`]);
  if (d.message_id) rows.push(["Message ID", `<span class="mono" style="font-size:calc(11.5px + var(--fs-up, 0px))">${esc(d.message_id)}</span>`]);
  if (d.reason) rows.push(["Reason", esc(d.reason)]);
  const smtp = d.smtp_response || d.message;
  drawer({ title: label, body: `<p class="muted">${esc(desc)}</p><div class="kv" style="grid-template-columns:110px 1fr">${rows.map(([k, v]) => `<span class="k">${k}</span><span>${v}</span>`).join("")}</div>${smtp ? `<div><div class="label" style="margin-bottom:6px">SMTP response</div>${codeBlock(smtp, { lang: "text" })}</div>` : ""}` });
}

function insights(e, domain) {
  const need = [], good = [];
  const html = e.html || "";
  (e.text ? good : need).push(["Plain-text version", e.text ? "Included alongside HTML" : "Add a plain-text version. Improves spam scores"]);
  if (domain) {
    const sub = domain.name.split(".").length > 2;
    (sub ? good : need).push(["Sending from a subdomain", sub ? domain.name : `Send from a subdomain, e.g. mail.${domain.name}`]);
    (domain.status === "verified" ? good : need).push(["DKIM, SPF and DMARC", domain.status === "verified" ? "Authenticated for " + domain.name : "Finish verifying " + domain.name]);
    const dmarc = (domain.records || []).find((r) => r.record === "DMARC");
    if (dmarc && dmarc.status !== "verified") need.push(["DMARC record", "Add a _dmarc TXT record. Gmail and Yahoo require it for bulk senders"]);
  }
  const links = (html.match(/<a\s/gi) || []).length;
  (links <= 15 ? good : need).push(["Link count", `${links} link${links === 1 ? "" : "s"}${links > 15 ? ". Fewer links look less spammy" : ""}`]);
  const kb = Math.round(new Blob([html]).size / 1024);
  (kb < 100 ? good : need).push(["Message size", `${kb} KB${kb >= 100 ? ". Gmail clips messages over 102 KB" : ""}`]);
  if (e.broadcast_id) good.push(["One-click unsubscribe", "List-Unsubscribe headers added automatically"]);
  if (/<img[^>]+>/i.test(html) && !/alt=/i.test(html)) need.push(["Image alt text", "Add alt text so images make sense when blocked"]);
  const sec = (title, items, ok) => items.length ? `<div style="padding:14px 18px"><div class="eyebrow" style="letter-spacing:.06em;text-transform:uppercase;margin-bottom:8px">${title}</div>${items.map(([t, d]) => `<div class="row-flex" style="padding:8px 0;border-bottom:1px solid var(--border-soft)"><span style="color:${ok ? "var(--green-2)" : "var(--orange)"}">${icon(ok ? "check-circle" : "alert", 14)}</span><span style="font-weight:500">${esc(t)}</span><span class="muted" style="margin-left:auto;font-size:calc(12.5px + var(--fs-up, 0px))">${esc(d)}</span></div>`).join("")}</div>` : "";
  return sec("Needs attention", need, false) + sec("Doing great", good, true);
}

async function shareModal(e) {
  await modal({
    title: "Share email",
    body: `<p class="desc">Anyone with the link can view this email’s content and delivery events until it expires. Use it for support or debugging.</p>
      <div class="field"><label>Link expires</label>${selectHtml("exp", [{ value: "1", label: "In 1 hour" }, { value: "24", label: "In 24 hours" }, { value: "48", label: "In 48 hours" }, { value: "168", label: "In 7 days" }], "48")}</div><div data-link></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Close</button><button class="btn btn-primary" data-create>Create link</button>`,
    onMount(m, close) {
      bindSelects(m);
      m.querySelector("[data-create]").onclick = async (ev) => {
        const btn = ev.currentTarget; btn.disabled = true;
        try {
          const hours = +m.querySelector("input[name=exp]").value;
          const s = must(await sb.from("email_shares").insert({ email_id: e.id, team_id: state.team.id, expires_at: new Date(Date.now() + hours * 3600e3).toISOString(), created_by: state.user.id }).select().single());
          const url = `${location.origin}/share/${s.token}`;
          m.querySelector("[data-link]").innerHTML = `<div class="field"><label>Share link</label><div class="input-wrap"><input class="input mono" readonly value="${esc(url)}" style="font-size:calc(12px + var(--fs-up, 0px))"><button class="ibtn trail" data-copy="${esc(url)}" data-copy-msg="Share link copied">${icon("copy")}</button></div><div class="hint">Expires ${fmtDateTime(s.expires_at)}</div></div>`;
          btn.textContent = "Copy link"; btn.disabled = false; btn.onclick = () => { copyText(url, "Share link copied"); close(); };
          copyText(url, "Share link copied");
        } catch (err) { errToast(err); btn.disabled = false; }
      };
    },
  });
}
