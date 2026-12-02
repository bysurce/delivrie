import { sb, state } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, num, pct, toast, emptyState, skeletonRows, pager, selectHtml, bindSelects, codeBlock, badge, on, debounce } from "../lib/ui.js";
import { lineChart, dayKey } from "../lib/chart.js";

const T = () => state.team.id;

// Figma Insights 1.1 · Overview: five figures against the period before, sent and opened over time, bounces by day and
// the most sent subjects.
function bars(host, labels, a, b) {
  const W = 640, H = 120, n = a.length || 1, max = Math.max(1, ...a.map((v, i) => v + (b[i] || 0)));
  const bw = Math.max(3, (W / n) * 0.62), gap = W / n;
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H + 4}" preserveAspectRatio="none" class="ov-bars" role="img" aria-label="Bounces and complaints by day">${[0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" class="g"/>`).join("")}${a.map((v, i) => {
    const h1 = (v / max) * H, h2 = ((b[i] || 0) / max) * H, x = i * gap + (gap - bw) / 2;
    return `<g><title>${esc(labels[i])}: ${num(v)} bounced, ${num(b[i] || 0)} complained</title><rect x="${x}" y="${H - h1}" width="${bw}" height="${h1}" rx="1.5" fill="#fde050"/><rect x="${x}" y="${H - h1 - h2}" width="${bw}" height="${h2}" rx="1.5" fill="#a7a9f0"/></g>`;
  }).join("")}</svg>`;
}
export async function metrics(ctx) {
  ctx.crumb("chart", "Overview");
  const root = ctx.root;
  const f = { days: ctx.query.days || "30", domain: ctx.query.domain || "" };
  const { data: domains } = await sb.from("domains").select("id,name").eq("team_id", T());
  root.innerHTML = `<div class="page ov-page"><div class="page-head"><h1>Overview</h1><div class="actions"><div style="width:170px">${selectHtml("days", [["7", "Last 7 days"], ["14", "Last 14 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]].map(([value, label]) => ({ value, label })), f.days)}</div><div style="width:170px">${selectHtml("domain", [{ value: "", label: "All domains" }, ...(domains || []).map((d) => ({ value: d.id, label: d.name }))], f.domain)}</div><a class="btn btn-secondary" href="/logs">${icon("list", 13)} Logs</a></div></div><div data-body></div></div>`;
  const body = root.querySelector("[data-body]");
  async function load() {
    history.replaceState({}, "", "/metrics?" + new URLSearchParams(Object.entries({ days: f.days, domain: f.domain }).filter(([, v]) => v)));
    const days = +f.days; const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    const before = new Date(since); before.setDate(before.getDate() - days);
    body.innerHTML = `<div class="ov-kpis">${Array(5).fill('<div class="ov-k"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="width:40%;height:22px;margin-top:10px"></div></div>').join("")}</div>`;
    const [{ data, error }, { data: prev }, { data: recent }] = await Promise.all([
      sb.rpc("email_metrics", { p_team: T(), p_since: since.toISOString(), p_domain: f.domain || null }),
      sb.rpc("email_metrics", { p_team: T(), p_since: before.toISOString(), p_domain: f.domain || null }),
      sb.from("emails").select("subject,status").eq("team_id", T()).eq("direction", "outbound").gte("created_at", since.toISOString()).order("created_at", { ascending: false }).limit(2000),
    ]);
    if (error) throw error;
    const map = Object.fromEntries((data || []).map((r) => [String(r.day).slice(0, 10), r]));
    const dates = Array.from({ length: days }, (_, i) => { const d = new Date(since); d.setDate(d.getDate() + i); return d; });
    const series = (k) => dates.map((d) => Number(map[dayKey(d)]?.[k] || 0));
    const sum = (rows, k) => (rows || []).reduce((a, r) => a + Number(r[k] || 0), 0);
    const earlier = (prev || []).filter((r) => new Date(r.day) < since);
    const cur = { sent: sum(data, "sent"), delivered: sum(data, "delivered"), opened: sum(data, "opened"), clicked: sum(data, "clicked"), bounced: sum(data, "bounced"), complained: sum(data, "complained") };
    const old = { sent: sum(earlier, "sent"), delivered: sum(earlier, "delivered"), opened: sum(earlier, "opened"), clicked: sum(earlier, "clicked"), bounced: sum(earlier, "bounced") };
    if (!cur.sent) { body.innerHTML = emptyState({ icon: "chart", title: "No email activity yet", desc: "Once you send email, delivery, bounce and engagement trends show up here.", action: `<a class="btn btn-secondary" href="/onboarding">Send your first email</a>` }); return; }
    const rate = (o, k) => (o.sent ? o[k] / o.sent : 0);
    const delta = (k) => { if (!old.sent) return ""; const d = (rate(cur, k) - rate(old, k)) * 100; return `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} pts`; };
    const prevLabel = days === 30 ? "vs the 30 days before" : `vs the ${days} days before`;
    const sentD = old.sent ? `${cur.sent >= old.sent ? "+" : "−"}${Math.abs(Math.round((cur.sent / old.sent - 1) * 100))}% ${prevLabel}` : "";
    const br = rate(cur, "bounced");
    const k = (label, v, sub, bad = false) => `<div class="ov-k"><span class="l">${label}</span><b class="${bad ? "bad" : ""}">${v}</b><span class="s">${sub}</span></div>`;
    // the most sent subjects in the period (from the latest 2,000 emails)
    const subj = new Map<string, { n: number; o: number }>();
    for (const e of recent || []) { const x = subj.get(e.subject || "(no subject)") || { n: 0, o: 0 }; x.n++; if (e.status === "opened" || e.status === "clicked") x.o++; subj.set(e.subject || "(no subject)", x); }
    const top = [...subj.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
    body.innerHTML = `<div class="ov-kpis">${k("Sent", num(cur.sent), sentD || "&nbsp;")}${k("Delivered", pct(rate(cur, "delivered")), num(cur.delivered))}${k("Opened", pct(rate(cur, "opened")), delta("opened") || num(cur.opened))}${k("Clicked", pct(rate(cur, "clicked")), delta("clicked") || num(cur.clicked))}${k("Bounced", pct(br), delta("bounced") || num(cur.bounced), br > 0.04)}</div>
      ${br > 0.04 ? `<div class="banner warn" style="margin-top:14px">${icon("alert", 14)} Your bounce rate is above 4%. Clean your list and check your suppressions: high rates can get sending paused.<a class="btn btn-secondary btn-sm" href="/docs/deliverability">Improve deliverability</a></div>` : ""}
      <div class="ov-card"><div class="ov-h"><b>Sent and opened</b><span class="lg"><i style="background:#fde050"></i>Sent<i style="background:#7aa7f5"></i>Opened</span></div><div data-chart></div></div>
      <div class="ov-two"><div class="ov-card"><div class="ov-h"><b>Bounces by day</b><span class="lg"><i style="background:#fde050"></i>Bounced<i style="background:#a7a9f0"></i>Complained</span></div><div data-bars></div></div>
        <div class="ov-card"><div class="ov-h"><b>Top emails</b><span class="lg">opened</span></div>${top.length ? `<div class="ov-top">${top.map(([s, x]) => `<div><span class="ellipsis">${esc(s)}</span><code>${num(x.n)}</code><b>${pct(x.n ? x.o / x.n : 0)}</b></div>`).join("")}</div>` : '<p class="dim">No emails in this period.</p>'}</div></div>
      <p class="hint" style="margin-top:12px">Opens and clicks only count domains with tracking on, and opens are approximate because some mail apps preload images.</p>`;
    const labels = dates.map((d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    lineChart(body.querySelector("[data-chart]"), { labels, series: [{ name: "Sent", color: "#fde050", values: series("sent") }, { name: "Opened", color: "#7aa7f5", values: series("opened") }] });
    bars(body.querySelector("[data-bars]"), labels, series("bounced"), series("complained"));
  }
  bindSelects(root, (key, v) => { f[key] = v; load(); });
  await load();
}

const METHOD_C = { GET: "blue", POST: "green", PATCH: "yellow", PUT: "yellow", DELETE: "red" };
const codeBadge = (s) => badge(String(s), s >= 500 ? "red" : s >= 400 ? "orange" : "green");
export async function logs(ctx) {
  ctx.crumb("list", "Logs");
  const root = ctx.root;
  const f = { status: ctx.query.status || "", method: ctx.query.method || "", key: ctx.query.key || "", q: ctx.query.q || "", page: +ctx.query.page || 1 };
  const { data: keys } = await sb.from("api_keys").select("id,name").eq("team_id", T());
  const keyName = Object.fromEntries((keys || []).map((k) => [k.id, k.name]));
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>Logs</h1></div>
    <div class="filters"><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search endpoint" value="${esc(f.q)}"></div>
      <div style="width:140px">${selectHtml("status", [{ value: "", label: "All statuses" }, { value: "2", label: "2xx success" }, { value: "4", label: "4xx client error" }, { value: "5", label: "5xx server error" }], f.status)}</div>
      <div style="width:130px">${selectHtml("method", [{ value: "", label: "All methods" }, ...["GET", "POST", "PATCH", "DELETE"].map((m) => ({ value: m, label: m }))], f.method)}</div>
      <div style="width:170px">${selectHtml("key", [{ value: "", label: "All sources" }, ...(keys || []).map((k) => ({ value: k.id, label: k.name }))], f.key)}</div></div><div data-body></div></div>`;
  const body = root.querySelector("[data-body]");
  async function load() {
    history.replaceState({}, "", "/logs" + (() => { const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === "page" && v === 1))); return p.toString() ? "?" + p : ""; })());
    body.innerHTML = `<div class="table-wrap"><table class="t"><tbody>${skeletonRows(5, 8)}</tbody></table></div>`;
    let q = sb.from("request_logs").select("id,endpoint,method,status,user_agent,api_key_id,created_at", { count: "exact" }).eq("team_id", T()).order("created_at", { ascending: false });
    if (f.status) q = q.gte("status", +f.status * 100).lt("status", +f.status * 100 + 100);
    if (f.method) q = q.eq("method", f.method);
    if (f.key) q = q.eq("api_key_id", f.key);
    if (f.q) q = q.ilike("endpoint", `%${f.q.replace(/[%,]/g, "")}%`);
    const { data, count, error } = await q.range((f.page - 1) * 25, f.page * 25 - 1);
    if (error) throw error;
    if (!count) { body.innerHTML = emptyState({ icon: "list", title: f.q || f.status || f.method || f.key ? "No logs match" : "No API requests yet", desc: "Every API request your team makes is logged here for 30 days, with the request and response bodies." }); return; }
    body.innerHTML = `<div class="table-wrap"><table class="t"><thead><tr><th>Endpoint</th><th>Status</th><th>Method</th><th>Source</th><th class="r">Created</th></tr></thead><tbody>${data.map((l) => `<tr class="clickable" data-id="${l.id}"><td class="mono" style="font-size:calc(12.5px + var(--fs-up, 0px))">${esc(l.endpoint)}</td><td>${codeBadge(l.status)}</td><td>${badge(l.method, METHOD_C[l.method] || "gray")}</td><td class="muted ellipsis" style="max-width:200px">${esc(l.api_key_id ? keyName[l.api_key_id] || "Deleted key" : l.user_agent || "Dashboard")}</td><td class="r muted" title="${esc(fmtDateTime(l.created_at, true))}">${ago(l.created_at)}</td></tr>`).join("")}</tbody></table></div>${pager(f.page, count, 25, "request")}`;
  }
  root.querySelector("[data-q]").addEventListener("input", debounce((e) => { f.q = e.target.value.trim(); f.page = 1; load(); }, 300));
  bindSelects(root, (k, v) => { f[k] = v; f.page = 1; load(); });
  on(root, "click", "[data-page]", (_e, b) => { f.page = +b.dataset.page; load(); });
  on(root, "click", "tr[data-id]", (_e, tr) => ctx.navigate(`/logs/${tr.dataset.id}`));
  await load();
}

export async function log(ctx) {
  const { data: l } = await sb.from("request_logs").select("*").eq("id", ctx.params.id).maybeSingle();
  if (!l) { toast("Log not found", "err"); return ctx.navigate("/logs", { replace: true }); }
  ctx.crumb("list", `${l.method} ${l.endpoint}`, ["Logs", "/logs"]);
  let keyName = "Dashboard";
  if (l.api_key_id) { const { data: k } = await sb.from("api_keys").select("name").eq("id", l.api_key_id).maybeSingle(); keyName = k?.name || "Deleted key"; }
  const json = (o) => o == null ? `<p class="dim">No body</p>` : codeBlock(JSON.stringify(o, null, 2), { lang: "json" });
  const emailId = l.response_body?.id && /^\/emails/.test(l.endpoint) ? l.response_body.id : null;
  ctx.root.innerHTML = `<div class="page wide"><div class="page-head"><div class="row-flex">${badge(l.method, METHOD_C[l.method] || "gray")}<h1 class="mono" style="font-size:18px">${esc(l.endpoint)}</h1></div>${emailId ? `<div class="actions"><a class="btn btn-secondary" href="/emails/${esc(emailId)}">${icon("mail", 13)} View email</a></div>` : ""}</div>
    <div class="facts" style="grid-template-columns:repeat(4,1fr)"><div><div class="k">Status</div><div class="v">${codeBadge(l.status)}</div></div><div><div class="k">Created</div><div class="v">${fmtDateTime(l.created_at, true)}</div></div><div><div class="k">Source</div><div class="v">${esc(keyName)}</div></div><div><div class="k">User agent</div><div class="v ellipsis" title="${esc(l.user_agent || "")}">${esc(l.user_agent || "—")}</div></div></div>
    <h3 class="section-title">Request body</h3>${json(l.request_body)}<h3 class="section-title">Response body</h3>${json(l.response_body)}</div>`;
}
