import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, num, toast, errToast, menu, confirmModal, emptyState, skeletonRows, statusBadge, selectHtml, bindSelects, on, codeBlock, drawer, modal } from "../lib/ui.js";

const T = () => state.team.id;
const FLAG = { "af-south-1": "🇿🇦", "us-east-1": "🇺🇸", "us-east-2": "🇺🇸", "us-west-2": "🇺🇸", "eu-west-1": "🇮🇪", "eu-west-2": "🇬🇧", "eu-central-1": "🇩🇪", "eu-north-1": "🇸🇪", "ap-south-1": "🇮🇳", "ap-southeast-1": "🇸🇬", "ap-southeast-2": "🇦🇺", "ap-northeast-1": "🇯🇵", "ca-central-1": "🇨🇦", "sa-east-1": "🇧🇷" };

export async function list(ctx) {
  ctx.crumb("globe", "Domains");
  const root = ctx.root;
  let tab = ctx.query.tab || "all";
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>Domains <span class="cnt" data-count></span></h1><div class="actions"><a class="btn btn-primary" href="/domains/new">${icon("plus", 13)} Add domain</a></div></div>
    <div class="etabs" role="tablist"><button type="button" data-tab="all">All domains</button><button type="button" data-tab="verified">Verified<i data-tc="verified"></i></button><button type="button" data-tab="pending">Pending<i data-tc="pending"></i></button></div>
    <div data-body class="flush"><div class="erows">${skeletonRows(3, 1).replace(/<\/?(tr|td)[^>]*>/g, "")}</div></div></div>`;
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [{ data, error }, { data: vol }] = await Promise.all([sb.from("domains").select("*").eq("team_id", T()).order("created_at", { ascending: false }), sb.rpc("domain_volume", { p_team: T(), p_since: since })]);
  if (error) throw error;
  const v = Object.fromEntries((vol || []).map((r) => [r.domain_id, r]));
  const body = root.querySelector("[data-body]");
  root.querySelector("[data-count]").textContent = `(${data.length})`;
  const isV = (d) => d.status === "verified";
  root.querySelector('[data-tc="verified"]').textContent = data.filter(isV).length || "";
  root.querySelector('[data-tc="pending"]').textContent = data.filter((d) => !isV(d)).length || "";
  const draw = () => {
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    const rows = data.filter((d) => tab === "all" || (tab === "verified" ? isV(d) : !isV(d)));
    if (!data.length) { body.innerHTML = emptyState({ icon: "globe", title: "Add your sending domain", desc: "Send from your own domain so emails land in the inbox and carry your brand.", action: `<a class="btn btn-primary" href="/domains/new">${icon("plus", 13)} Add domain</a><a class="btn btn-secondary" href="/docs/domains">Read the guide</a>` }); return; }
    if (!rows.length) { body.innerHTML = emptyState({ icon: "globe", title: tab === "verified" ? "No verified domains yet" : "Nothing pending", desc: tab === "verified" ? "Domains show up here once their DNS records check out." : "Every domain you added is verified." }); return; }
    body.innerHTML = `<div class="erows">${rows.map((d) => `<a class="erow" href="/domains/${d.id}" data-id="${d.id}"><span class="to cell">${icon("globe", 14, "dim")}<span class="ellipsis">${esc(d.name)}</span></span><span class="subj dim">${FLAG[d.region] || ""} ${esc(d.region)}${d.receiving_enabled ? " · Receiving" : ""}</span><span class="grow"></span><span class="when">${num(v[d.id]?.emails)} emails · 30d</span><span class="when">${ago(d.created_at)}</span>${statusBadge(d.status)}<button class="ibtn" aria-label="More actions" data-row="${d.id}" aria-label="More">${icon("more")}</button></a>`).join("")}</div>`;
  };
  draw();
  on(root, "click", "[data-tab]", (_e, b) => { tab = b.dataset.tab; draw(); });
  on(root, "click", "[data-row]", (e, b) => { e.preventDefault(); e.stopPropagation(); const d = data.find((x) => x.id === b.dataset.row); menu(b, [
    { label: "View DNS records", icon: "list", onClick: () => ctx.navigate(`/domains/${d.id}`) },
    { label: "Verify now", icon: "refresh", onClick: () => verify(d.id).then(() => ctx.navigate("/domains", { replace: true })) },
    { label: "Copy ID", icon: "copy", onClick: () => navigator.clipboard.writeText(d.id).then(() => toast("ID copied")) },
    { sep: true }, { label: "Delete", icon: "trash", danger: true, onClick: () => del(d, ctx) }], { align: "right" }); });
}
async function verify(id) { try { const d = await api("POST", `/domains/${id}/verify`); toast(d.status === "verified" ? "Domain verified" : "Checked DNS — some records aren’t visible yet", d.status === "verified" ? "ok" : "info"); return d; } catch (e) { errToast(e); } }
async function del(d, ctx) {
  if (!(await confirmModal({ title: "Delete domain", desc: `You won’t be able to send from <b>${esc(d.name)}</b> anymore and API keys scoped to it stop working. Remove its DNS records afterwards.`, confirm: "Delete domain", typed: d.name }))) return;
  try { await api("DELETE", `/domains/${d.id}`); toast("Domain deleted"); ctx.navigate("/domains"); } catch (e) { errToast(e); }
}

export async function add(ctx) {
  ctx.crumb("globe", "Add domain", ["Domains", "/domains"]);
  const root = ctx.root;
  let status = null;
  try { status = await api("GET", "/dashboard/status"); } catch { }
  const regions = status?.regions?.length ? status.regions : [{ id: "eu-west-1", label: "Ireland (eu-west-1)" }];
  root.innerHTML = `<div class="page narrow"><div class="page-head"><h1>Add domain</h1></div>
    ${status && !status.aws?.configured ? `<div class="banner warn">${icon("alert", 14)} Sending isn’t set up on this workspace yet, so domains can’t be added. Contact support@delivrie.io.</div>` : ""}
    <div class="steps"><div class="step active"><div class="step-num">1</div><div class="step-card"><h3>Domain</h3><p class="sub">We recommend a subdomain like <span class="mono">updates.example.com</span> to keep your sending reputation separate from your main domain.</p>
      <div class="field"><label>Name</label><input class="input" data-name placeholder="updates.example.com" autofocus></div>
      ${regions.length > 1 ? `<div class="field" style="margin-top:12px"><label>Region</label>${selectHtml("region", regions.map((r) => ({ value: r.id, label: `${FLAG[r.id] || ""} ${r.label}` })), (regions.find((r) => r.id === state.user?.user_metadata?.region) || regions[0]).id)}<span class="hint">Where emails are sent from. Pick the one closest to your users — it can’t be changed later.</span></div>` : `<input type="hidden" name="region" value="${regions[0].id}">`}
      <details style="margin-top:14px"><summary class="muted" style="cursor:pointer">Advanced options</summary><div style="display:flex;flex-direction:column;gap:12px;margin-top:12px">
        <div class="field"><label>Custom return path</label><input class="input mono" data-rp value="send"><span class="hint">Subdomain used for SPF and bounces. Defaults to <span class="mono">send</span>.</span></div>
        <label class="row-flex" style="justify-content:space-between"><span>Click tracking</span><input type="checkbox" class="toggle" data-click checked></label>
        <label class="row-flex" style="justify-content:space-between"><span>Open tracking</span><input type="checkbox" class="toggle" data-open checked></label>
        <label class="row-flex" style="justify-content:space-between"><span>Receive emails on this domain</span><input type="checkbox" class="toggle" data-recv></label></div></details>
      <div class="row-flex" style="margin-top:16px"><button class="btn btn-primary" data-add>Add domain</button></div></div></div>
      <div class="step disabled"><div class="step-num">2</div><div class="step-card"><h3>Add DNS records</h3><p class="sub">Copy the records into your DNS provider.</p></div></div>
      <div class="step disabled"><div class="step-num">3</div><div class="step-card"><h3>Verify</h3><p class="sub">We check DNS automatically every few minutes for 72 hours.</p></div></div></div></div>`;
  bindSelects(root);
  const go = async (e) => {
    const name = root.querySelector("[data-name]").value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name)) return toast("Enter a valid domain like updates.example.com", "err");
    const btn = root.querySelector("[data-add]"); btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Adding`;
    try {
      const d = await api("POST", "/domains", { name, region: root.querySelector("input[name=region]").value, return_path: root.querySelector("[data-rp]").value.trim() || "send", click_tracking: root.querySelector("[data-click]").checked, open_tracking: root.querySelector("[data-open]").checked, receiving_enabled: root.querySelector("[data-recv]").checked });
      toast("Domain added — now add the DNS records"); ctx.navigate(`/domains/${d.id}?new=1`);
    } catch (err) {
      btn.disabled = false; btn.textContent = "Add domain";
      if (err.status === 409 && /another Delivrie team/.test(err.message)) return showClaim(name);
      errToast(err);
    }
  };
  // Figma 7.4: the domain is on another team. Offer to claim it by proving DNS control.
  const showClaim = (name) => {
    const input = root.querySelector("[data-name]");
    input.classList.add("error");
    root.querySelector("[data-claim-box]")?.remove();
    input.closest(".field").insertAdjacentHTML("beforeend", `<div class="field-err">${esc(name)} is already added to another Delivrie team.</div><div class="claim-box" data-claim-box>${icon("alert", 15)}<div class="grow"><b>Is this your domain?</b><span>If a former teammate or agency added ${esc(name)} to their own team, you can prove you control its DNS and move it here. The other team loses access to send from it and gets a domain.updated webhook.</span><button class="btn btn-primary btn-sm" data-claim>Claim ${esc(name)}</button></div></div>`);
    root.querySelector("[data-claim]").onclick = () => claimModal(ctx, name, root.querySelector("input[name=region]").value);
    input.addEventListener("input", () => { input.classList.remove("error"); root.querySelector("[data-claim-box]")?.remove(); root.querySelector(".field-err")?.remove(); }, { once: true });
  };
  root.querySelector("[data-add]").onclick = go;
  root.querySelector("[data-name]").addEventListener("keydown", (e) => { if (e.key === "Enter") go(e); });
}

