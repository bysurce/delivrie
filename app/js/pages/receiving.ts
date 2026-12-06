// Receiving (Figma 12.1 set up receiving, 12.2 received email + forward).
import { attAttr } from "../lib/attachments.js";
import { sb, state, api, must } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, toast, errToast, modal, formModal, confirmModal, codeBlock, copyText, initials, badge, on, selectHtml, bindSelects } from "../lib/ui.js";

const host = (d) => d.receiving_subdomain ? `${d.receiving_subdomain}.${d.name}` : d.name;

// ---------------------------------------------------------------- empty state on Emails → Receiving
export function receivingIntro() {
  return `<div class="card recv-hero"><div class="rh-ico">${icon("inbox", 18)}</div><div class="grow"><h3>Receive emails on your domain</h3>
      <p class="muted">Point an MX record at Delivrie and every email sent to that address is parsed, stored, and delivered to your webhook as <span class="mono">email.received</span>. Use it for support inboxes, reply handling and agents.</p>
      <div class="row-flex" style="gap:8px;margin-top:12px"><button class="btn btn-primary btn-sm" data-recv-setup>Set up receiving</button><a class="btn btn-secondary btn-sm" href="/docs/domains">${icon("book", 12)} Read the guide</a></div></div></div>
    <div class="recv-steps">${[["globe", "Add an MX record", "Use a subdomain like in.yourdomain.com so your existing mail keeps working."], ["webhook", "Get email.received", "Parsed headers, text, HTML and attachment names in one payload."], ["reply", "Reply in threads", "Answer from the Inbox with correct Message-ID threading."]].map(([i, t, d]) => `<div class="card"><span class="rs-ico">${icon(i, 14)}</span><b>${t}</b><span class="muted">${d}</span></div>`).join("")}</div>`;
}

// ---------------------------------------------------------------- set up receiving modal
export async function setupModal(ctx) {
  const doms = must(await sb.from("domains").select("id,name,status,receiving_enabled,receiving_subdomain").eq("team_id", state.team.id).order("created_at"));
  if (!doms.length) {
    toast("Add a domain first, then set up receiving on it.", "info");
    return ctx.navigate("/domains/new");
  }
  let pick = doms.find((d) => d.status === "verified") || doms[0];
  let mode = "all";
  return modal({ title: "Set up receiving", body: `<p class="desc" style="margin-top:-4px">Choose where inbound mail should arrive. We recommend a subdomain so mail to your root domain is unaffected.</p>
      <div class="field"><label>Domain</label>${selectHtml("dom", doms.map((d) => ({ value: d.id, label: d.name + (d.status === "verified" ? "" : ` · ${d.status.replace("_", " ")}`) })), pick.id)}</div>
      <div class="field"><label for="rsub">Receiving subdomain</label><input class="input" id="rsub" data-sub value="in.${esc(pick.name)}"><div class="hint" data-sub-hint></div></div>
      <div class="picks"><label class="pick on"><input type="radio" name="rmode" value="all" checked><span class="radio"></span><span class="grow"><b>Accept all addresses</b><span class="dim" data-all-hint></span></span></label>
      <label class="pick"><input type="radio" name="rmode" value="specific"><span class="radio"></span><span class="grow"><b>Only specific addresses</b><span class="dim">Drop mail to addresses you haven’t listed</span></span></label></div>
      <div class="field" data-addrs hidden style="margin-top:10px"><label for="raddr">Addresses</label><textarea class="textarea" id="raddr" rows="2" placeholder="support, orders, billing"></textarea><div class="hint">Comma-separated. A name like support becomes support@<span data-hostname></span>.</div></div>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-go>Continue</button>`,
    onMount(m, close) {
      const sub = m.querySelector("[data-sub]");
      const hostname = () => { const v = sub.value.trim().toLowerCase(); return v.endsWith(pick.name) ? v : v ? `${v}.${pick.name}` : pick.name; };
      const hint = () => { const h = hostname(); m.querySelector("[data-sub-hint]").textContent = `Anything@${h} will be accepted`; m.querySelector("[data-all-hint]").textContent = `support@, orders@, anything@${h}`; m.querySelector("[data-hostname]").textContent = h; };
      hint();
      sub.addEventListener("input", hint);
      bindSelects(m, (name, v) => { if (name === "dom") { pick = doms.find((d) => d.id === v); sub.value = `in.${pick.name}`; hint(); } });
      on(m, "change", "input[name=rmode]", (_e, i) => { mode = i.value; m.querySelectorAll(".pick").forEach((p) => p.classList.toggle("on", p.querySelector("input").checked)); m.querySelector("[data-addrs]").hidden = mode !== "specific"; });
      m.querySelector("[data-go]").onclick = async (ev) => {
        const btn = ev.currentTarget, h = hostname();
        const subdomain = h === pick.name ? "" : h.slice(0, -(pick.name.length + 1));
        const addrs = m.querySelector("#raddr").value.trim();
        if (mode === "specific" && !addrs) return toast("List at least one address, or accept all addresses", "err");
        btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
        try {
          await api("PATCH", `/domains/${pick.id}`, { receiving_subdomain: subdomain, receiving_mode: mode, ...(mode === "specific" ? { receiving_addresses: addrs } : {}), ...(pick.receiving_enabled ? {} : { receiving_enabled: true }) });
          close(); ctx.navigate(`/domains/${pick.id}/receiving`);
        } catch (e) { errToast(e); btn.disabled = false; btn.textContent = "Continue"; }
      };
    } });
}

