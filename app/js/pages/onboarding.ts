import { api, state, sb, API_BASE } from "../lib/sb.js";
import { esc, icon, toast, errToast, codeBlock, copyText, menu, selectHtml, bindSelects } from "../lib/ui.js";
import { recStatus } from "./domains.js";

export function snippets({ key, from, to, base }) {
  const subject = "Hello World", html = "<p>Congrats on sending your <strong>first email</strong>!</p>";
  return {
    "Node.js": [`// npm install delivrie
import { Delivrie } from 'delivrie';

const delivrie = new Delivrie('${key}');

const { data, error } = await delivrie.emails.send({
  from: '${from}',
  to: '${to}',
  subject: '${subject}',
  html: '${html}',
});`, "js"],
    PHP: [`<?php
// composer require delivrie/delivrie-php
$delivrie = new \\Delivrie\\Delivrie('${key}');

$email = $delivrie->emails->send([
  'from' => '${from}',
  'to' => '${to}',
  'subject' => '${subject}',
  'html' => '${html}',
]);`, "js"],
    Python: [`# pip install delivrie
from delivrie import Delivrie

client = Delivrie("${key}")

email = client.emails.send(
    from_="${from}",
    to="${to}",
    subject="${subject}",
    html="${html}",
)`, "js"],
    Ruby: [`require "net/http"
require "json"

uri = URI("${base}/emails")
req = Net::HTTP::Post.new(uri, "Authorization" => "Bearer ${key}", "Content-Type" => "application/json")
req.body = { from: "${from}", to: "${to}", subject: "${subject}", html: "${html}" }.to_json
Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| puts http.request(req).body }`, "js"],
    Go: [`// go get github.com/bysurce/delivrie/sdk/go
client := delivrie.New("${key}")

sent, err := client.Emails.Send(ctx, &delivrie.SendEmailRequest{
  From:    "${from}",
  To:      []string{"${to}"},
  Subject: "${subject}",
  HTML:    "${html}",
})`, "js"],
    Rust: [`let res = reqwest::Client::new()
    .post("${base}/emails")
    .bearer_auth("${key}")
    .json(&serde_json::json!({
        "from": "${from}", "to": "${to}",
        "subject": "${subject}", "html": "${html}"
    }))
    .send().await?;`, "js"],
    Elixir: [`Req.post!("${base}/emails",
  auth: {:bearer, "${key}"},
  json: %{from: "${from}", to: "${to}", subject: "${subject}", html: "${html}"}
)`, "js"],
    Java: [`HttpRequest req = HttpRequest.newBuilder(URI.create("${base}/emails"))
  .header("Authorization", "Bearer ${key}")
  .header("Content-Type", "application/json")
  .POST(HttpRequest.BodyPublishers.ofString("""
    {"from":"${from}","to":"${to}","subject":"${subject}","html":"${html.replace(/"/g, '\\"')}"}"""))
  .build();
HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString());`, "js"],
    ".NET": [`using var http = new HttpClient();
http.DefaultRequestHeaders.Authorization = new("Bearer", "${key}");
var res = await http.PostAsJsonAsync("${base}/emails", new {
    from = "${from}", to = "${to}",
    subject = "${subject}", html = "${html}"
});`, "js"],
    cURL: [`curl -X POST '${base}/emails' \\
  -H 'Authorization: Bearer ${key}' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "from": "${from}",
    "to": "${to}",
    "subject": "${subject}",
    "html": "${html}"
  }'`, "js"],
  };
}