async function claimModal(ctx, name, region) {
  let cl;
  try { cl = await api("POST", "/domains/claims", { name, region }); } catch (e) { return errToast(e); }
  const { modal, copyText } = await import("../lib/ui.js");
  modal({ title: `Claim ${esc(name)}`, body: `<p class="desc">Add this TXT record at your DNS provider to prove you control ${esc(name)}. You can remove it once the claim completes.</p>
      <div class="table-wrap"><table class="t"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th></th></tr></thead><tbody><tr><td class="mono">${cl.record.type}</td><td class="mono">${esc(cl.record.name)}</td><td class="mono">${esc(cl.record.value)}</td><td class="act"><button class="ibtn" data-copyv title="Copy value">${icon("copy", 13)}</button></td></tr></tbody></table></div>
      <p class="hint" style="margin-top:10px">${icon("clock", 12)} Claims expire after 72 hours (${fmtDateTime(cl.expires_at)}). DNS changes can take up to an hour.</p><div data-claim-msg></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-go>Verify and claim</button>`,
    onMount(m, close) {
      m.querySelector("[data-copyv]").onclick = () => copyText(cl.record.value, "Value copied");
      m.querySelector("[data-go]").onclick = async (ev) => {
        const b = ev.currentTarget; b.disabled = true; b.innerHTML = `<span class="spinner"></span> Checking DNS`;
        try {
          const r = await api("POST", `/domains/claims/${cl.id}/verify`);
          if (r.claimed) { close(); toast(`${name} moved to ${state.team.name}`); return ctx.navigate(`/domains/${r.domain_id}`); }
          m.querySelector("[data-claim-msg]").innerHTML = `<div class="banner warn" style="margin:10px 0 0">${icon("alert", 14)} ${esc(r.message)}</div>`;
        } catch (e) { errToast(e); }
        b.disabled = false; b.textContent = "Verify and claim";
      };
    } });
}