// ---------------------------------------------------------------- /domains/:id/receiving (MX record + webhook)
export async function setup(ctx) {
  let d;
  try { d = await api("GET", `/domains/${ctx.params.id}?include=mail_provider`); } catch (e) { toast(e.message, "err"); return ctx.navigate("/domains", { replace: true }); }
  ctx.crumb("globe", "Receiving", [d.name, `/domains/${d.id}`]);
  const root = ctx.root;
  const draw = async () => {
    const hooks = must(await sb.from("webhooks").select("id,endpoint,events,status").eq("team_id", state.team.id));
    const listening = hooks.filter((h) => h.status === "enabled" && (h.events || []).some((x) => x === "email.received" || x === "*"));
    const recs = (d.records || []).filter((r) => r.group === "receiving");
    const mx = recs.find((r) => r.type === "MX");
    const ok = mx?.status === "verified";
    const h = host(d);
    const mp = d.mail_provider, mpName = mp?.name || "your current mail provider";
    const fwd = d.receiving_forward_to || [];
    let boxes = [];
    try { boxes = ((await api("GET", "/inboxes")).data || []).filter((i) => i.domain_id === d.id); } catch {}
    const st = (s) => s === "verified" ? badge("Verified", "green") : s === "optional" ? badge("Optional", "gray") : s === "failed" ? badge("Failed", "red") : badge("Pending", "yellow");
    root.innerHTML = `<div class="page wide">
      <div class="page-head"><div><h1>${ok ? `${esc(h)} is receiving email` : "Add this MX record"}</h1><p class="muted" style="margin:4px 0 0">${ok ? `Every email sent to ${d.receiving_mode === "specific" ? "the addresses below" : `anything@${esc(h)}`} arrives in Emails → Receiving and the Inbox.` : `Add it at your DNS provider for ${esc(h)}. Verification usually takes a few minutes.`}</p></div>
        <div class="actions">${ok ? `<a class="btn btn-secondary btn-sm" href="/emails?tab=receiving">${icon("mail", 13)} View received</a>` : ""}<button class="btn ${ok ? "btn-secondary" : "btn-primary"} btn-sm" data-verify>${ok ? "Check again" : "Verify record"}</button></div></div>
      ${!d.receiving_enabled ? `<div class="banner warn">${icon("alert", 14)} Receiving is turned off for ${esc(d.name)}. <button class="btn btn-secondary btn-sm" data-enable>Turn on</button></div>` : ""}
      <div class="table-wrap"><table class="t"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th>Priority</th><th>TTL</th><th>Status</th></tr></thead><tbody>${recs.map((r) => `<tr><td class="mono">${esc(r.type)}</td><td><button class="mono copyable" data-copy="${esc(r.name)}">${esc(r.name)} ${icon("copy", 11, "dim")}</button></td><td><button class="mono copyable" data-copy="${esc(r.value)}">${esc(r.value)} ${icon("copy", 11, "dim")}</button></td><td class="muted">${r.priority ?? "—"}</td><td class="muted">${esc(r.ttl)}</td><td>${st(r.status)}</td></tr>`).join("")}</tbody></table></div>
      ${moveBox(d, mp, mpName, h, ok) || (d.receiving_subdomain ? `<div class="banner" style="margin-top:14px">${icon("info", 14)}<span>Your root domain ${esc(d.name)} keeps its existing MX records${mp ? `, so your ${esc(mpName)} mailboxes keep working` : ""}. Only ${esc(h)} is routed to Delivrie.${mp ? ` To get mail for your existing addresses here too, <a href="/docs/receiving#2-forward-from-your-current-provider" target="_blank">forward a copy from ${esc(mpName)}</a>.` : ""}</span></div>`
        : mp && !ok ? `<div class="banner warn recv-clash" style="margin-top:14px">${icon("alert", 14)}<div class="grow"><b>${esc(d.name)} already gets its mail through ${esc(mpName)}</b> (<span class="mono">${esc(mp.servers.join(", "))}</span>). Don’t add this record there: it would stop ${esc(mpName)} receiving, and Delivrie would only get mail after replacing it. Receive on a subdomain instead, like <span class="mono">in.${esc(d.name)}</span>. ${esc(mpName)} keeps working, and addresses like support@in.${esc(d.name)} come to Delivrie. To get mail for your existing addresses here too, <a href="/docs/receiving#2-forward-from-your-current-provider" target="_blank">forward a copy from ${esc(mpName)}</a>.</div><div class="row-flex" style="gap:8px;flex:none"><button class="btn btn-primary btn-sm" data-use-sub>Use in.${esc(d.name)}</button><button class="btn btn-ghost btn-sm" data-move-start>Move all mail here</button></div></div>`
        : ok ? `<div class="banner ok" style="margin-top:14px">${icon("check-circle", 14)}<span>All mail for ${esc(d.name)} comes to Delivrie.</span></div>` : `<div class="banner warn" style="margin-top:14px">${icon("alert", 14)}<span>This MX record is on ${esc(d.name)} itself, so it replaces any mail provider there. Use a subdomain if the domain already receives mail.</span></div>`)}
      <div class="grid2" style="margin-top:22px">
        <div><h3 class="section-title">Addresses</h3><div class="card card-pad">${d.receiving_mode === "specific" ? `<div class="chip-row">${(d.receiving_addresses || []).map((a) => `<span class="pill mono">${esc(a)}</span>`).join("")}</div><p class="hint" style="margin:10px 0 0">Mail to any other address at ${esc(h)} is dropped.</p>` : `<div class="row-flex">${icon("check-circle", 14)}<span>Accepting every address at <span class="mono">${esc(h)}</span></span></div>`}
          <button class="btn btn-ghost btn-sm" data-change style="margin-top:10px">Change</button></div></div>
        <div><h3 class="section-title">Webhook</h3>${listening.length ? listening.map((w) => `<div class="card pm-row"><span class="dim">${icon("webhook", 14)}</span><span class="mono grow ellipsis">${esc(w.endpoint)}</span><span class="badge yellow">email.received</span><a class="btn btn-secondary btn-sm" href="/webhooks/${w.id}">Change</a></div>`).join("") : `<div class="card card-pad"><p class="muted" style="margin:0 0 10px">No webhook is listening for <span class="mono">email.received</span> yet. Received mail still shows in Emails and the Inbox.</p><a class="btn btn-secondary btn-sm" href="/webhooks?new=1&event=email.received">${icon("plus", 12)} Add webhook</a></div>`}</div>
      </div>
      ${inboxesSection(d, boxes)}
      <h3 class="section-title" style="margin-top:22px">Forward a copy</h3>
      <div class="card card-pad">${fwd.length ? `<div class="row-flex" style="gap:8px;flex-wrap:wrap">${icon("arrow-right", 14)}<span>Every email received at <span class="mono">${esc(h)}</span> is also sent to</span><span class="chip-row">${fwd.map((a) => `<span class="pill mono">${esc(a)}</span>`).join("")}</span></div>${d.status !== "verified" ? `<p class="hint" style="margin:10px 0 0;color:var(--orange)">Forwarding starts once ${esc(d.name)} is verified for sending.</p>` : `<p class="hint" style="margin:10px 0 0">Copies come from the address that received the email. Replying from your mail app goes to the original sender.</p>`}` : `<p class="muted" style="margin:0">Read received mail in Gmail, Outlook or any other inbox: Delivrie sends a copy of each email on to the addresses you choose.</p>`}
        <button class="btn ${fwd.length ? "btn-ghost" : "btn-secondary"} btn-sm" data-fwd style="margin-top:10px">${fwd.length ? "Change" : "Set up forwarding"}</button></div>
      </div>`;
  };
  await draw();
  on(root, "click", "[data-copy]", (_e, b) => copyText(b.dataset.copy, "Copied"));
  on(root, "click", "[data-verify]", async (_e, b) => {
    b.disabled = true; b.innerHTML = `<span class="spinner"></span> Checking`;
    try {
      d = { ...(await api("POST", `/domains/${d.id}/verify`)), mail_provider: d.mail_provider };
      const mx = (d.records || []).find((r) => r.group === "receiving" && r.type === "MX");
      toast(mx?.status === "verified" ? `${host(d)} is receiving email` : "We can't see the MX record yet. DNS can take a few minutes.", mx?.status === "verified" ? "ok" : "info");
      await draw();
    } catch (e) { errToast(e); b.disabled = false; b.textContent = "Verify record"; }
  });
  on(root, "click", "[data-move-start]", async (_e, b) => {
    const mp = d.mail_provider, prov = mp?.name || "your current provider";
    if (!(await confirmModal({ title: `Move all mail for ${esc(d.name)} to Delivrie?`, desc: `Mail to every address @${esc(d.name)} will come to Delivrie, and <b>${esc(prov)} stops receiving it</b> once you change your DNS. Messages already in ${esc(prov)} stay there.<br><br>Next you’ll delete ${esc(prov)}’s MX records${mp?.servers?.length ? ` (<span class="mono">${mp.servers.map(esc).join(", ")}</span>)` : ""} and add Delivrie’s. Nothing changes until you do, and you can go back.`, confirm: "Move all mail", danger: false }))) return;
    b.disabled = true;
    try { d = { ...(await api("POST", `/domains/${d.id}/receiving/move`, { action: "start" })), mail_provider: mp }; toast("Now change your DNS: the steps are below", "ok"); await draw(); }
    catch (e) { errToast(e); b.disabled = false; }
  });
  on(root, "click", "[data-move-check]", async (_e, b) => {
    b.disabled = true; b.innerHTML = `<span class="spinner"></span> Checking`;
    try { const mp = d.mail_provider; d = { ...(await api("POST", `/domains/${d.id}/receiving/move`, { action: "check" })), mail_provider: mp }; const st = d.receiving_move?.status; toast(st === "done" ? `All mail for ${d.name} now comes to Delivrie` : st === "mixed" ? "Delivrie’s record is in. Delete the old provider’s records to finish." : "No change in DNS yet. It can take a few minutes after you save.", st === "done" ? "ok" : "info"); await draw(); }
    catch (e) { errToast(e); b.disabled = false; }
  });
  on(root, "click", "[data-move-cancel]", async () => {
    const prov = d.receiving_move?.provider || "your previous provider";
    if (!(await confirmModal({ title: `Go back to ${esc(prov)}?`, desc: `Delivrie goes back to receiving on in.${esc(d.name)}, and ${esc(prov)} handles ${esc(d.name)} again once you restore its MX records.`, confirm: "Go back", danger: false }))) return;
    try {
      const mp = d.mail_provider; const r = await api("POST", `/domains/${d.id}/receiving/move`, { action: "cancel" }); d = { ...r, mail_provider: mp }; await draw();
      if ((r.restore || []).length) modal({ title: `Restore ${esc(prov)}’s records`, body: `<p class="desc">Add these MX records back at your DNS provider for <b>${esc(d.name)}</b> (copy the priorities from ${esc(prov)}’s setup guide), and delete Delivrie’s MX record on <span class="mono">@</span>. Then add Delivrie’s record on <span class="mono">in</span> shown on this page.</p><ul class="mono" style="margin:10px 0 0;padding-left:18px">${r.restore.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, foot: `<button class="btn btn-primary" data-cancel>Done</button>` });
      else toast("Receiving is back on in." + d.name);
    } catch (e) { errToast(e); }
  });
  on(root, "click", "[data-use-sub]", async (_e, b) => {
    b.disabled = true; b.innerHTML = `<span class="spinner"></span>`;
    try { const mp = d.mail_provider; d = { ...(await api("PATCH", `/domains/${d.id}`, { receiving_subdomain: "in" })), mail_provider: mp }; toast(`Mail for in.${d.name} now comes to Delivrie. Add the MX record below.`, "ok"); await draw(); }
    catch (e) { errToast(e); b.disabled = false; b.textContent = `Use in.${d.name}`; }
  });
    on(root, "click", "[data-enable]", async () => { try { d = await api("PATCH", `/domains/${d.id}`, { receiving_enabled: true }); await draw(); } catch (e) { errToast(e); } });
  on(root, "click", "[data-change]", () => setupModal(ctx));
  on(root, "click", "[data-new-inbox]", () => newInboxModal(d, draw));
  on(root, "click", "[data-fwd]", () => forwardingModal(d, async (next) => { d = next; await draw(); }));
}

// ---------------------------------------------------------------- this domain's inboxes
// Every inbox on the domain, with its open conversations and agent, and a button to add one here.
function inboxesSection(d, boxes) {
  const h = host(d), admin = state.role === "admin";
  const row = (i) => `<div class="card pm-row"><span class="dim">${icon("inbox", 14)}</span><span class="grow" style="min-width:0"><span style="font-weight:500">${esc(i.name)}</span> <span class="mono dim ellipsis">${esc(i.address)}</span></span>
    ${i.counts?.needs_reply ? badge(`${i.counts.needs_reply.toLocaleString("en-US")} need a reply`, "yellow") : i.counts?.open ? badge(`${i.counts.open.toLocaleString("en-US")} open`, "gray") : ""}
    ${i.agent?.enabled ? badge("Agent on", "green") : ""}
    <a class="btn btn-ghost btn-sm" href="/inbox?inbox_settings=${esc(i.id)}">Settings</a><a class="btn btn-secondary btn-sm" href="/inbox?inbox=${esc(i.id)}">Open</a></div>`;
  const add = admin && d.receiving_enabled ? `<button class="btn btn-secondary btn-sm" data-new-inbox>${icon("plus", 12)} New inbox</button>` : "";
  const other = d.receiving_mode === "specific" ? "" : ` Mail to any other address at <span class="mono">${esc(h)}</span> lands in the Inbox under Other mail.`;
  return `<div class="row-flex" style="margin-top:22px;margin-bottom:10px"><h3 class="section-title grow" style="margin:0">Inboxes</h3>${boxes.length ? add : ""}</div>
    ${boxes.length ? boxes.map(row).join("") + `<p class="hint" style="margin:8px 0 0">${boxes.length.toLocaleString("en-US")} ${boxes.length === 1 ? "inbox" : "inboxes"} on ${esc(h)}.${other}</p>`
      : `<div class="card card-pad"><p class="muted" style="margin:0 0 10px">No inboxes on <span class="mono">${esc(h)}</span> yet. An inbox gives one address, like <span class="mono">support@${esc(h)}</span>, its own conversations and its own agent.${other}</p>${add || (admin ? `<p class="hint" style="margin:0">Turn on receiving to add an inbox.</p>` : `<p class="hint" style="margin:0">Only team admins can add inboxes.</p>`)}</div>`}`;
}

function newInboxModal(d, done) {
  const h = host(d);
  return formModal({ title: "New inbox", desc: `An address on <span class="mono">${esc(h)}</span>. Mail to it lands in its own inbox, and it can have its own agent.${d.receiving_mode === "specific" ? " It's added to this domain's allowed addresses." : ""}`,
    fields: [{ name: "local", label: "Address", placeholder: "support", mono: true, hint: `The part before @${esc(h)}` }, { name: "name", label: "Name", placeholder: "Support", optional: true }],
    submit: "Create inbox", validate: (v) => /^[a-z0-9._%+-]+$/i.test((v.local || "").trim().replace(/@.*$/, "")),
    async onSubmit(v) {
      const local = v.local.trim().replace(/@.*$/, "");
      const i = await api("POST", "/inboxes", { address: `${local}@${h}`.toLowerCase(), name: v.name || undefined });
      toast(`Inbox ${i.name} created`);
      await done();
    } });
}

// Automatic forwarding: a copy of everything the domain receives goes to up to 5 other inboxes.
function forwardingModal(d, done) {
  const cur = d.receiving_forward_to || [];
  return modal({ title: "Forward received email", body: `<p class="desc" style="margin-top:-4px">Send a copy of every email received at <span class="mono">${esc(host(d))}</span> to another inbox, like your Gmail. The email also stays in Delivrie.</p>
      <div class="field"><label for="fwdto">Forward to</label><textarea class="textarea" id="fwdto" rows="2" placeholder="you@gmail.com, team@yourcompany.com">${esc(cur.join(", "))}</textarea><div class="hint">Up to 5 addresses, separated by commas. Leave empty to turn forwarding off.</div></div>
      <p class="hint" style="margin:0">Each forward counts as one sent email. Messages flagged as spam aren't forwarded.</p>`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-go>Save</button>`,
    onMount(m, close) {
      m.querySelector("#fwdto").focus();
      m.querySelector("[data-go]").onclick = async (ev) => {
        const btn = ev.currentTarget;
        const list = [...new Set(m.querySelector("#fwdto").value.split(/[\s,;]+/).map((a) => a.trim().toLowerCase()).filter(Boolean))];
        if (list.length > 5) return toast("You can forward to at most 5 addresses", "err");
        btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
        try {
          const next = await api("PATCH", `/domains/${d.id}`, { receiving_forward_to: list });
          close(); toast(list.length ? `Forwarding to ${list.join(", ")}` : "Forwarding turned off"); await done(next);
        } catch (e) { errToast(e); btn.disabled = false; btn.textContent = "Save"; }
      };
    } });
}

// ---------------------------------------------------------------- received email detail (Figma 12.2)
const verdict = (v) => !v ? `<span class="dim">—</span>` : /pass/i.test(v) ? badge("Pass", "green") : /fail/i.test(v) ? badge("Fail", "red") : badge(v.charAt(0) + v.slice(1).toLowerCase(), "gray");

export async function received(ctx, e, events) {
  const root = ctx.root;
  const rec = (events || []).find((x) => x.type === "received")?.data || {};
  const name = (e.from || "").replace(/<.*>/, "").replace(/"/g, "").trim() || e.from;
  ctx.crumb("mail", e.subject || "(no subject)", ["Receiving", "/emails?tab=receiving"]);
  const { data: hook } = await sb.from("webhook_deliveries").select("status_code,delivered,attempts,created_at,updated_at,payload").eq("team_id", state.team.id).eq("event_type", "email.received").eq("payload->data->>email_id", e.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const payload = hook?.payload?.data ? hook.payload : { type: "email.received", created_at: e.created_at, data: { email_id: e.id, from: e.from, to: e.to, subject: e.subject, message_id: e.headers?.["message-id"] || null, attachments: (e.attachments || []).map((a) => ({ filename: a.filename, content_type: a.content_type, size: a.size })) } };
  const fw = (events || []).find((x) => x.type === "forwarded"), fwSkip = (events || []).find((x) => x.type === "forward_skipped");
  const SKIP = { flagged_as_spam: "it was flagged as spam", already_forwarded: "it was already a forwarded email", duplicate_message: "the same message had already arrived and been forwarded", domain_cannot_send: "the domain isn't verified for sending", sending_limit_reached: "your plan's sending limit was reached", could_not_queue: "of an error on our side" };
  const fwLine = fw ? `<div class="banner" style="margin-bottom:14px">${icon("arrow-right", 14)} Forwarded automatically to ${esc((fw.data?.to || []).join(", "))}.${fw.data?.email_id ? ` <a href="/emails/${esc(fw.data.email_id)}">View the forward</a>` : ""}</div>` : fwSkip ? `<div class="banner warn" style="margin-bottom:14px">${icon("alert", 14)} Not forwarded because ${SKIP[fwSkip.data?.reason] || "forwarding wasn't possible"}.</div>` : "";
  const spam = rec.spam ? (/pass/i.test(rec.spam) ? "Clean" : /fail/i.test(rec.spam) ? "Flagged as spam" : rec.spam) : null;
  let tab = "preview";
  root.innerHTML = `<div class="page wide recv">
    <div class="page-head" style="align-items:flex-start"><span class="avatar sm yellow" style="margin-top:4px">${esc(initials(name))}</span><div style="min-width:0"><h1 class="ellipsis">${esc(e.subject || "(no subject)")}</h1><p class="dim" style="margin:3px 0 0;font-size:calc(12.5px + var(--fs-up, 0px))">${esc(e.from)} → ${esc((e.to || []).join(", "))} · ${fmtDateTime(e.sent_at || e.created_at)}</p></div>
      <div class="actions"><button class="btn btn-secondary btn-sm" data-forward>${icon("arrow-right", 13)} Forward</button>${e.thread_id ? `<a class="btn btn-secondary btn-sm" href="/inbox/${e.thread_id}">${icon("inbox", 13)} Open in Inbox</a><a class="btn btn-primary btn-sm" href="/inbox/${e.thread_id}?reply=1">${icon("reply", 13)} Reply</a>` : ""}</div></div>
    ${fwLine}<div class="recv-facts"><div><span class="k">Spam check</span><b>${spam ? esc(spam) : "—"}</b></div><div><span class="k">SPF</span>${verdict(rec.spf)}</div><div><span class="k">DKIM</span>${verdict(rec.dkim)}</div><div><span class="k">Message-ID</span><b class="mono ellipsis" title="${esc(e.headers?.["message-id"] || "")}">${esc(e.headers?.["message-id"] || "—")}</b></div></div>
    <div class="recv-grid"><div style="min-width:0">
      <div class="ul-tabs" style="margin-bottom:12px">${[["preview", "Preview"], ["text", "Plain text"], ["headers", "Headers"], ["raw", "Raw"]].map(([k, l]) => `<button class="ul-tab" data-v="${k}">${l}</button>`).join("")}</div>
      <div data-vb></div>
      <h3 class="section-title">Attachments · ${(e.attachments || []).length}</h3>
      ${(e.attachments || []).length ? `<div class="recv-atts">${e.attachments.map((a, i) => `<div class="card att" ${attAttr(e.id, a, i, true)}>${icon("paperclip", 14)}<span class="grow"><b class="ellipsis">${esc(a.filename)}</b><span class="dim">${a.size ? (a.size > 1048576 ? (a.size / 1048576).toFixed(1) + " MB" : Math.ceil(a.size / 1024) + " KB") : ""} · ${esc(a.content_type || "")}</span></span></div>`).join("")}</div><p class="hint">Click a file to download it. Files are kept for 30 days.</p>` : `<p class="dim">No attachments.</p>`}
    </div>
    <div style="min-width:0"><h3 class="section-title" style="margin-top:0">Webhook payload</h3>
      <div class="card hook-card"><div class="row-flex hc-head"><span class="dim">${hook ? `${hook.status_code ? hook.status_code + (hook.delivered ? " OK" : "") : "No response"} · ${hook.delivered ? "delivered" : `failed after ${hook.attempts} attempt${hook.attempts === 1 ? "" : "s"}`} ${ago(hook.updated_at || hook.created_at)}` : "No webhook listening for email.received"}</span><span class="grow"></span><button class="ibtn" data-copy-payload title="Copy">${icon("copy", 13)}</button></div>
        ${codeBlock(JSON.stringify(payload, null, 2), { lang: "json", lines: false, copy: false })}</div>
      ${hook ? "" : `<a class="btn btn-secondary btn-sm" style="margin-top:10px" href="/webhooks?new=1&event=email.received">${icon("plus", 12)} Add webhook</a>`}
    </div></div></div>`;
  const vb = root.querySelector("[data-vb]");
  const raw = () => [...Object.entries(e.headers || {}).map(([k, v]) => `${k}: ${v}`), "", e.text || e.html || ""].join("\n");
  const draw = () => {
    root.querySelectorAll("[data-v]").forEach((b) => b.classList.toggle("on", b.dataset.v === tab));
    if (tab === "preview") {
      vb.innerHTML = `<div class="recv-preview"><iframe sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe></div>`;
      const fr = vb.querySelector("iframe");
      fr.srcdoc = e.html || `<pre style="font:14px/1.6 -apple-system,sans-serif;white-space:pre-wrap;padding:18px;margin:0;color:#211f20">${esc(e.text || "(no content)")}</pre>`;
      fr.onload = () => { try { fr.style.height = Math.min(1400, Math.max(160, fr.contentDocument.documentElement.scrollHeight + 4)) + "px"; } catch {} };
    } else if (tab === "text") vb.innerHTML = codeBlock(e.text || "(no plain-text part)", { lang: "text", lines: false });
    else if (tab === "headers") vb.innerHTML = codeBlock(Object.entries(e.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n") || "(none)", { lang: "text", lines: false });
    else vb.innerHTML = `<p class="hint" style="margin:0 0 8px">Rebuilt from the parsed message. Delivrie doesn’t keep the original bytes.</p>${codeBlock(raw(), { lang: "text", lines: false, max: 520 })}`;
  };
  draw();
  on(root, "click", "[data-v]", (_e, b) => { tab = b.dataset.v; draw(); });
  on(root, "click", "[data-copy-payload]", () => copyText(JSON.stringify(payload, null, 2), "Payload copied"));
  on(root, "click", "[data-forward]", () => forwardModal(e));
}

async function forwardModal(e) {
  const doms = must(await sb.from("domains").select("name").eq("team_id", state.team.id).eq("status", "verified"));
  const to0 = (e.to || [])[0] || "";
  const toDomain = to0.replace(/.*@/, "").replace(/>.*/, "");
  const own = doms.find((d) => toDomain === d.name || toDomain.endsWith("." + d.name));
  const fromDefault = own ? `${state.team.name} <${to0.replace(/.*</, "").replace(/>.*/, "")}>` : doms[0] ? `${state.team.name} <hello@${doms[0].name}>` : "";
  return modal({ title: "Forward email", body: `<div class="field"><label for="fwto">To</label><input class="input" id="fwto" placeholder="ops@yourcompany.com"></div>
      <div class="field"><label for="fwfrom">From</label><input class="input" id="fwfrom" value="${esc(fromDefault)}" placeholder="Support <support@yourdomain.com>">${doms.length ? "" : `<div class="hint">Verify a sending domain first.</div>`}</div>
      <div class="field"><label for="fwnote">Note <span class="dim">Optional</span></label><textarea class="textarea" id="fwnote" rows="3" placeholder="Can someone check this?"></textarea></div>
      ${(e.attachments || []).length ? `<p class="hint">${icon("paperclip", 12)} ${esc(e.attachments.map((a) => a.filename).join(", "))} will be attached when Delivrie still has the files (they’re kept for 30 days).</p>` : ""}`,
    foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-go>Forward</button>`,
    onMount(m, close) {
      m.querySelector("#fwto").focus();
      m.querySelector("[data-go]").onclick = async (ev) => {
        const btn = ev.currentTarget;
        const to = m.querySelector("#fwto").value.split(/[\s,;]+/).filter(Boolean);
        if (!to.length) return toast("Add who to forward it to", "err");
        btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
        try {
          await api("POST", `/emails/${e.id}/forward`, { to, from: m.querySelector("#fwfrom").value.trim(), note: m.querySelector("#fwnote").value });
          close(); toast(`Forwarded to ${to.join(", ")}`);
        } catch (err) { errToast(err); btn.disabled = false; btn.textContent = "Forward"; }
      };
    } });
}


// ---------------------------------------------------------------- moving all mail to Delivrie (see move.ts)
const mvStep = (done, title, body) => `<li class="mv-step${done ? " ok" : ""}"><span class="mv-dot">${done ? icon("check", 12) : ""}</span><div><b>${title}</b>${body ? `<div class="muted">${body}</div>` : ""}</div></li>`;
function moveBox(d, mp, mpName, h, ok) {
  const m = d.receiving_move;
  if (m && m.status === "done") return `<div class="banner ok" style="margin-top:14px">${icon("check-circle", 14)}<span>All mail for <b>${esc(d.name)}</b> comes to Delivrie${m.provider ? `, moved from ${esc(m.provider)}` : ""}${m.done_at ? ` ${esc(ago(m.done_at))}` : ""}.</span><button class="btn btn-ghost btn-sm" data-move-cancel>Go back to ${esc(m.provider || "previous provider")}</button></div>`;
  if (m) {
    const prov = m.provider || "your previous provider";
    const left = m.current_servers ?? m.servers ?? [];
    const st = { waiting: `Waiting for your DNS change. ${esc(prov)} still receives all mail for ${esc(d.name)}.`, mixed: `Delivrie’s record is in, but ${esc(prov)}’s records are still there, so some mail still goes to ${esc(prov)}.`, stalled: `Nothing has changed in two days: ${esc(d.name)} still points only at ${esc(prov)}.` }[m.status] || "";
    return `<div class="card card-pad mv-box" style="margin-top:14px"><div class="row-flex" style="justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h3 style="margin:0">Moving all mail to Delivrie</h3><p class="muted" style="margin:4px 0 0">${st} We check every few minutes and email your admins when it’s done.</p></div><div class="row-flex" style="gap:8px"><button class="btn btn-secondary btn-sm" data-move-check>${icon("refresh", 13)} Check now</button><button class="btn btn-ghost btn-sm" data-move-cancel>Go back to ${esc(prov)}</button></div></div>
      <ol class="mv-steps">
        ${mvStep(!left.length, `Delete ${esc(prov)}’s MX records`, left.length ? `Still in DNS: <span class="mono">${left.map(esc).join(", ")}</span>. Delete them at your DNS provider.` : "Gone.")}
        ${mvStep(ok || m.status === "mixed", "Add Delivrie’s MX record", ok || m.status === "mixed" ? "Found." : "The record in the table above: name <span class=\"mono\">@</span>, priority 10.")}
        ${mvStep(false, `Mail to every address @${esc(d.name)} arrives here`, `Create inboxes for the addresses you use, or read everything in the Inbox under Other mail.`)}
      </ol></div>`;
  }
  // Another provider handles the domain: keep it (receive on in.<domain>), or move everything here.
  if (mp && d.receiving_subdomain && !ok) return `<div class="card card-pad mv-choice" style="margin-top:14px"><b>${esc(d.name)} gets its mail through ${esc(mpName)}</b>
      <div class="mv-opts"><div class="mv-opt on"><div class="row-flex" style="gap:8px">${icon("check-circle", 14)}<b>Keep ${esc(mpName)}</b><span class="badge gray">Current</span></div><p class="muted">Your ${esc(mpName)} mailboxes keep working. Delivrie receives mail for <span class="mono">${esc(h)}</span>, like support@${esc(h)}. To get mail for your existing addresses here too, <a href="/docs/receiving#2-forward-from-your-current-provider" target="_blank">forward a copy from ${esc(mpName)}</a>.</p></div>
      <div class="mv-opt"><div class="row-flex" style="gap:8px">${icon("inbox", 14)}<b>Move all mail to Delivrie</b></div><p class="muted">Every address @${esc(d.name)} comes to Delivrie instead, and ${esc(mpName)} stops receiving mail. You change the records at your DNS provider; we guide you and tell you when it’s done.</p><button class="btn btn-secondary btn-sm" data-move-start>Move all mail</button></div></div></div>`;
  return "";
}