// Figma 1.7 · Get started and 1.8 · First email sent: four steps as an accordion, the open one outlined in yellow.
export default async function onboarding(ctx) {
  ctx.crumb("terminal", "Get started");
  const root = ctx.root;
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>Get started</h1></div><div class="gs"><p class="gs-sub">Send your first email in 4 steps.</p><div data-steps class="gs-steps"><div class="skeleton" style="height:64px"></div><div class="skeleton" style="height:64px"></div></div><div data-explore></div></div></div>`;
  let status: any = {};
  try { status = await api("GET", "/dashboard/status"); } catch {}
  const tid = state.team.id;
  const head = (n) => sb.from(n).select("id", { count: "exact", head: true }).eq("team_id", tid);
  const [{ data: doms }, keys, mails] = await Promise.all([sb.from("domains").select("name,status").eq("team_id", tid).eq("status", "verified").limit(1), head("api_keys"), head("emails").eq("direction", "outbound")]);
  const verified = doms?.[0]?.name;
  // A team name with a comma or quote would break an unquoted From line.
  const display = `"${String(state.team.name || "").replace(/["\\\r\n]/g, "")}"`;
  let from = status.system_from || (verified ? `${display} <onboarding@${verified}>` : "");
  const to = "delivered@test.delivrie.io";
  const subject = `Hello from ${state.team.name}`;
  let key = sessionStorage.getItem(`dlv_onb_key_${tid}`) || "";
  let hasKey = !!key || (keys.count || 0) > 0;
  let lang = localStorage.getItem("dlv_lang") || "Node.js";
  let reveal = false, sent = (mails.count || 0) > 0, result = null;
  let agentDone = localStorage.getItem(`dlv_onb_agent_${tid}`) === "1";
  let dom = null, checking = false, checkedAt = null, regions = status.regions?.length ? status.regions : [{ id: "eu-west-1", label: "Ireland (eu-west-1)" }];
  try { const { data } = await api("GET", "/domains"); dom = (data || []).find((x) => x.status === "verified") || (data || [])[0] || null; } catch {}
  const domDone = () => dom?.status === "verified";
  const firstOpen = () => !hasKey ? 1 : !sent ? 2 : !domDone() ? 3 : !agentDone ? 4 : 0;
  let open = firstOpen();
  const preferred = state.user?.user_metadata?.region;

  const snipFor = (k) => snippets({ key: k, from: from || "you@yourdomain.com", to, base: API_BASE });
  const stepHtml = (n, done, title, sub, body) => `<section class="gs-step${open === n ? " open" : ""}${done ? " done" : ""}" data-step="${n}">
    <button class="gs-head" data-toggle="${n}" aria-expanded="${open === n}"><span class="gs-dot">${icon(done ? "check" : "plus", 12)}</span><span class="gs-t"><b>${title}</b><small>${sub}</small></span></button>
    ${open === n ? `<div class="gs-body">${body}</div>` : ""}</section>`;

  const keyBody = () => key
    ? `<div class="input-wrap"><input class="input mono" readonly value="${esc(reveal ? key : key.slice(0, 8) + "•".repeat(24))}" style="padding-right:70px"><span class="trail row-flex" style="gap:2px"><button class="ibtn" data-reveal title="Show">${icon(reveal ? "eye-off" : "eye")}</button><button class="ibtn" data-copy="${esc(key)}" data-copy-msg="API key copied">${icon("copy")}</button></span></div><p class="gs-note">Copy it now. You won’t see it again. Create more in <a href="/api-keys">API keys</a>.</p>`
    : hasKey ? `<p class="gs-note">This workspace already has a key. Create another in <a href="/api-keys">API keys</a> if you need one for this app.</p><button class="btn btn-secondary btn-sm" data-addkey>${icon("plus", 13)} Create API key</button>`
    : `<p class="gs-note">Full access for this workspace. You can narrow it later.</p><button class="btn btn-primary btn-sm" data-addkey>${icon("plus", 13)} Create API key</button>`;

  const sendBody = () => {
    const k = key ? (reveal ? key : key.slice(0, 8) + "•".repeat(24)) : "dlv_your_api_key";
    const src = snipFor(k)[lang][0];
    return `<div class="gs-code">${codeBlock(src, { lines: false, copy: false })}<button class="ibtn copy-abs" data-copy="${esc(snipFor(key || "dlv_your_api_key")[lang][0])}" title="Copy">${icon("copy")}</button></div>
      <div class="gs-acts">${from && key ? `<button class="btn btn-primary btn-sm" data-send>${icon("send", 13)} Send test email</button>` : `<button class="btn btn-primary btn-sm" disabled>${icon("send", 13)} Send test email</button>`}
      ${selectHtml("lang", Object.keys(snipFor("x")).map((l) => ({ value: l, label: l })), lang)}<span class="grow"></span><button class="btn btn-ghost btn-sm" data-ai>${icon("sparkle", 13)} Copy for AI</button></div>
      ${!key ? `<p class="gs-note">${hasKey ? "Create a key in step 1 to send from here, or run the snippet with a key you already have." : "Create an API key first."}</p>` : !from ? `<p class="gs-note">${status.aws?.configured === false ? "Sending isn’t configured on this Delivrie install yet." : "Verify a domain to send your first email."}</p>` : ""}`;
  };

  const domainBody = () => {
    if (domDone()) return `<p class="gs-note"><b>${esc(dom.name)}</b> is verified. Send from any address on it, like <span class="mono">hello@${esc(dom.name)}</span>, to anyone.</p>`;
    if (!dom) return `<p class="gs-note">Until then you can only email yourself, your team and the test addresses. Use a subdomain like <span class="mono">mail.yourcompany.com</span> so your app’s email has its own reputation.</p>
      <div class="gs-acts"><input class="input" data-dname placeholder="mail.yourcompany.com" style="flex:1;min-width:200px">${regions.length > 1 ? selectHtml("dregion", regions.map((r) => ({ value: r.id, label: r.label })), (regions.find((r) => r.id === preferred) || regions[0]).id) : ""}<button class="btn btn-primary btn-sm" data-adddomain>${icon("plus", 13)} Add domain</button></div>`;
    const rows = (dom.records || []).filter((r) => ["dkim", "sending", "dmarc"].includes(r.group));
    return `<p class="gs-note">Add these records where you manage DNS. We check every 15 seconds while this page is open.</p>
      <div class="table-wrap"><table class="t onb-recs"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th>Status</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono">${esc(r.type)}</td><td><button class="mono copyable" data-copy="${esc(r.name)}" title="Copy">${esc(r.name)}</button></td><td><button class="mono copyable trunc" data-copy="${esc(r.value)}" title="Copy">${r.priority ? `<span class="dim">${esc(r.priority)}</span> ` : ""}${esc(r.value)}</button></td><td>${recStatus(r.status)}</td></tr>`).join("")}</tbody></table></div>
      <div class="gs-acts"><button class="btn btn-secondary btn-sm" data-checknow ${checking ? "disabled" : ""}>${checking ? '<span class="spinner"></span> Checking' : `${icon("refresh", 13)} Check now`}</button><button class="btn btn-ghost btn-sm" data-copyrecs>${icon("copy", 13)} Copy records</button><span class="grow"></span><span class="dim" style="font-size:12px">${esc(dom.name)} · ${esc(dom.status.replace(/_/g, " "))}${checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}</span></div>`;
  };

  const agentBody = () => `<p class="gs-note">Add Delivrie as an MCP server and your agent can send, read and manage email with your approval.</p>
    <div class="gs-acts"><a class="btn btn-secondary btn-sm" href="/mcp" data-agentdone>${icon("code", 13)} Set up MCP</a><button class="btn btn-ghost btn-sm" data-ai>${icon("sparkle", 13)} Copy for AI</button></div>`;

  const draw = () => {
    const box = root.querySelector("[data-steps]");
    if (result) {
      box.innerHTML = `<div class="gs-ok"><b>Your first email was delivered</b><span class="mono">${esc(subject)} → ${esc(to)} · ${result.ms} ms</span>
        <div class="gs-acts"><a class="btn btn-secondary btn-sm" href="/emails/${esc(result.id)}">View email</a>${domDone() ? "" : `<button class="btn btn-primary btn-sm" data-next>${icon("globe", 13)} Next: add your domain</button>`}</div></div>`;
      return;
    }
    const domainName = dom?.name || (state.user?.email || "").split("@")[1] || "your domain";
    box.innerHTML = [
      stepHtml(1, hasKey, "Create an API key", hasKey ? (key ? "Done · “Onboarding”" : "Done") : "Full access for this workspace", keyBody()),
      stepHtml(2, sent, "Send a test email", sent ? "Done" : "Use our test domain until yours is verified", sendBody()),
      stepHtml(3, domDone(), "Add your domain", domDone() ? `Done · ${esc(dom.name)}` : `So emails come from @${esc(domainName)}`, domainBody()),
      stepHtml(4, agentDone, "Connect an AI agent", "Let Claude or Cursor send for you", agentBody()),
    ].join("");
    bindSelects(box, (name, v) => { if (name === "lang") { lang = v; localStorage.setItem("dlv_lang", lang); draw(); } });
  };
  const verifyNow = async () => {
    if (!dom || dom.status === "verified" || checking) return;
    checking = true; draw();
    try {
      dom = await api("POST", `/domains/${dom.id}/verify`);
      checkedAt = Date.now();
      if (dom.status === "verified") { toast(`${dom.name} is verified`, "ok"); if (!status.system_from) from = `${display} <onboarding@${dom.name}>`; open = firstOpen(); }
    } catch {}
    checking = false; draw();
  };
  const timer = setInterval(() => { if (!root.isConnected) return clearInterval(timer); if (dom && dom.status !== "verified" && document.visibilityState === "visible") verifyNow(); }, 15000);

  root.addEventListener("click", async (e) => {
    const a = (e.target as Element).closest<HTMLElement>("[data-agentdone]");
    if (a) { agentDone = true; try { localStorage.setItem(`dlv_onb_agent_${tid}`, "1"); } catch {} }
    const t = (e.target as Element).closest<HTMLButtonElement>("button"); if (!t) return;
    if (t.dataset.toggle) { const n = +t.dataset.toggle; open = open === n ? 0 : n; draw(); return; }
    if (t.dataset.next !== undefined) { result = null; open = 3; draw(); return; }
    if (t.dataset.addkey !== undefined) {
      t.disabled = true; t.innerHTML = '<span class="spinner"></span>';
      try { const r = await api("POST", "/api-keys", { name: "Onboarding", permission: "full_access" }); key = r.token; hasKey = true; sessionStorage.setItem(`dlv_onb_key_${tid}`, key); toast("API key created"); draw(); }
      catch (err) { errToast(err); t.disabled = false; t.innerHTML = `${icon("plus", 13)} Create API key`; }
    }
    if (t.dataset.reveal !== undefined) { reveal = !reveal; draw(); }
    if (t.dataset.adddomain !== undefined) {
      const name = (root.querySelector("[data-dname]").value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name)) return toast("Enter a domain like mail.yourcompany.com", "err");
      t.disabled = true; t.innerHTML = '<span class="spinner"></span> Adding';
      try { dom = await api("POST", "/domains", { name, region: root.querySelector("input[name=dregion]")?.value || regions[0].id }); toast("Domain added. Now add the DNS records"); draw(); }
      catch (err) { errToast(err); t.disabled = false; t.innerHTML = `${icon("plus", 13)} Add domain`; }
    }
    if (t.dataset.checknow !== undefined) verifyNow();
    if (t.dataset.copyrecs !== undefined) copyText((dom.records || []).filter((r) => r.group !== "receiving").map((r) => `${r.type}\t${r.name}.${dom.name}\t${r.priority ? r.priority + " " : ""}${r.value}`).join("\n"), "Records copied");
    if (t.dataset.ai !== undefined) {
      const real = snipFor(key || "<DELIVRIE_API_KEY>")[lang][0];
      const prompt = `Send an email with the Delivrie REST API (${API_BASE}). Authenticate with the header "Authorization: Bearer <DELIVRIE_API_KEY>" and keep the key in an environment variable, never in client-side code. Example (${lang}):\n\n${key ? real.replaceAll(key, "<DELIVRIE_API_KEY>") : real}\n\nDocs: ${location.origin}/docs`;
      const mcp = JSON.stringify({ mcpServers: { delivrie: { type: "http", url: `${API_BASE}/mcp`, headers: { Authorization: "Bearer <DELIVRIE_API_KEY>" } } } }, null, 2);
      const mark = () => { if (t.closest('[data-step="4"]')) { agentDone = true; try { localStorage.setItem(`dlv_onb_agent_${tid}`, "1"); } catch {} } };
      menu(t, [
        { label: "Copy prompt", icon: "copy", onClick: () => { mark(); copyText(prompt, "Prompt copied"); } },
        { label: "Copy MCP config", icon: "terminal", onClick: () => { mark(); copyText(mcp, "MCP config copied"); } },
        { sep: true },
        { label: "Open in Claude", icon: "external", onClick: () => { mark(); copyText(prompt, "Prompt copied"); window.open(`https://claude.ai/new?q=${encodeURIComponent(prompt)}`, "_blank"); } },
        { label: "Open in ChatGPT", icon: "external", onClick: () => { mark(); copyText(prompt, "Prompt copied"); window.open(`https://chatgpt.com/?q=${encodeURIComponent(prompt)}`, "_blank"); } },
        { label: "Open in Cursor", icon: "external", onClick: () => { mark(); copyText(prompt, "Prompt copied. Paste it into Cursor's chat"); } },
      ], { align: "right" });
    }
    if (t.dataset.send !== undefined) {
      t.disabled = true; t.innerHTML = '<span class="spinner"></span> Sending';
      const t0 = performance.now();
      try {
        const res = await fetch(`${API_BASE}/emails`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ from, to, subject, html: "<p>It works!</p>" }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.message);
        sent = true; result = { id: j.id, ms: Math.round(performance.now() - t0) }; open = firstOpen();
        toast("Email delivered", "ok"); draw();
      } catch (err) { errToast(err); t.disabled = false; t.innerHTML = `${icon("send", 13)} Send test email`; }
    }
  });
  draw();
}