export const recStatus = (s) => s === "conflict" ? `<span class="cell" style="color:var(--red)">${icon("alert", 12)} Conflict</span>` : s === "verified" ? `<span class="cell" style="color:var(--green-2)">${icon("check-circle", 12)} Verified</span>` : s === "optional" ? `<span class="dim">Optional</span>` : s === "failed" ? `<span class="cell" style="color:var(--red)">${icon("x-circle", 12)} Not found</span>` : `<span class="cell dim">${icon("clock", 12)} Pending</span>`;
export function recordsTable(d, group) {
  const recs = (d.records || []).filter((r) => group.includes(r.group));
  if (!recs.length) return "";
  // Records another provider left on the same host (a second MX, a second SPF): Amazon rejects the setup until they go.
  const clash = recs.filter((r) => r.status === "conflict" && r.conflict?.length);
  const host = (r) => (r.name && r.name !== "@" ? `${r.name}.${d.name}` : d.name);
  const clashNote = clash.length ? `<div class="banner warn" style="margin-top:12px">${icon("alert", 14)}<div><b>Remove the old records on ${esc(host(clash[0]))}</b><p class="muted" style="margin:4px 0 0">It still has records from another email provider. Delete these at your DNS provider and keep only the ones in the table below:</p><ul style="margin:6px 0 0;padding-left:18px">${clash.flatMap((r) => r.conflict.map((v) => `<li class="mono">${esc(r.type)} ${esc(host(r))} → ${esc(v)}</li>`)).join("")}</ul></div></div>` : "";
  return clashNote + `<div class="table-wrap"><table class="t"><thead><tr><th>Type</th><th>Name</th><th>Content</th><th>TTL</th><th>Priority</th><th>Status</th></tr></thead><tbody>${recs.map((r) => `<tr><td class="mono">${esc(r.type)}</td><td><button class="mono copyable" data-copy="${esc(r.name)}" title="Copy">${esc(r.name)} ${icon("copy", 11, "dim")}</button></td><td style="max-width:320px"><button class="mono copyable ellipsis" style="max-width:300px;display:inline-flex;gap:4px" data-copy="${esc(r.value)}" title="${esc(r.value)}"><span class="ellipsis">${esc(r.value)}</span>${icon("copy", 11, "dim")}</button></td><td class="muted">${esc(r.ttl)}</td><td class="muted">${r.priority ?? ""}</td><td>${recStatus(r.status)}</td></tr>`).join("")}</tbody></table></div>`;
}

