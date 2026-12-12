// Admin "God mode" tabs: Abuse rules, Messages to customers, Banners. The account page and View as customer live in
// admin.ts (they reuse its plan and payment dialogs).
import { api } from "../lib/sb.js";
import { esc, num, fmtDate, ago, badge, toast, errToast, on, confirmModal, formModal, emptyState } from "../lib/ui.js";

const KINDS: Record<string, string> = { link_host: "Link host", url: "Short link", sender_domain: "Sending domain", subject: "Subject", phrase: "Phrase", from_name: "Sender name" };
const AUDIENCES = [
  { value: "all", label: "Everyone" }, { value: "paying", label: "Paying workspaces" }, { value: "free", label: "Free workspaces" },
  { value: "plan:basic", label: "Basic plan" }, { value: "plan:starter", label: "Starter plan" }, { value: "plan:pro", label: "Pro plan" }, { value: "plan:scale", label: "Scale plan" },
  { value: "teams", label: "Chosen workspaces" },
];
const audienceOf = (v: string, teams: string) => v.startsWith("plan:") ? { type: "plan", plan: v.slice(5) } : v === "teams" ? { type: "teams", teams: teams.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean) } : { type: v };
const audienceLabel = (a: any) => a?.type === "plan" ? `${a.plan} plan` : a?.type === "teams" ? `${(a.teams || []).length} chosen` : a?.type === "paying" ? "Paying" : a?.type === "free" ? "Free" : "Everyone";
const selectHtml = (name: string, opts: { value: string; label: string }[], value = "") => `<select class="input" name="${name}">${opts.map((o) => `<option value="${esc(o.value)}" ${o.value === value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;

// ---------------------------------------------------------------- Abuse rules
export async function abuseRules(body: HTMLElement) {
  let filter = "all";
  const draw = async () => {
    body.innerHTML = `<div class="card card-pad row-flex"><span class="spinner"></span><span class="muted">Loading…</span></div>`;
    const r = await api("GET", "/admin/abuse-rules");
    const rules = r.data.filter((x) => filter === "all" || (filter === "auto" ? x.source === "auto" : filter === "manual" ? x.source === "manual" : x.kind === filter));
    const tr = r.trends;
    body.innerHTML = `
      <p class="muted" style="margin:0 0 14px;max-width:780px">Known scam patterns. Every banned account teaches these automatically: the sites its links went to, its short links, its sending domains and the subjects of its flagged emails. One match anywhere (an email, a draft, an AI prompt or a new domain) bans the account on the spot.</p>
      <div class="row-flex" style="gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <div class="seg">${[["all", "All"], ["auto", "Learned"], ["manual", "Added by hand"], ...Object.entries(KINDS)].map(([k, l]) => `<button class="${k === filter ? "on" : ""}" data-f="${k}">${esc(l)}</button>`).join("")}</div>
        <span class="grow"></span>
        <button class="btn btn-secondary btn-sm" data-learn>Learn from banned accounts</button>
        <button class="btn btn-primary btn-sm" data-add>Add a pattern</button>
      </div>
      <div class="card" style="margin-bottom:18px">${rules.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Pattern</th><th>Type</th><th>Where from</th><th class="r">Caught</th><th></th></tr></thead><tbody>
        ${rules.map((x) => `<tr style="${x.active ? "" : "opacity:.5"}"><td class="mono" style="font-size:12.5px;word-break:break-all">${esc(x.value)}</td><td>${esc(KINDS[x.kind] || x.kind)}</td><td class="dim" style="font-size:12.5px">${esc(x.note || (x.source === "manual" ? "Added by hand" : "Learned"))} · ${esc(ago(x.created_at))}</td><td class="r">${num(x.hits)}${x.last_hit_at ? `<div class="dim" style="font-size:12px">${esc(ago(x.last_hit_at))}</div>` : ""}</td><td class="r" style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-toggle="${esc(x.id)}" data-on="${x.active ? 1 : 0}">${x.active ? "Turn off" : "Turn on"}</button><button class="btn btn-ghost btn-sm" data-del="${esc(x.id)}">Delete</button></td></tr>`).join("")}
      </tbody></table></div>` : emptyState({ icon: "shield", title: "No patterns yet", desc: "They're learned whenever an account is banned for scams. You can also add one by hand." })}</div>
      <div class="admin-grid">
        <div class="card card-pad"><h3 class="h3">Links used by new accounts (7 days)</h3>
          ${tr.link_hosts.length ? `<div class="table-wrap" style="margin-top:10px"><table class="t"><tbody>${tr.link_hosts.map((h) => `<tr><td class="mono" style="font-size:12.5px">${esc(h.host)}</td><td class="dim" style="font-size:12.5px">${esc(h.teams.join(", "))}</td><td class="r">${num(h.emails)}</td><td class="r"><button class="btn btn-ghost btn-sm" data-ban-host="${esc(h.host)}">Block</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="dim" style="margin-top:10px">No links from accounts under 14 days old.</p>`}
        </div>
        <div class="card card-pad"><h3 class="h3">Accounts stopped (7 days)</h3>
          ${tr.stops.length ? tr.stops.map((x) => `<div style="margin-top:10px"><b style="font-weight:500">${esc(x.team)}</b> <span class="dim" style="font-size:12px">${esc(ago(x.at))}</span><div class="dim" style="font-size:12.5px">${esc(x.reason)}</div></div>`).join("") : `<p class="dim" style="margin-top:10px">Nobody was stopped.</p>`}
          <h3 class="h3" style="margin-top:18px">New sending domains (7 days)</h3>
          <p class="dim" style="margin-top:8px;font-size:13px">${tr.new_domains.length ? tr.new_domains.map(esc).join(", ") : "None"}</p>
        </div>
      </div>`;
  };
  on(body, "click", "[data-f]", (_e, b) => { filter = b.dataset.f; draw().catch(errToast); });
  on(body, "click", "[data-add]", async () => {
    const ok = await formModal({ title: "Add a scam pattern", desc: "Anything matching it bans the account that wrote or sent it.", fields: [
      { name: "kind", label: "Type", type: "select", options: Object.entries(KINDS).map(([value, label]) => ({ value, label })), value: "link_host" },
      { name: "value", label: "Pattern", placeholder: "evil-login.top, tinyurl.com/abc123, or a phrase" },
      { name: "note", label: "Note (optional)", placeholder: "Seen in the Crédit Agricole campaign" },
    ], submit: "Add pattern", validate: (v) => (v.value || "").trim().length >= 3, async onSubmit(v) { await api("POST", "/admin/abuse-rules", v); } });
    if (ok) { toast("Pattern added"); await draw(); }
  });
  on(body, "click", "[data-learn]", async (_e, b) => {
    b.disabled = true; b.innerHTML = `<span class="spinner"></span> Learning…`;
    try { const r = await api("POST", "/admin/abuse-rules/learn"); toast(`${num(r.added)} new pattern${r.added === 1 ? "" : "s"} from ${num(r.teams)} banned account${r.teams === 1 ? "" : "s"}`); } catch (e) { errToast(e); }
    await draw();
  });
  on(body, "click", "[data-ban-host]", async (_e, b) => {
    if (!(await confirmModal({ title: `Block ${b.dataset.banHost}?`, desc: "Any account that links to it from now on is banned on the spot.", confirm: "Block", danger: true }))) return;
    try { await api("POST", "/admin/abuse-rules", { kind: "link_host", value: b.dataset.banHost, note: "Blocked from trends" }); toast("Blocked"); } catch (e) { errToast(e); }
    await draw();
  });
  on(body, "click", "[data-toggle]", async (_e, b) => { try { await api("PATCH", `/admin/abuse-rules/${b.dataset.toggle}`, { active: b.dataset.on !== "1" }); } catch (e) { errToast(e); } await draw(); });
  on(body, "click", "[data-del]", async (_e, b) => {
    if (!(await confirmModal({ title: "Delete this pattern?", desc: "Mail matching it won't be caught by it any more.", confirm: "Delete", danger: true }))) return;
    try { await api("DELETE", `/admin/abuse-rules/${b.dataset.del}`); } catch (e) { errToast(e); }
    await draw();
  });
  await draw();
}

// ---------------------------------------------------------------- Messages to customers
export async function customerMessages(body: HTMLElement) {
  const draw = async () => {
    const r = await api("GET", "/admin/messages");
    body.innerHTML = `
      <div class="card card-pad" style="margin-bottom:18px">
        <h3 class="h3">Message customers</h3>
        <p class="muted" style="margin:6px 0 16px;max-width:720px">Shows as a card in their dashboard until they close it, and/or arrives by email. Goes to every member of the workspaces you choose; banned accounts never get it.</p>
        <form data-msg style="display:grid;gap:12px;max-width:720px">
          <label class="field"><span class="label">Title</span><input class="input" name="title" maxlength="200" placeholder="Scheduled maintenance on Sunday"></label>
          <label class="field"><span class="label">Message</span><textarea class="textarea" name="body" rows="6" placeholder="Write it the way you'd say it to a customer."></textarea></label>
          <div class="row-flex" style="gap:12px;flex-wrap:wrap">
            <label class="field" style="flex:1;min-width:220px"><span class="label">Button link (optional)</span><input class="input" name="link" placeholder="https://delivrie.io/status"></label>
            <label class="field" style="width:200px"><span class="label">Button text</span><input class="input" name="link_text" placeholder="View status"></label>
          </div>
          <div class="row-flex" style="gap:12px;flex-wrap:wrap;align-items:flex-end">
            <label class="field" style="width:240px"><span class="label">Who gets it</span>${selectHtml("audience", AUDIENCES)}</label>
            <label class="row-flex" style="gap:6px"><input type="checkbox" name="inapp" checked> In the dashboard</label>
            <label class="row-flex" style="gap:6px"><input type="checkbox" name="email" checked> By email</label>
          </div>
          <label class="field" data-teams hidden><span class="label">Workspaces (names, ids or a member's email, one per line)</span><textarea class="textarea" name="teams" rows="3"></textarea></label>
          <div class="row-flex" style="gap:10px"><button type="button" class="btn btn-secondary" data-preview>Who will get it?</button><span class="dim" data-count></span><span class="grow"></span><button class="btn btn-primary" type="submit">Send message</button></div>
        </form>
      </div>
      <div class="card"><div class="card-pad"><b>Sent messages</b></div>
        ${r.data.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Message</th><th>To</th><th>Channels</th><th class="r">Read in app</th><th>Sent</th></tr></thead><tbody>${r.data.map((m) => `<tr><td><b style="font-weight:500">${esc(m.title)}</b><div class="dim" style="font-size:12.5px;max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.body)}</div></td><td>${esc(audienceLabel(m.audience))} · ${num(m.recipients)}</td><td>${esc((m.channels || []).map((c) => c === "inapp" ? "Dashboard" : "Email").join(", "))}</td><td class="r">${num(m.read)}</td><td class="dim">${esc(ago(m.created_at))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card-pad dim" style="padding-top:0">Nothing sent yet.</div>`}
      </div>`;
    const f = body.querySelector("[data-msg]") as HTMLFormElement;
    const read = () => { const d = new FormData(f); const channels = [d.get("inapp") ? "inapp" : "", d.get("email") ? "email" : ""].filter(Boolean); return { title: String(d.get("title") || ""), body: String(d.get("body") || ""), link: String(d.get("link") || ""), link_text: String(d.get("link_text") || ""), channels, audience: audienceOf(String(d.get("audience")), String(d.get("teams") || "")) }; };
    f.querySelector("[name=audience]").addEventListener("change", (e) => { (f.querySelector("[data-teams]") as HTMLElement).hidden = (e.target as HTMLSelectElement).value !== "teams"; });
    f.querySelector("[data-preview]").addEventListener("click", async () => {
      try { const p = await api("POST", "/admin/messages", { ...read(), preview: true }); (f.querySelector("[data-count]") as HTMLElement).textContent = `${num(p.recipients)} people${p.sample.length ? `: ${p.sample.join(", ")}${p.recipients > p.sample.length ? "…" : ""}` : ""}`; } catch (e) { errToast(e); }
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = read();
      if (!v.title.trim() || !v.body.trim()) return toast("Add a title and a message", "err");
      let n = 0; try { n = (await api("POST", "/admin/messages", { ...v, preview: true })).recipients; } catch (er) { return errToast(er); }
      if (!(await confirmModal({ title: `Send to ${num(n)} people?`, desc: `“${esc(v.title)}” goes out ${v.channels.map((c) => c === "inapp" ? "in their dashboard" : "by email").join(" and ")}. Emails can't be taken back.`, confirm: "Send", danger: false }))) return;
      try { const r2 = await api("POST", "/admin/messages", v); toast(`Sent to ${num(r2.recipients)} people`, "ok"); await draw(); } catch (er) { errToast(er); }
    });
  };
  await draw();
}

// ---------------------------------------------------------------- Banners
export async function noticesTab(body: HTMLElement) {
  const draw = async () => {
    const r = await api("GET", "/admin/notices");
    const now = Date.now();
    const state = (n) => !n.active ? ["Off", "gray"] : n.ends_at && Date.parse(n.ends_at) <= now ? ["Ended", "gray"] : n.starts_at && Date.parse(n.starts_at) > now ? ["Scheduled", "yellow"] : ["Showing", "green"];
    body.innerHTML = `
      <div class="card card-pad" style="margin-bottom:18px">
        <h3 class="h3">Put up a banner</h3>
        <p class="muted" style="margin:6px 0 16px;max-width:720px">A strip across the top of the dashboard for the people you choose. It appears within a minute. The banner on the public website is under Website → Announcement bar.</p>
        <form data-notice style="display:grid;gap:12px;max-width:720px">
          <label class="field"><span class="label">Text</span><input class="input" name="text" maxlength="300" placeholder="Maintenance tonight 22:00–23:00 UTC. Sending may be delayed by a few minutes."></label>
          <div class="row-flex" style="gap:12px;flex-wrap:wrap">
            <label class="field" style="flex:1;min-width:220px"><span class="label">Link (optional)</span><input class="input" name="link" placeholder="https://delivrie.io/status"></label>
            <label class="field" style="width:200px"><span class="label">Link text</span><input class="input" name="link_text" placeholder="View status"></label>
          </div>
          <div class="row-flex" style="gap:12px;flex-wrap:wrap">
            <label class="field" style="width:180px"><span class="label">Style</span>${selectHtml("tone", [{ value: "info", label: "Information (blue)" }, { value: "warning", label: "Warning (amber)" }, { value: "outage", label: "Outage (red)" }])}</label>
            <label class="field" style="width:220px"><span class="label">Who sees it</span>${selectHtml("audience", AUDIENCES)}</label>
            <label class="field" style="width:200px"><span class="label">Starts (optional)</span><input class="input" type="datetime-local" name="starts_at"></label>
            <label class="field" style="width:200px"><span class="label">Ends (optional)</span><input class="input" type="datetime-local" name="ends_at"></label>
          </div>
          <label class="field" data-teams hidden><span class="label">Workspaces (names, ids or a member's email, one per line)</span><textarea class="textarea" name="teams" rows="3"></textarea></label>
          <div class="row-flex"><span class="grow"></span><button class="btn btn-primary" type="submit">Put up banner</button></div>
        </form>
      </div>
      <div class="card"><div class="card-pad"><b>Banners</b></div>
        ${r.data.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Banner</th><th>Who</th><th>When</th><th>Status</th><th></th></tr></thead><tbody>${r.data.map((n) => { const [label, tone] = state(n); return `<tr><td><span class="app-notice ${esc(n.tone)}" style="border-radius:8px;border:0;padding:6px 10px;display:inline-flex"><span class="ai-dot"></span>${esc(n.text)}</span></td><td>${esc(audienceLabel(n.audience))}</td><td class="dim" style="font-size:12.5px">${n.starts_at ? esc(fmtDate(n.starts_at)) : "Now"} → ${n.ends_at ? esc(fmtDate(n.ends_at)) : "until turned off"}</td><td>${badge(label, tone)}</td><td class="r" style="white-space:nowrap">${n.active ? `<button class="btn btn-ghost btn-sm" data-off="${esc(n.id)}">Take down</button>` : `<button class="btn btn-ghost btn-sm" data-on="${esc(n.id)}">Put back</button>`}<button class="btn btn-ghost btn-sm" data-del="${esc(n.id)}">Delete</button></td></tr>`; }).join("")}</tbody></table></div>` : `<div class="card-pad dim" style="padding-top:0">No banners yet.</div>`}
      </div>`;
    const f = body.querySelector("[data-notice]") as HTMLFormElement;
    f.querySelector("[name=audience]").addEventListener("change", (e) => { (f.querySelector("[data-teams]") as HTMLElement).hidden = (e.target as HTMLSelectElement).value !== "teams"; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = new FormData(f);
      const iso = (k: string) => { const v = String(d.get(k) || ""); return v ? new Date(v).toISOString() : null; };
      if (!String(d.get("text") || "").trim()) return toast("Write the banner text", "err");
      try { await api("POST", "/admin/notices", { text: d.get("text"), link: d.get("link"), link_text: d.get("link_text"), tone: d.get("tone"), audience: audienceOf(String(d.get("audience")), String(d.get("teams") || "")), starts_at: iso("starts_at"), ends_at: iso("ends_at") }); toast("Banner is up", "ok"); await draw(); } catch (er) { errToast(er); }
    });
  };
  on(body, "click", "[data-off]", async (_e, b) => { try { await api("PATCH", `/admin/notices/${b.dataset.off}`, { active: false }); toast("Taken down"); } catch (e) { errToast(e); } await draw(); });
  on(body, "click", "[data-on]", async (_e, b) => { try { await api("PATCH", `/admin/notices/${b.dataset.on}`, { active: true }); toast("Back up"); } catch (e) { errToast(e); } await draw(); });
  on(body, "click", "[data-del]", async (_e, b) => { if (!(await confirmModal({ title: "Delete this banner?", confirm: "Delete", danger: true }))) return; try { await api("DELETE", `/admin/notices/${b.dataset.del}`); } catch (e) { errToast(e); } await draw(); });
  await draw();
}
