import { attAttr } from "../lib/attachments.js";
import { sb, state, api, must, API_BASE } from "../lib/sb.js";
import { receivingIntro, setupModal, received } from "./receiving.js";
import { initials, esc, icon, statusIcon, statusCell, ago, fmtDateTime, num, plural, toast, errToast, menu, modal, drawer, codeBlock, emptyState, skeletonRows, pager, debounce, download, csv, copyText, selectHtml, bindSelects, TZ } from "../lib/ui.js";
import { sendingBanner } from "../lib/sending.js";

const RANGES = [["1", "Today"], ["2", "Yesterday"], ["3", "Last 3 days"], ["7", "Last 7 days"], ["15", "Last 15 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]];
const STATUSES = ["delivered", "opened", "clicked", "bounced", "complained", "delivery_delayed", "sent", "queued", "scheduled", "held", "failed", "canceled", "suppressed"];
const LABEL = { delivered: "Delivered", opened: "Opened", clicked: "Clicked", bounced: "Bounced", complained: "Complained", delivery_delayed: "Delayed", sent: "Sent", queued: "Queued", scheduled: "Scheduled", failed: "Failed", canceled: "Canceled", suppressed: "Suppressed", received: "Received", held: "Held" };
const PAGE = 20;

function rangeBounds(r) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (r === "2") { const s = new Date(d); s.setDate(s.getDate() - 1); return [s, d]; }
  const s = new Date(d); s.setDate(s.getDate() - (Number(r) - 1)); return [s, null];
}

// Figma 731:644 tabs: each is a status filter on sent mail, plus received mail.
const TABS: [string, string, string[] | null][] = [["sending", "All emails", null], ["delivered", "Delivered", ["delivered"]], ["opened", "Opened", ["opened", "clicked"]],
  ["held", "Held for approval", ["held"]], ["bounced", "Bounced", ["bounced"]], ["suppressed", "Suppressed", ["suppressed"]], ["receiving", "Received", null]];
const TONE = { delivered: "green", opened: "green", clicked: "green", bounced: "red", complained: "red", failed: "red", held: "gray", delivery_delayed: "gray", suppressed: "purple", scheduled: "blue", received: "green" };

function buildQuery(f, select = "*", count = true) {
  let q = sb.from("emails").select(select, count ? { count: "exact" } : undefined).eq("team_id", state.team.id).eq("direction", f.tab === "receiving" ? "inbound" : "outbound");
  const tabStatuses = TABS.find((t) => t[0] === f.tab)?.[2];
  if (tabStatuses) q = q.in("status", tabStatuses);
  const [from, to] = rangeBounds(f.range);
  q = q.gte("created_at", from.toISOString());
  if (to) q = q.lt("created_at", to.toISOString());
  if (f.status) q = q.eq("status", f.status);
  if (f.key) q = q.eq("api_key_id", f.key);
  if (f.q) { const s = f.q.replace(/[,%()]/g, " ").trim().toLowerCase(); if (s) q = q.or(`subject.ilike.%${s}%,to_text.ilike.%${s}%,from.ilike.%${s}%`); }
  return q.order("created_at", { ascending: false });
}

export async function list(ctx) {
  ctx.crumb("mail", "Emails");
  const f = { tab: ctx.query.tab || "sending", q: ctx.query.q || "", range: ctx.query.range || "30", status: ctx.query.status || "", key: ctx.query.key || "", page: +ctx.query.page || 1 };
  const { data: keys } = await sb.from("api_keys").select("id,name").eq("team_id", state.team.id);
  const root = ctx.root;
  const sync = () => { const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === "page" && v === 1) && !(k === "range" && v === "30") && !(k === "tab" && v === "sending"))); history.replaceState({}, "", "/emails" + (p.toString() ? "?" + p : "")); };
  root.innerHTML = `<div class="page wide e-list">
    <div class="page-head"><h1>Emails <span class="cnt" data-count></span></h1><div class="actions">
      <button class="btn btn-secondary btn-sm" data-recv-setup hidden>${icon("inbox", 13)} Receiving setup</button>
      <button class="ibtn boxed" data-search-btn title="Search">${icon("search", 14)}</button>
      <button class="btn btn-secondary btn-sm" data-filters>${icon("filter", 13)} Filters<span class="fcount" data-fcount hidden></span></button>
      <div class="range-sel">${selectHtml("range", RANGES.map(([v, l]) => ({ value: v, label: l })), f.range)}</div>
      <button class="btn btn-primary btn-sm" data-compose>${icon("plus", 12)} Send email</button>
      <button class="ibtn boxed" data-more title="More">${icon("more", 14)}</button></div></div>
    <div class="etabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${l}<i data-tc="${k}"></i></button>`).join("")}</div>
    <div class="esearch" data-search ${f.q ? "" : "hidden"}><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search by recipient or subject" value="${esc(f.q)}"></div></div>
    <div data-sending></div>
    <div data-body></div></div>`;
  const tabs = () => { root.querySelectorAll("[data-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.tab === f.tab); b.setAttribute("aria-selected", String(b.dataset.tab === f.tab)); }); root.querySelector(".page-head [data-recv-setup]").hidden = f.tab !== "receiving"; };
  tabs();
  const body = root.querySelector("[data-body]");
  const fc = () => { const n = (f.key ? 1 : 0) + (f.status ? 1 : 0); const el = root.querySelector("[data-fcount]"); el.hidden = !n; el.textContent = String(n); };
  fc();
  // Paused sending and emails waiting for approval (lib/sending.ts).
  sendingBanner(root.querySelector("[data-sending]"), () => load());
  // Counts on the tabs, as in Figma: all mail, and the ones that need a look (held, bounced).
  const counts = async () => {
    const [from, to] = rangeBounds(f.range);
    const c = async (st) => { let q = sb.from("emails").select("id", { count: "exact", head: true }).eq("team_id", state.team.id).eq("direction", "outbound").gte("created_at", from.toISOString()).in("status", st); if (to) q = q.lt("created_at", to.toISOString()); return (await q).count || 0; };
    const [held, bounced] = await Promise.all([c(["held"]), c(["bounced"])]).catch(() => [0, 0]);
    const set = (k, n) => { const el = root.querySelector(`[data-tc="${k}"]`); if (el) el.textContent = n ? (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)) : ""; };
    set("held", held); set("bounced", bounced);
  };
  let last = { rows: [], count: 0 };
  async function load() {
    sync();
    const inbound = f.tab === "receiving";
    root.querySelector("[data-q]").placeholder = inbound ? "Search by sender or subject" : "Search by recipient or subject";
    body.innerHTML = `<div class="erows">${skeletonRows(6, 1).replace(/<tr>|<\/tr>|<td[^>]*>|<\/td>/g, "")}</div>`;
    const { data, count, error } = await buildQuery(f, "id,from,to,subject,status,created_at,scheduled_at,tags" + (inbound ? ",attachments" : "")).range((f.page - 1) * PAGE, f.page * PAGE - 1);
    if (error) throw error;
    last = { rows: data, count };
    if (f.tab === "sending") { root.querySelector("[data-count]").textContent = count ? `(${num(count)})` : ""; const t = root.querySelector(`[data-tc="sending"]`); if (t) t.textContent = count >= 1000 ? `${Math.round(count / 1000)}k` : count ? String(count) : ""; }
    if (!count) {
      const filtered = f.q || f.status || f.key || !["sending", "receiving"].includes(f.tab);
      if (inbound && !filtered) {
        const { data: recv } = await sb.from("domains").select("id,name,receiving_subdomain,receiving_verified_at").eq("team_id", state.team.id).eq("receiving_enabled", true);
        if (!recv?.length) { body.innerHTML = receivingIntro(); return; }
        const d = recv[0], h = d.receiving_subdomain ? `${d.receiving_subdomain}.${d.name}` : d.name;
        body.innerHTML = emptyState({ icon: "inbox", title: "No received emails yet", desc: d.receiving_verified_at ? `Send a test to anything@${esc(h)} and it shows up here.` : `Finish adding the MX record for ${esc(h)}, then mail sent to it shows up here.`, action: `<a class="btn btn-secondary" href="/domains/${d.id}/receiving">${d.receiving_verified_at ? "Receiving settings" : "Finish setup"}</a>` });
        return;
      }
      body.innerHTML = filtered ? emptyState({ icon: "search", title: "No emails match", desc: "Try a different search, tab or date range." })
        : emptyState({ icon: "mail", title: inbound ? "No received emails yet" : "No emails yet", desc: inbound ? "Turn on receiving for a domain and emails sent to it show up here." : "Send your first email with the API or SMTP and it shows up here with live status.", action: inbound ? `<a class="btn btn-secondary" href="/domains">Go to domains</a>` : `<button class="btn btn-primary" data-compose>${icon("plus", 12)} Send email</button><a class="btn btn-secondary" href="/docs/send-email">Go to docs</a>` });
      return;
    }
    const tag = (e) => { const t = (Array.isArray(e.tags) ? e.tags : [])[0]; const v = t && (t.value || t.name || t); return v && typeof v === "string" ? `<span class="etag"><i></i>${esc(v)}</span>` : ""; };
    const who = (e) => inbound ? (e.from || "").replace(/\s*<.*>/, "").replace(/"/g, "") || e.from : `${e.to?.length > 1 && !e.to?.[0] ? "" : esc(e.to?.[0] || "")}${e.to?.length > 1 ? ` <span class="dim">+${e.to.length - 1}</span>` : ""}`;
    body.innerHTML = `<div class="erows">${data.map((e) => `<a class="erow" href="/emails/${e.id}" data-id="${e.id}"><span class="to ellipsis">${inbound ? esc(who(e)) : who(e)}</span><span class="subj ellipsis">${esc(e.subject)}${inbound && e.attachments?.length ? ` <span class="dim">${icon("paperclip", 11)} ${e.attachments.length}</span>` : ""}</span><span class="grow"></span>${tag(e)}<span class="when" title="${esc(fmtDateTime(e.created_at, true))}">${e.status === "scheduled" ? "Scheduled · " + fmtDateTime(e.scheduled_at) : ago(e.created_at)}</span><span class="badge ${TONE[e.status] || "gray"}">${esc(LABEL[e.status] || e.status)}</span><button class="ibtn" aria-label="More actions" data-row="${e.id}" aria-label="More">${icon("more")}</button></a>`).join("")}</div>${pager(f.page, count, PAGE, "email")}`;
  }
  root.addEventListener("click", (e) => {
    const t = e.target as Element;
    if (t.closest("[data-recv-setup]")) { setupModal(ctx); return; }
    if (t.closest("[data-compose]")) { compose(ctx, () => load()); return; }
    if (t.closest("[data-search-btn]")) { const box = root.querySelector("[data-search]"); box.hidden = !box.hidden; if (!box.hidden) root.querySelector("[data-q]").focus(); return; }
    const fb = t.closest<HTMLElement>("[data-filters]");
    if (fb) { menu(fb, [
      { label: "All API keys", icon: f.key ? "key" : "check", onClick: () => { f.key = ""; f.page = 1; fc(); load(); } },
      ...(keys || []).map((k) => ({ label: k.name, icon: f.key === k.id ? "check" : "key", onClick: () => { f.key = k.id; f.page = 1; fc(); load(); } })),
      { sep: true },
      { label: "Any status", icon: f.status ? "list" : "check", onClick: () => { f.status = ""; f.page = 1; fc(); load(); } },
      ...STATUSES.map((st) => ({ label: LABEL[st] || st, icon: f.status === st ? "check" : "dot", onClick: () => { f.status = st; f.page = 1; fc(); load(); } })),
    ], { align: "right" }); return; }
    const tab = t.closest<HTMLElement>("[data-tab]"); if (tab) { f.tab = tab.dataset.tab; f.page = 1; tabs(); load(); return; }
    const pg = t.closest<HTMLButtonElement>("[data-page]"); if (pg && !pg.disabled) { f.page = +pg.dataset.page; load(); return; }
    const rowBtn = t.closest<HTMLElement>("[data-row]");
    if (rowBtn) { e.preventDefault(); e.stopPropagation(); const em = last.rows.find((r) => r.id === rowBtn.dataset.row); menu(rowBtn, [
      { label: "View email", icon: "mail", onClick: () => ctx.navigate(`/emails/${em.id}`) },
      { label: "Copy ID", icon: "copy", onClick: () => copyText(em.id, "Email ID copied") },
      ...(em.status === "scheduled" ? [{ sep: true }, { label: "Cancel send", icon: "x-circle", danger: true, onClick: async () => { try { await api("POST", `/emails/${em.id}/cancel`); toast("Scheduled email canceled"); load(); } catch (err) { errToast(err); } } }] : []),
    ], { align: "right" }); return; }
    const more = t.closest<HTMLElement>("[data-more]");
    if (more) menu(more, [{ label: "Export", icon: "download", onClick: () => exportEmails(f, last.count) }, { label: "API", icon: "code", onClick: () => apiDrawer() }], { align: "right" });
  });
  root.querySelector("[data-q]").addEventListener("input", debounce((e) => { f.q = e.target.value; f.page = 1; load(); }, 300));
  bindSelects(root, (name, value) => { f[name] = value; f.page = 1; load(); counts(); });
  await load();
  counts();
  if (ctx.query.setup) setupModal(ctx);
  if (ctx.query.compose) compose(ctx, () => load());
}

/** Figma 2.1–2.4 · Compose: send one email from the dashboard, through the API. */
async function compose(ctx, done) {
  const { data: doms } = await sb.from("domains").select("name").eq("team_id", state.team.id).eq("status", "verified").order("created_at");
  const names = (doms || []).map((d) => d.name);
  // Senders and recipients used before, from the team's recent sent mail: pick them instead of typing again.
  const { data: past } = await sb.from("emails").select('"from",to').eq("team_id", state.team.id).eq("direction", "outbound").order("created_at", { ascending: false }).limit(300);
  const parse = (f) => { const m = String(f || "").match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/); const addr = (m ? m[2] : String(f || "")).trim().toLowerCase(); return { name: m ? m[1].trim() : "", addr }; };
  const senders = [], seenS = new Set();
  for (const e of past || []) { const p = parse(e.from); const dom = p.addr.split("@")[1]; if (!dom || !names.includes(dom) || seenS.has(p.name + "|" + p.addr)) continue; seenS.add(p.name + "|" + p.addr); senders.push(p); if (senders.length >= 12) break; }
  const recips: string[] = [...new Set<string>((past || []).flatMap((e) => (e.to || []).map((x) => parse(x).addr)).filter(Boolean))].slice(0, 50);
  const lastKey = `dlv_from_${state.team.id}`;
  let last = null; try { last = JSON.parse(localStorage.getItem(lastKey) || "null"); } catch { /* ignore */ }
  const start = (last && names.includes(String(last.addr).split("@")[1]) ? last : null) || senders[0] || null;
  const valid = (v) => v.split(/[,\s]+/).filter(Boolean).every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  // From: a sender name, and any address at one of the team's verified domains (hello@ by default).
  const myName = (state.user?.user_metadata?.full_name || "").trim();
  await modal({
    title: "Send email",
    body: names.length ? `<div class="compose">
      <div class="field"><span class="label">From</span><div class="c-from">
        <input class="input" data-c="name" value="${esc(start ? start.name : myName || state.team.name || "")}" placeholder="Name" aria-label="Sender name" autocomplete="off">
        <div class="c-addr"><input class="input" data-c="local" value="${esc(start ? start.addr.split("@")[0] : "hello")}" aria-label="Address" autocomplete="off"><span class="at">@</span>${names.length > 1 ? selectHtml("domain", names.map((n) => ({ value: n, label: n })), start ? start.addr.split("@")[1] : names[0]) : `<span class="c-dom mono">${esc(names[0])}</span><input type="hidden" name="domain" value="${esc(names[0])}">`}${senders.length ? `<button type="button" class="ibtn boxed" data-senders title="Senders you’ve used">${icon("users", 13)}</button>` : ""}</div>
      </div></div>
      <div class="field c-to"><label class="label" for="c-to">To</label><input class="input" id="c-to" data-c="to" placeholder="ada@example.com" autocomplete="off"><div class="c-sugg" data-sugg hidden></div><span class="err" data-err hidden>Enter a valid email address</span></div>
      <label class="field"><span class="label">Subject</span><input class="input" data-c="subject" placeholder="Subject"></label>
      <label class="field"><span class="label">Message</span><textarea class="input" data-c="text" rows="7" placeholder="Write your message"></textarea></label></div>`
      : `<p class="desc">Verify a domain first, then you can send from it here.</p>`,
    foot: names.length ? `<button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="button" class="btn btn-primary" data-ok>${icon("send", 13)} Send</button>` : `<button type="button" class="btn btn-ghost" data-cancel>Close</button><a class="btn btn-primary" href="/domains/new">Add a domain</a>`,
    onMount(m: any, close) {
      m.querySelector("[data-cancel]")?.addEventListener("click", () => close(null));
      const ok = m.querySelector("[data-ok]"); if (!ok) return;
      bindSelects(m);
      const setFrom = (p) => {
        m.querySelector('[data-c="name"]').value = p.name; m.querySelector('[data-c="local"]').value = p.addr.split("@")[0];
        const dom = p.addr.split("@")[1], hid = m.querySelector('input[name="domain"]'); hid.value = dom;
        const sb2 = m.querySelector('[data-select="domain"]'); if (sb2) { sb2.dataset.value = dom; sb2.querySelector(".v").textContent = dom; }
      };
      m.querySelector("[data-senders]")?.addEventListener("click", (e) => menu(e.currentTarget, senders.map((p) => ({ label: p.name ? `${p.name} <${p.addr}>` : p.addr, icon: "mail", onClick: () => setFrom(p) })), { align: "right" }));
      // Recipients: recent ones show while typing (or on focus); pick with a click or the arrow keys and Enter.
      const toIn = m.querySelector('[data-c="to"]'), sugg = m.querySelector("[data-sugg]");
      let hi = -1, shown = [];
      const cur = () => toIn.value.split(/[,\s]+/).pop() || "";
      const show = () => {
        const q = cur().toLowerCase(), have = new Set(toIn.value.toLowerCase().split(/[,\s]+/).filter(Boolean));
        shown = recips.filter((r) => !have.has(r) && (!q || r.includes(q))).slice(0, 6); hi = -1;
        sugg.hidden = !shown.length;
        sugg.innerHTML = shown.length ? `<div class="c-sugg-h">Sent before</div>` + shown.map((r, i) => `<button type="button" data-pick="${i}">${icon("mail", 12)}<span class="mono">${esc(r)}</span></button>`).join("") : "";
      };
      const pick = (i) => { const parts = toIn.value.split(/([,\s]+)/); parts[parts.length - 1] = shown[i]; toIn.value = parts.join("") + ", "; sugg.hidden = true; toIn.focus(); };
      toIn.addEventListener("focus", show); toIn.addEventListener("input", show);
      toIn.addEventListener("blur", () => setTimeout(() => { sugg.hidden = true; }, 150));
      toIn.addEventListener("keydown", (e) => {
        if (sugg.hidden || !shown.length) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; sugg.querySelectorAll("[data-pick]").forEach((b, i) => b.classList.toggle("on", i === hi)); }
        else if (e.key === "Enter" && hi >= 0) { e.preventDefault(); pick(hi); }
        else if (e.key === "Escape") { e.stopPropagation(); sugg.hidden = true; }
      });
      sugg.addEventListener("mousedown", (e) => { const b = (e.target as HTMLElement).closest("[data-pick]") as HTMLElement; if (b) { e.preventDefault(); pick(+b.dataset.pick); } });
      setTimeout(() => toIn.focus(), 40);
      const v = (k) => m.querySelector(`[data-c="${k}"]`).value.trim();
      ok.onclick = async () => {
        const to = v("to").replace(/[,\s]+$/, ""), err = m.querySelector("[data-err]");
        const local = v("local").replace(/@.*$/, ""), domain = m.querySelector('input[name="domain"]').value;
        if (!/^[a-z0-9._%+-]+$/i.test(local)) { m.querySelector('[data-c="local"]').classList.add("bad"); m.querySelector('[data-c="local"]').focus(); return; }
        err.hidden = valid(to) && !!to; if (!err.hidden) { m.querySelector('[data-c="to"]').classList.add("bad"); return; }
        if (!v("subject")) { m.querySelector('[data-c="subject"]').classList.add("bad"); m.querySelector('[data-c="subject"]').focus(); return toast("Add a subject", "err"); }
        if (!v("text")) { m.querySelector('[data-c="text"]').classList.add("bad"); m.querySelector('[data-c="text"]').focus(); return toast("Write a message", "err"); }
        const name = v("name").replace(/[<>"]/g, "");
        ok.disabled = true;
        try {
          const r = await api("POST", "/emails", { from: name ? `${name} <${local}@${domain}>` : `${local}@${domain}`, to: to.split(/[,\s]+/).filter(Boolean), subject: v("subject"), text: v("text") });
          try { localStorage.setItem(lastKey, JSON.stringify({ name, addr: `${local}@${domain}`.toLowerCase() })); } catch { /* ignore */ }
          close(); toast("Email sent"); done?.(); if (r?.id) ctx.navigate(`/emails/${r.id}`);
        } catch (e2) { ok.disabled = false; errToast(e2); }
      };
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
  root.innerHTML = `<div class="page wide">
    <div class="page-head"><div class="head-ico">${icon("mail", 16)}</div><div style="min-width:0"><div class="eyebrow">Email</div><h1 class="ellipsis">${esc(title)}</h1></div>
      <div class="actions">${!inbound ? statusCell(e.status) : ""}<button class="btn btn-secondary" data-share>${icon("link", 13)} Share</button><button class="ibtn boxed" data-more>${icon("more")}</button></div></div>
    <div class="facts"><div><div class="k">From</div><div class="v" title="${esc(e.from)}">${esc(e.from)}</div></div><div><div class="k">Subject</div><div class="v" title="${esc(e.subject)}">${esc(e.subject)}</div></div><div><div class="k">To</div><div class="v" title="${esc((e.to || []).join(", "))}">${esc((e.to || []).join(", "))}</div></div><div><div class="k">ID</div><div class="v mono" style="font-size:calc(12px + var(--fs-up, 0px));cursor:pointer" data-copy="${e.id}" data-copy-msg="Email ID copied">${esc(e.id.slice(0, 23))}</div></div></div>
    ${e.error ? `<div class="banner warn">${icon("alert", 14)} ${esc(e.error)}</div>` : ""}
    <div class="card" style="margin-bottom:16px"><div class="row-flex card-pad" style="padding-bottom:6px"><h3>Email events</h3><span class="dim" style="margin-left:auto;font-size:calc(12px + var(--fs-up, 0px))">Times in ${esc(TZ)}</span></div>
      <div class="timeline" style="padding:6px 14px 14px">${tlEvents.length ? tlEvents.map((ev, i) => `<div class="tl-item" data-ev="${i}"><div class="tl-dot">${statusIcon(ev.type === "sent" ? "sent" : ev.type, 13)}</div><div class="n">${EVENT_INFO[ev.type][0]}</div><div class="t">${fmtDateTime(ev.created_at, ev.type === "sent" || ev.type === "delivered")}</div></div>`).join("") : `<div class="dim" style="padding:10px">${e.status === "queued" ? "Queued for sending…" : "No events yet."}</div>`}</div></div>
    <div class="card"><div class="row-flex" style="padding:10px 12px;gap:4px">${["Preview", "Plain text", "HTML", ...(inbound ? ["Headers"] : ["Insights"])].map((t) => `<button class="seg-tab" data-view="${t.toLowerCase()}">${t}</button>`).join("")}</div><div data-view-body></div></div>
    ${e.attachments?.length ? `<h3 class="section-title">Attachments</h3><div class="chip-row">${e.attachments.map((a, i) => `<span class="pill" ${attAttr(e.id, a, i, e.direction === "inbound")}>${icon("download", 12)} ${esc(a.filename)} <span class="dim">${a.size ? Math.ceil(a.size / 1024) + " KB" : ""}</span></span>`).join("")}</div>` : ""}
  </div>`;
  const vb = root.querySelector("[data-view-body]");
  const drawView = () => {
    root.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === tab));
    if (tab === "preview") {
      vb.innerHTML = `<div class="preview-stage"><iframe class="preview-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" style="max-width:680px;height:420px"></iframe></div>`;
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