export async function detail(ctx) {
  const id = ctx.params.id;
  let d;
  try { d = await api("GET", `/domains/${id}`); } catch (e) { toast(e.message, "err"); return ctx.navigate("/domains", { replace: true }); }
  let { data: raw } = await sb.from("domains").select("verified_at,dns_found_at,last_checked_at,created_at").eq("id", id).single();
  ctx.crumb("globe", d.name, ["Domains", "/domains"]);
  const root = ctx.root;
  let tab = ctx.query.tab === "configuration" ? "configuration" : "records";
  let tl = [];
  const steps = () => { tl = [["Domain added", raw.created_at, true], ["DNS records found", raw.dns_found_at || raw.verified_at, !!raw.dns_found_at || d.status === "verified"], ["Domain verified", raw.verified_at, d.status === "verified"]]; };
  steps();
  // After a check, the timeline's dates come from the row again (they're set by the check itself).
  const refreshSteps = async () => { const { data } = await sb.from("domains").select("verified_at,dns_found_at,last_checked_at,created_at").eq("id", id).single(); if (data) raw = data; steps(); };
  // Is this domain's DNS hosted on Cloudflare? Looked up once in the background; it only decides how prominent the
  // "Set up with Cloudflare" button is.
  let onCloudflare = false;
  if (d.status !== "verified") cloudflareNs(d.name).then((yes) => { if (yes) { onCloudflare = true; draw(); } });
  function draw() {
    root.innerHTML = `<div class="page wide"><div class="page-head"><div><div class="eyebrow">${statusBadge(d.status)}<span class="dim" style="margin-left:8px">${FLAG[d.region] || ""} ${esc(d.region_label || d.region)}</span></div><h1 style="margin-top:6px">${esc(d.name)}</h1></div>
      <div class="actions">${d.status !== "verified" && d.name !== "agents.delivrie.io" ? `<button class="btn btn-secondary" data-cloudflare><img src="/assets/cloudflare.png" width="24" height="11" alt="" style="display:block"> Set up with Cloudflare</button>` : ""}<button class="btn btn-secondary" data-verify>${icon("refresh", 13)} Verify DNS</button><button class="ibtn boxed" data-more>${icon("more")}</button></div></div>
      ${ctx.query.new && d.status !== "verified" ? `<div class="banner">${icon("info", 14)} <span>Add these records at your DNS provider (Cloudflare, Route 53, GoDaddy…). Names are relative to <b>${esc(d.name)}</b>; some providers want the full name, e.g. <span class="mono">${esc(d.records?.[0]?.name || "")}.${esc(d.name)}</span>.</span></div>` : ""}
      ${d.name === "agents.delivrie.io" ? `<div class="banner">${icon("lock", 14)} <span>Managed by Delivrie. This domain serves every team's instant agent addresses, so it can't be changed or deleted here. Teams create addresses on it from Inbox → New inbox.</span></div>` : ""}
      ${d.status === "failed" ? `<div class="banner warn">${icon("alert", 14)} We couldn’t find your records within 72 hours. Double-check them, then click Verify DNS to start again.<a class="btn btn-secondary btn-sm" href="/docs#domain-not-verifying">Troubleshoot</a></div>` : ""}
      <div class="card card-pad" style="margin-bottom:18px"><div class="timeline">${tl.map(([n, t, ok]) => `<div class="tl-item"><div class="tl-dot" style="${ok ? "border-color:#2e5b45;background:rgba(63,166,114,.12);color:var(--green-2)" : "color:var(--fg-3)"}">${icon(ok ? "check" : "clock", 13)}</div><div class="n">${n}</div><div class="t">${t ? fmtDateTime(t) : d.status === "pending" ? "Checking…" : "—"}</div></div>`).join("")}</div></div>
      <div class="ul-tabs"><button class="ul-tab ${tab === "records" ? "on" : ""}" data-tab="records">DNS records</button><button class="ul-tab ${tab === "configuration" ? "on" : ""}" data-tab="configuration">Configuration</button></div>
      <div style="margin-top:18px">${tab === "records" ? `
        ${d.status !== "verified" ? `<div class="card card-pad cf-card" style="margin-bottom:18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap"><div style="flex:1;min-width:220px"><div style="font-weight:500">${onCloudflare ? "Your DNS is on Cloudflare" : "DNS on Cloudflare?"}</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Add all of these records automatically instead of copying them one by one.</div></div><button class="btn ${onCloudflare ? "btn-primary" : "btn-secondary"} btn-sm" data-cloudflare><img src="/assets/cloudflare.png" width="24" height="11" alt="" style="display:block"> Set up with Cloudflare</button></div>` : ""}
        <h3 class="section-title" style="margin-top:0">Domain verification <span class="badge gray">DKIM</span></h3>${recordsTable(d, ["dkim"])}
        <h3 class="section-title">Enable sending <span class="badge gray">SPF</span></h3>${recordsTable(d, ["sending"])}<p class="hint" style="margin-top:8px">The MX record points to our sending network’s feedback server. It’s how bounces and spam complaints come back to Delivrie, so copy it exactly as shown.</p>
        <h3 class="section-title">DMARC <span class="dim" style="font-weight:400">Recommended</span></h3>${recordsTable(d, ["dmarc"])}<p class="hint" style="margin-top:8px">Start with <span class="mono">p=none</span>, then move to <span class="mono">quarantine</span> once everything passes. <a class="link" href="/docs#dmarc">Learn more</a></p>
        ${d.receiving_enabled ? `<h3 class="section-title" style="display:flex;align-items:center;gap:8px">Enable receiving <span class="badge gray">MX</span><a class="btn btn-ghost btn-sm" style="margin-left:auto" href="/domains/${d.id}/receiving">Receiving settings ${icon("arrow-right", 12)}</a></h3>${recordsTable(d, ["receiving"])}<p class="hint" style="margin-top:8px">If this domain already receives mail elsewhere, use a subdomain for inbound so you don’t replace your existing MX.</p>` : ""}`
      : `<div class="card"><div style="padding:16px 18px;border-bottom:1px solid var(--border)"><div class="row-flex" style="justify-content:space-between"><div><div style="font-weight:500">Click tracking</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Rewrite links to count clicks on emails from this domain.</div></div><input type="checkbox" class="toggle" data-cfg="click_tracking" ${d.click_tracking ? "checked" : ""}></div></div>
        <div style="padding:16px 18px;border-bottom:1px solid var(--border)"><div class="row-flex" style="justify-content:space-between"><div><div style="font-weight:500">Open tracking</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Add a 1×1 pixel to count opens. Some inboxes preload images, so treat opens as a rough signal.</div></div><input type="checkbox" class="toggle" data-cfg="open_tracking" ${d.open_tracking ? "checked" : ""}></div></div>
        <div style="padding:16px 18px;border-bottom:1px solid var(--border)"><div class="row-flex" style="justify-content:space-between"><div><div style="font-weight:500">TLS</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Opportunistic tries TLS and falls back; Enforced refuses to deliver without it.</div></div><div style="width:170px">${selectHtml("tls", [{ value: "opportunistic", label: "Opportunistic" }, { value: "enforced", label: "Enforced" }], d.tls)}</div></div></div>
        <div style="padding:16px 18px;border-bottom:1px solid var(--border)"><div class="row-flex" style="justify-content:space-between"><div><div style="font-weight:500">Receiving</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Accept email sent to any address @${esc(d.name)} and get it in Emails → Receiving and the <span class="mono">email.received</span> webhook.</div></div><input type="checkbox" class="toggle" data-cfg="receiving_enabled" ${d.receiving_enabled ? "checked" : ""}></div></div>
        <div style="padding:16px 18px"><div class="row-flex" style="justify-content:space-between;gap:16px"><div><div style="font-weight:500">Custom return path</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Subdomain for SPF and bounce handling. Changing it means updating your SPF records.</div></div><div class="row-flex" style="width:260px"><input class="input mono" data-rp value="${esc(d.return_path)}"><span class="dim mono" style="font-size:calc(12px + var(--fs-up, 0px));white-space:nowrap">.${esc(d.name)}</span></div></div><div class="row-flex" style="justify-content:flex-end;margin-top:8px"><button class="btn btn-secondary btn-sm" data-saverp>Save</button></div></div></div>`}</div></div>`;
    bindSelects(root, (k, v) => k === "tls" && patch({ tls: v }));
  }
  async function patch(p) { try { d = await api("PATCH", `/domains/${id}`, p); toast("Saved"); draw(); } catch (e) { errToast(e); draw(); } }
  on(root, "click", "[data-tab]", (_e, b) => { tab = b.dataset.tab; history.replaceState({}, "", `/domains/${id}${tab === "configuration" ? "?tab=configuration" : ""}`); draw(); });
  on(root, "change", "[data-cfg]", (_e, cb) => patch({ [cb.dataset.cfg]: cb.checked }));
  on(root, "click", "[data-saverp]", () => patch({ return_path: root.querySelector("[data-rp]").value.trim().toLowerCase() }));
  const onCfDone = async (u) => { d = { ...d, ...u }; await refreshSteps(); ctx.query.new = null; draw(); };
  on(root, "click", "[data-cloudflare]", async () => {
    const cfg = await api("GET", "/domains/cloudflare/oauth").catch(() => ({ configured: false }));
    cloudflareModal(d, onCfDone, !!cfg.configured);
  });
  // Coming back from "Sign in with Cloudflare" (cf_oauth.ts): ?cf=<state> on success, ?cf_error=<reason> otherwise.
  if (ctx.query.cf_error) { toast(cfErrorMessage(ctx.query.cf_error), "err", 7000); history.replaceState({}, "", `/domains/${id}`); }
  else if (ctx.query.cf) {
    const st = ctx.query.cf; history.replaceState({}, "", `/domains/${id}`);
    api("GET", `/domains/cloudflare/result?state=${encodeURIComponent(st)}`).then(async (res) => {
      if (!res || res.status === "error") return toast(cfErrorMessage((res && res.error) || "error"), "err", 7000);
      const u = await api("GET", `/domains/${id}`).catch(() => null); if (u) { d = u; await refreshSteps(); draw(); }
      cloudflareResultModal(d, res);
    }).catch(() => {});
  }
  on(root, "click", "[data-verify]", async (_e, b) => { if (b.disabled) return; b.disabled = true; b.innerHTML = `<span class="spinner"></span> Checking`; const u = await verify(id); if (u) d = u; await refreshSteps(); ctx.query.new = null; draw(); });
  on(root, "click", "[data-more]", (_e, b) => menu(b, [
    { label: "Copy records as text", icon: "copy", onClick: () => navigator.clipboard.writeText((d.records || []).map((r) => `${r.type}\t${r.name}.${d.name}\t${r.priority ? r.priority + " " : ""}${r.value}`).join("\n")).then(() => toast("Records copied")) },
    { label: "Send with this domain", icon: "code", onClick: () => drawer({ title: "Send from " + esc(d.name), wide: true, body: codeBlock(`curl -X POST ${location.origin}/api/emails \\\n  -H "Authorization: Bearer dlv_xxxxxxxxx" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "from": "${state.team.name} <hello@${d.name}>",\n    "to": ["you@example.com"],\n    "subject": "Hello",\n    "html": "<p>It works!</p>"\n  }'`, { lang: "sh" }) }) },
    { label: "Copy ID", icon: "copy", onClick: () => navigator.clipboard.writeText(id).then(() => toast("ID copied")) },
    ...(d.name === "agents.delivrie.io" ? [] : [{ sep: true }, { label: "Delete domain", icon: "trash", danger: true, onClick: () => del(d, ctx) }])], { align: "right" }));
  draw();
}

// ---- One-click DNS on Cloudflare -----------------------------------------------------------------------------------
// Two ways in. "Continue with Cloudflare" (when the OAuth app is set up, cf_oauth.ts) sends the user to Cloudflare to
// sign in and pick an account; the server adds the records with the consented token. Otherwise — or if they prefer —
// they make a token limited to "Zone: Read" + "DNS: Edit" on a pre-filled Cloudflare page and paste it. Either token
// is used once and never stored, and records are only ever added.

async function cloudflareNs(name) {
  const labels = name.split(".");
  for (let i = 0; i <= labels.length - 2; i++) {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(labels.slice(i).join("."))}&type=NS`, { headers: { accept: "application/dns-json" } });
      const ns = ((await r.json()).Answer || []).filter((a) => a.type === 2).map((a) => String(a.data).toLowerCase());
      if (ns.length) return ns.some((n) => /\.ns\.cloudflare\.com\.?$/.test(n));
    } catch { return false; }
  }
  return false;
}

const CF_TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens?" + new URLSearchParams({
  permissionGroupKeys: JSON.stringify([{ key: "zone", type: "read" }, { key: "dns", type: "edit" }]),
  accountId: "*", zoneId: "all", name: "Delivrie DNS setup",
}).toString();

function cloudflareModal(d, done, cfOauth) {
  const list = (rows, cls) => rows.map((r) => `<li class="${cls}">${cls === "ok" ? icon("check", 13) : cls === "warn" ? icon("alert", 13) : icon("check", 13)} <span class="mono">${esc(r.type)}</span> <span class="mono">${esc(r.name)}</span>${r.reason ? `<div class="dim" style="font-size:calc(12px + var(--fs-up, 0px));margin-top:2px">${esc(r.reason)}</div>` : ""}</li>`).join("");
  const zoneGuess = d.name.split(".").slice(-2).join(".");
  // The three things that happen, shown as they happen, so people can see the token worked (or exactly where it didn't).
  const STEPS = [["token", "Checking your token"], ["zone", `Finding ${zoneGuess} in your Cloudflare account`], ["records", "Adding the DNS records"], ["verify", "Checking the records are live"]];
  const stepRow = ([k, label]) => `<li class="cf-step" data-s="${k}"><span class="cf-dot"></span><div><div class="cf-label">${esc(label)}</div><div class="cf-note"></div></div></li>`;
  const oauthBlock = cfOauth ? `<button class="btn btn-primary" data-cf-oauth style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:8px"><img src="/assets/cloudflare.png" width="24" height="11" alt="" style="display:block"> Continue with Cloudflare</button>
      <p class="hint" style="margin:0 0 16px">You sign in to Cloudflare and choose the account. We add the records and verify — nothing to copy. <span class="dim">Or paste an API token below.</span></p>` : "";
  return modal({ title: "Set up DNS with Cloudflare", body: `<div data-step="form">${oauthBlock}
      <ol class="cf-steps" style="margin:0 0 14px;padding-left:18px;display:flex;flex-direction:column;gap:10px">
        <li><a class="btn btn-secondary btn-sm" href="${esc(CF_TOKEN_URL)}" target="_blank" rel="noopener"><img src="/assets/cloudflare.png" width="24" height="11" alt="" style="display:block"> Create a Cloudflare token ${icon("external", 12)}</a>
          <div class="hint" style="margin-top:6px">The permissions are filled in for you. Under <b>Zone Resources</b>, choose <b>Specific zone</b> and pick <b>${esc(zoneGuess)}</b>, then create the token and copy it.</div></li>
        <li><div class="field" style="margin:0"><label for="cftok">Paste the token</label><input class="input mono" id="cftok" type="password" autocomplete="off" spellcheck="false" placeholder="Cloudflare API token"></div>
          <div class="cf-err" data-err hidden></div></li>
      </ol>
      <p class="hint" style="margin:0">We use the token once to add the records and don't keep it. Existing records are never changed or deleted. You can delete the token in Cloudflare afterwards.</p></div>
      <div data-step="work" hidden><ul class="cf-progress">${STEPS.map(stepRow).join("")}</ul><div data-result></div></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn ${cfOauth ? "btn-secondary" : "btn-primary"}" data-go>Add records</button>`,
    onMount(m, close) {
      const input = m.querySelector("#cftok"), go = m.querySelector("[data-go]"), cancel = m.querySelector("[data-cancel]");
      const cfBtn = m.querySelector("[data-cf-oauth]");
      if (cfBtn) cfBtn.onclick = async () => {
        cfBtn.disabled = true; cfBtn.innerHTML = `<span class="spinner"></span> Taking you to Cloudflare`;
        try { const { url } = await api("POST", `/domains/${d.id}/cloudflare/authorize`); location.href = url; }
        catch (e) { cfBtn.disabled = false; cfBtn.innerHTML = `<img src="/assets/cloudflare.png" width="24" height="11" alt="" style="display:block"> Continue with Cloudflare`; errToast(e); }
      };
      const form = m.querySelector('[data-step="form"]'), work = m.querySelector('[data-step="work"]'), result = m.querySelector("[data-result]"), err = m.querySelector("[data-err]");
      const row = (k) => m.querySelector(`[data-s="${k}"]`);
      const mark = (k, state, note = "") => {
        const r = row(k); r.className = `cf-step ${state}`;
        r.querySelector(".cf-dot").innerHTML = state === "busy" ? `<span class="spinner"></span>` : state === "done" ? icon("check", 12) : state === "fail" ? icon("x", 12) : state === "wait" ? icon("info", 12) : "";
        r.querySelector(".cf-note").innerHTML = note;
      };
      let timers = [];
      const reset = () => { timers.forEach(clearTimeout); timers = []; STEPS.forEach(([k]) => mark(k, "")); result.innerHTML = ""; };
      go.onclick = async () => {
        if (go.dataset.finished) { close(); return; }
        if (go.dataset.retry) { delete go.dataset.retry; work.hidden = true; form.hidden = false; go.textContent = "Add records"; input.select(); input.focus(); return; }
        const token = input.value.trim();
        err.hidden = true;
        if (!token) { input.focus(); err.textContent = "Paste the Cloudflare token first."; err.hidden = false; return; }
        form.hidden = true; work.hidden = false; reset();
        go.disabled = true; go.innerHTML = `<span class="spinner"></span> Working`; cancel.hidden = true;
        mark("token", "busy");
        timers.push(setTimeout(() => { mark("token", "done"); mark("zone", "busy"); }, 700));
        timers.push(setTimeout(() => { mark("zone", "done"); mark("records", "busy"); }, 1500));
        let u;
        try {
          u = await api("POST", `/domains/${d.id}/cloudflare`, { api_token: token });
        } catch (e) {
          timers.forEach(clearTimeout);
          const code = e?.name || e?.body?.name || "";
          const at = code === "cloudflare_token_invalid" || code === "validation_error" ? "token" : code === "cloudflare_zone_not_found" ? "zone" : "records";
          let before = true;
          for (const [k] of STEPS) { if (k === at) before = false; else mark(k, before ? "done" : ""); }
          mark(at, "fail", esc(e?.message || "Something went wrong."));
          result.innerHTML = `<div class="cf-banner fail">${icon("x-circle", 18)}<div><b>${at === "token" ? "That token didn't work" : at === "zone" ? "The token works, but it can't see this domain" : "The records weren't added"}</b><div class="muted">Nothing was changed in Cloudflare. Fix the token and try again.</div></div></div>`;
          go.disabled = false; go.textContent = "Try again"; cancel.hidden = false;
          go.dataset.retry = "1";
          return;
        }
        input.value = "";
        timers.forEach(clearTimeout);
        const r = u.cloudflare;
        mark("token", "done", "Token accepted");
        mark("zone", "done", `Found <b>${esc(r.zone)}</b>`);
        mark("records", "done", r.created.length ? `Added ${r.created.length} record${r.created.length === 1 ? "" : "s"}${r.existing.length ? `, ${r.existing.length} already there` : ""}` : "All records were already there");
        mark("verify", "busy");
        done(u);
        let v = u;
        if (u.status !== "verified") { try { v = await api("POST", `/domains/${d.id}/verify`); done(v); } catch { /* keep the setup result */ } }
        const live = (v.records || []).filter((x) => x.status === "verified" || x.status === "optional").length, total = (v.records || []).length;
        if (v.status === "verified") mark("verify", "done", "All records found. The domain is verified.");
        else mark("verify", "wait", `${live} of ${total} records are live. The email provider usually confirms within a few minutes; we keep checking in the background.`);
        result.innerHTML = `<div class="cf-banner ok">${icon("check-circle", 20)}<div><b>${v.status === "verified" ? `${esc(d.name)} is connected and verified` : "Connected to Cloudflare"}</b><div class="muted">${v.status === "verified" ? "You're ready to send." : "Your records are in Cloudflare. You can close this; the domain turns Verified on its own."}</div></div></div>
          ${r.created.length ? `<details class="cf-details"><summary>Records added</summary><ul class="cf-list">${list(r.created, "ok")}</ul></details>` : ""}
          ${r.skipped.length ? `<p style="margin:12px 0 6px;color:var(--orange)">Needs your attention</p><ul class="cf-list">${list(r.skipped, "warn")}</ul>` : ""}`;
        toast(v.status === "verified" ? `${d.name} is verified` : "Cloudflare connected. DNS records added", "ok");
        go.disabled = false; go.dataset.finished = "1"; go.textContent = "Done";
      };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
      setTimeout(() => input.focus(), 50);
    } });
}


// Shown when the browser returns from "Sign in with Cloudflare" with a finished setup (cf_oauth.ts result).
function cloudflareResultModal(d, res) {
  const data = res.result || {};
  const r = data.cloudflare || { created: [], existing: [], skipped: [], zone: "" };
  const verified = data.status === "verified";
  const list = (rows, cls) => rows.map((x) => `<li class="${cls}">${cls === "warn" ? icon("alert", 13) : icon("check", 13)} <span class="mono">${esc(x.type)}</span> <span class="mono">${esc(x.name)}</span>${x.reason ? `<div class="dim" style="font-size:calc(12px + var(--fs-up, 0px));margin-top:2px">${esc(x.reason)}</div>` : ""}</li>`).join("");
  modal({ title: "Set up DNS with Cloudflare", body: `
    <div class="cf-banner ok">${icon("check-circle", 20)}<div><b>${verified ? `${esc(data.name || d.name)} is connected and verified` : "Connected to Cloudflare"}</b><div class="muted">${verified ? "You're ready to send." : `${data.records_live || 0} of ${data.records_total || 0} records are live. The rest usually confirm within a few minutes; we keep checking in the background.`}</div></div></div>
    ${r.created.length ? `<details class="cf-details" open style="margin-top:12px"><summary>Records added (${r.created.length})</summary><ul class="cf-list">${list(r.created, "ok")}</ul></details>` : `<p class="hint" style="margin-top:12px">Every record was already in Cloudflare.</p>`}
    ${r.skipped.length ? `<p style="margin:12px 0 6px;color:var(--orange)">Needs your attention</p><ul class="cf-list">${list(r.skipped, "warn")}</ul>` : ""}`,
    foot: `<button class="btn btn-primary" data-cancel>Done</button>` });
}

function cfErrorMessage(code) {
  return ({
    denied: "Cloudflare sign-in was cancelled. Nothing was changed.",
    expired: "That Cloudflare link has expired. Start the setup again.",
    domain: "That domain was removed before setup finished.",
    token: "Cloudflare didn't complete the sign-in. Please try again.",
    cloudflare_zone_not_found: "The Cloudflare account you chose doesn't have this domain. Add it to Cloudflare first, or paste a token for the right account.",
    cloudflare_unreachable: "Couldn't reach Cloudflare. Try again in a moment.",
    cloudflare_oauth_unavailable: "Signing in with Cloudflare isn't set up yet. Paste an API token instead.",
  })[code] || "Cloudflare setup didn't finish. Try again, or paste an API token.";
}
