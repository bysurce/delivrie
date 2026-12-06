import { sb, state, api, API_BASE, loadTeams, setTeam } from "../lib/sb.js";
import { sso, connectedApps } from "./security.js";
import { shrinkImage } from "../lib/images.js";
import { auditLog } from "./audit.js";
import { dedicatedIps } from "./dedicated.js";
import { subAccounts } from "./subaccounts.js";
import { esc, icon, ago, fmtDate, fmtDateTime, copyText, num, plural, toast, errToast, menu, modal, formModal, confirmModal, emptyState, badge, selectHtml, bindSelects, codeBlock, initials, EMAIL_RE, on, debounce, csv, download } from "../lib/ui.js";
import { brandIcon } from "../lib/icons.js";
import { renderBlocks, renderVars, FONTS } from "../lib/blocks.js";
import { LIBRARY, DEFAULT_BRAND, applyBrand, canBrand, samples } from "../lib/template-library.js";
import { sendingCard } from "../lib/sending.js";

const T = () => state.team.id;
// Figma Settings (746:688 and on): General, Team, Billing, Usage, Security, Audit log, Profile, Notifications.
const TABS = [["general", "General"], ["team", "Team"], ["billing", "Billing"], ["usage", "Usage"], ["security", "Security"], ["audit-log", "Audit log"], ["profile", "Profile"], ["notifications", "Notifications"]];
const MORE = [["brand", "Brand", "Logo, colours and fonts for your emails", "template"], ["brand-voice", "Brand voice", "How AI writes for you", "sparkle"], ["connected-apps", "Connected apps", "Agents and apps with access", "code"],
  ["smtp", "SMTP", "Send from any app over SMTP", "mail"], ["dedicated-ips", "Dedicated IPs", "Your own sending IPs", "globe"], ["sub-accounts", "Sub-accounts", "Separate accounts for your customers", "layers"], ["integrations", "Integrations", "Cloudflare, Vercel and more", "layers"],
  ["unsubscribe", "Unsubscribe page", "What people see when they leave", "x-circle"], ["documents", "Documents", "Invoices, DPA and security papers", "book"], ["sso", "Single sign-on", "SAML with Okta, Google or Entra ID", "lock"]];
const isAdmin = () => state.role === "admin";
const tabHref = (k) => k === "billing" ? "/billing" : k === "profile" ? "/profile" : k === "notifications" ? "/profile#notifications" : k === "general" ? "/settings" : `/settings/${k}`;

export default async function settings(ctx) {
  const tab = ctx.params.tab || "general";
  if (tab === "unsubscribe") return ctx.navigate("/settings/unsubscribe-page", { replace: true });
  if (tab === "suppressions") return ctx.navigate("/suppressions", { replace: true });
  if (tab === "billing") return ctx.navigate("/billing" + location.search, { replace: true });
  if (tab === "ai-activity") return ctx.navigate("/ai-activity", { replace: true });
  ctx.crumb("gear", "Settings");
  const root = ctx.root;
  const title = TABS.find((t) => t[0] === tab)?.[1] || MORE.find((t) => t[0] === tab)?.[1] || "Settings";
  root.innerHTML = `<div class="page wide set-page"><div class="page-head"><h1>${esc(title)} <span class="cnt" data-count></span></h1><div class="actions" data-actions></div></div>
    <div class="etabs">${TABS.map(([k, l]) => `<a href="${tabHref(k)}"${k === tab ? ' class="on"' : ""}>${l}${k === "team" ? "<i data-tcount></i>" : ""}</a>`).join("")}</div><div data-body class="set-body"></div></div>`;
  const body = root.querySelector("[data-body]");
  sb.from("team_members").select("user_id", { count: "exact", head: true }).eq("team_id", T()).then(({ count }) => { const el = root.querySelector("[data-tcount]"); if (el && count) el.textContent = String(count); if (tab === "team" && count) root.querySelector("[data-count]").textContent = `(${count})`; });
  const fn = { general, usage, team, brand, suppressions, smtp, integrations, documents, security: securityTab, sso, "connected-apps": connectedApps, "audit-log": auditLog, "dedicated-ips": dedicatedIps, "sub-accounts": subAccounts, "brand-voice": brandVoice }[tab];
  if (!fn) return ctx.navigate("/settings", { replace: true });
  await fn(body, ctx);
  if (tab === "team") {
    // Figma 746:688: Invite sits in the header; the workspace name moved to General.
    root.querySelector(".set-page").setAttribute("data-tab", "team");
    if (body.querySelector("[data-invite]")) { root.querySelector("[data-actions]").innerHTML = `<button class="btn btn-primary" data-invite-h>${icon("plus", 13)} Invite</button>`; root.querySelector("[data-invite-h]").addEventListener("click", () => (body.querySelector("[data-invite]") as HTMLElement).click()); }
  }
}

// General (Figma 746:3872): workspace name and default sender, pause all sending, and the rest of the settings.
async function general(body) {
  const admin = isAdmin();
  const [{ data: t }, sec, sending] = await Promise.all([sb.from("teams").select("id,name,created_at").eq("id", T()).single(), api("GET", "/dashboard/security").catch(() => ({})), api("GET", "/sending").catch(() => ({}))]);
  const paused = !!(sending?.paused || sending?.paused_at);
  body.innerHTML = `<h3 class="set-h">Workspace</h3>
    <label class="field"><span class="label">Name</span><input class="input" data-g="name" value="${esc(t.name)}" ${admin ? "" : "disabled"}></label>
    <label class="field"><span class="label">Default from</span><input class="input" data-g="default_from" value="${esc(sec.default_from || "")}" placeholder="${esc(t.name)} <hello@yourdomain.com>" ${admin ? "" : "disabled"}><span class="hint">Used when an email, broadcast or test doesn’t say who it’s from.</span></label>
    <div class="kv" style="margin:4px 0 8px"><span class="k">Workspace ID</span><span class="mono dim"><button data-copy="${t.id}">${t.id} ${icon("copy", 11)}</button></span><span class="k">Created</span><span>${fmtDate(t.created_at)}</span></div>
    <h3 class="set-h">Emergency</h3>
    <div class="set-row"><div><b>${paused ? "Sending is paused" : "Pause all sending"}</b><span>${paused ? "Nothing leaves Delivrie until you resume. Emails wait and send when you do." : "Hold every outgoing email, from the API, broadcasts and automations."}</span></div>
      ${admin ? (paused ? `<button class="btn btn-primary" data-resume>${icon("play", 13)} Resume sending</button>` : `<button class="btn btn-danger" data-pause>${icon("pause", 13)} Pause sending</button>`) : ""}</div>
    <h3 class="set-h">More settings</h3>
    <div class="set-more">${MORE.map(([k, l, d, ic]) => `<a href="${k === "unsubscribe" ? "/settings/unsubscribe-page" : `/settings/${k}`}">${icon(ic, 15)}<span><b>${l}</b><small>${d}</small></span>${icon("chevron-right", 13)}</a>`).join("")}<a href="/suppressions">${icon("shield", 15)}<span><b>Suppressions</b><small>Addresses we won’t send to</small></span>${icon("chevron-right", 13)}</a></div>`;
  const save = async (k, v) => {
    try {
      if (k === "name") { if (!v.trim()) return; const { error } = await sb.from("teams").update({ name: v.trim() }).eq("id", T()); if (error) throw error; state.team.name = v.trim(); }
      else await api("PUT", "/dashboard/security", { [k]: v });
      toast("Saved");
    } catch (e) { errToast(e); }
  };
  body.querySelectorAll("[data-g]").forEach((i: any) => i.addEventListener("change", () => save(i.dataset.g, i.value)));
  on(body, "click", "[data-copy]", (_e, b) => navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Copied")));
  on(body, "click", "[data-pause]", async () => {
    if (!(await confirmModal({ title: "Pause all sending", desc: "Every outgoing email waits, from the API, broadcasts and automations, until you resume. Nothing is lost.", confirm: "Pause sending", danger: true }))) return;
    try { await api("POST", "/sending/pause"); toast("Sending paused"); general(body); } catch (e) { errToast(e); }
  });
  on(body, "click", "[data-resume]", async () => { try { await api("POST", "/sending/resume"); toast("Sending resumed"); general(body); } catch (e) { errToast(e); } });
}

// Security (Figma 746:2892): require two-factor, single sign-on, session length, allowed email domains.
async function securityTab(body) {
  const admin = isAdmin();
  const s = await api("GET", "/dashboard/security");
  body.innerHTML = `<h3 class="set-h">Sign-in</h3>
    <div class="set-row"><div><b>Require two-factor</b><span>Everyone must set up 2FA at next sign-in.</span></div><label class="switch"><input type="checkbox" data-s="require_2fa" ${s.require_2fa ? "checked" : ""} ${admin ? "" : "disabled"}><i></i></label></div>
    <div class="set-row"><div><b>Single sign-on (SAML)</b><span>Sign in with Okta, Google Workspace or Entra ID.</span></div><a class="btn btn-secondary btn-sm" href="/settings/sso">Set up</a></div>
    <div class="set-row"><div><b>Session length</b><span>Sign people out after inactivity.</span></div><select class="input" data-s="session_days" style="width:140px" ${admin ? "" : "disabled"}>${[[1, "1 day"], [7, "7 days"], [14, "14 days"], [30, "30 days"], [90, "90 days"], [0, "Never"]].map(([v, l]) => `<option value="${v}"${+s.session_days === v ? " selected" : ""}>${l}</option>`).join("")}</select></div>
    <h3 class="set-h">Access</h3>
    <div class="set-row"><div><b>Allowed email domains</b><span>Only these can be invited. Leave empty to allow any.</span></div><input class="input" data-s="invite_domains" style="width:280px" value="${esc((s.invite_domains || []).join(", "))}" placeholder="yourcompany.com" ${admin ? "" : "disabled"}></div>
    ${admin ? "" : `<p class="hint">Only admins can change these.</p>`}`;
  body.querySelectorAll("[data-s]").forEach((i: any) => i.addEventListener("change", async () => {
    const v = i.type === "checkbox" ? i.checked : i.dataset.s === "session_days" ? +i.value : i.value;
    try { await api("PUT", "/dashboard/security", { [i.dataset.s]: v }); toast("Saved"); } catch (e) { errToast(e); if (i.type === "checkbox") i.checked = !i.checked; }
  }));
}

export { usage as usageTab };
async function usage(body) {
  const [{ data: u, error }, status] = await Promise.all([sb.rpc("team_usage", { p_team: T() }), api("GET", "/dashboard/status").catch(() => null)]);
  if (error) throw error;
  const L = status?.limits || { month: 4000, day: 133, contacts: 1000, segments: 3, domains: 5 };
  const aws = status?.aws; // platform sending health, shown to platform admins below
  // Figma 9.1 Usage: one card per area, plan on the left, limits on the right.
  const tPlan = state.team?.plan_transactional || status?.plan || "free", mPlan = state.team?.plan_marketing || "free";
  const cap = (x) => String(x || "free").replace(/^./, (c) => c.toUpperCase());
  const row = (label, used, limit) => {
    if (!limit) return `<div class="u-row"><div class="u-head"><span>${label}</span><span class="u-val">${used == null ? "Unlimited" : `${num(used)} / Unlimited`}</span></div></div>`;
    const p = used / limit;
    return `<div class="u-row"><div class="u-head"><span>${label}</span><span class="u-val">${num(used)} / ${num(limit)}</span></div><div class="u-bar ${p > 1 ? "over" : ""}"><i style="width:${Math.min(1, p) * 100}%"></i></div></div>`;
  };
  const card = (title, desc, plan, rows) => `<section class="u-card"><div class="u-side"><h3>${title}</h3><p>${desc}</p>${plan ? `<div class="u-plan">${badge(cap(plan), "gray")}</div>${plan === "free" ? `<a class="btn btn-ink btn-sm" href="/billing">Upgrade</a>` : `<a class="btn btn-secondary btn-sm" href="/billing">Manage plan</a>`}` : ""}</div><div class="u-rows">${rows}</div></section>`;
  body.innerHTML = card("Transactional", "Emails sent from the API and SMTP.", tPlan, row("Monthly limit", u.month, L.month) + row("Daily limit", u.day, L.day))
    + card("Marketing", "Broadcasts to contacts and segments.", mPlan, row("Contacts", u.contacts, L.contacts) + row("Segments", u.segments, L.segments) + row("Broadcasts", null, 0))
    + card("Team", "Domains, members and keys on this team.", null, row("Domains", u.domains, L.domains) + row("Members", u.members, 0) + row("API keys", u.api_keys, 0) + row("Webhooks", u.webhooks, 0))
    + `
    ${status && !status.limits_enforced ? `<p class="hint" style="margin-top:12px">Limits are shown for reference and aren’t enforced on this workspace.</p>` : ""}
    ${state.platformAdmin && state.platformRole !== "support" ? `<h3 class="section-title">Platform sending <span class="dim" style="font-weight:400">· only platform admins see this</span></h3><div class="card card-pad">${!aws?.configured ? `<div class="row-flex">${icon("alert", 14)} <span>Sending isn’t set up on this workspace yet. Contact support@delivrie.io.</span></div>` : aws.error ? `<div class="row-flex" style="color:var(--orange)">${icon("alert", 14)} ${esc(aws.error)}</div>` : `<div class="kv"><span class="k">Account</span><span>${aws.production ? badge("Production", "green") : badge("Sandbox — verified recipients only", "yellow")}</span><span class="k">Sending</span><span>${aws.sending ? "Enabled" : "Paused"}</span><span class="k">Rate</span><span>${num(aws.max_send_rate)} emails / second</span><span class="k">24h quota</span><span>${num(aws.sent_24h)} of ${num(aws.max_24h)} used</span></div>`}</div>` : ""}`;
}

async function team(body, ctx) {
  const [{ data: members }, { data: invites }, { data: t }] = await Promise.all([
    sb.from("team_members").select("user_id,role,created_at").eq("team_id", T()).order("created_at"),
    sb.from("team_invites").select("*").eq("team_id", T()).eq("status", "pending").order("created_at", { ascending: false }),
    sb.from("teams").select("*").eq("id", T()).single(),
  ]);
  const { data: profiles } = await sb.from("profiles").select("id,email,full_name").in("id", (members || []).map((m) => m.user_id));
  const pr = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
  const admin = isAdmin();
  body.innerHTML = `<div class="card card-pad" style="margin-bottom:22px"><div class="row-flex" style="gap:16px"><label class="avatar sq yellow" style="width:44px;height:44px;font-size:17px;cursor:${admin ? "pointer" : "default"};overflow:hidden" title="${admin ? "Upload a logo" : ""}">${t.avatar_url ? `<img src="${esc(t.avatar_url)}">` : esc(initials(t.name))}${admin ? '<input type="file" accept="image/*" hidden data-avatar>' : ""}</label>
      <div class="grow"><div class="field"><label>Team name</label><div class="row-flex"><input class="input" data-tname value="${esc(t.name)}" ${admin ? "" : "disabled"} style="max-width:320px">${admin ? `<button class="btn btn-secondary" data-savename>Save</button>` : ""}</div></div></div></div>
      <div class="kv" style="margin-top:14px"><span class="k">Team ID</span><span class="mono dim" style="font-size:calc(12px + var(--fs-up, 0px))"><button data-copy="${t.id}">${t.id} ${icon("copy", 11)}</button></span><span class="k">Created</span><span>${fmtDate(t.created_at)}</span></div></div>
    <div class="row-flex"><h3 class="section-title" style="margin:0">Members</h3><span class="grow"></span>${admin ? `<button class="btn btn-primary btn-sm" data-invite>${icon("plus", 12)} Invite</button>` : ""}</div>
    <div class="table-wrap" style="margin-top:10px"><table class="t"><thead><tr><th>Member</th><th>Role</th><th class="r">Joined</th><th></th></tr></thead><tbody>${(members || []).map((m) => { const p = pr[m.user_id] || {}; return `<tr><td><div class="cell"><span class="avatar" style="width:24px;height:24px;font-size:calc(10.5px + var(--fs-up, 0px))">${esc(initials(p.full_name || p.email))}</span><div><div>${esc(p.full_name || p.email || "Member")}${m.user_id === state.user.id ? ' <span class="dim">(you)</span>' : ""}</div>${p.full_name ? `<div class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(p.email)}</div>` : ""}</div></div></td><td>${m.role === "admin" ? badge("Admin", "yellow") : badge("Member", "gray")}</td><td class="r muted">${fmtDate(m.created_at)}</td><td class="act">${admin || m.user_id === state.user.id ? `<button class="ibtn" aria-label="Member actions" data-mem="${m.user_id}">${icon("more")}</button>` : ""}</td></tr>`; }).join("")}
      ${(invites || []).map((i) => `<tr><td><div class="cell"><span class="avatar" style="width:24px;height:24px;font-size:calc(10.5px + var(--fs-up, 0px));opacity:.5">${icon("mail", 11)}</span><span class="muted">${esc(i.email)}</span></div></td><td>${badge("Invited · " + i.role, "blue")}</td><td class="r muted">${ago(i.created_at)}</td><td class="act">${admin ? `<button class="ibtn" data-inv="${i.id}">${icon("more")}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>
    ${admin ? `<div data-sendingcard></div>` : ""}
    ${admin ? `<h3 class="section-title" style="color:var(--red)">Danger zone</h3><div class="card card-pad row-flex" style="border-color:rgba(229,72,77,.35)"><div class="grow"><div style="font-weight:500">Delete team</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Permanently delete ${esc(t.name)}, its domains, contacts, emails and keys.</div></div><button class="btn btn-danger" data-delteam>Delete team</button></div>` : `<h3 class="section-title">Leave team</h3><div class="card card-pad row-flex"><div class="grow muted">You’ll lose access to ${esc(t.name)} until someone invites you again.</div><button class="btn btn-secondary" data-leave>Leave team</button></div>`}`;
  const reload = () => ctx.navigate("/settings/team", { replace: true });
  const sc = body.querySelector("[data-sendingcard]"); if (sc) sendingCard(sc);
  on(body, "click", "[data-savename]", async () => { const name = body.querySelector("[data-tname]").value.trim(); if (!name) return; const { error } = await sb.from("teams").update({ name }).eq("id", T()); if (error) return errToast(error); state.team.name = name; toast("Team renamed"); const { render } = await import("../main.js"); render(true); });
  on(body, "change", "[data-avatar]", async (_e, inp) => {
    if (!inp.files[0]) return; const f = (await shrinkImage(inp.files[0], { maxWidth: 256 })).file; if (f.size > 2 * 1024 * 1024) return toast("Logos must be under 2 MB", "err");
    const path = `${T()}/team-avatar-${Date.now()}.${(f.name.split(".").pop() || "png").toLowerCase()}`;
    const { error } = await sb.storage.from("email-assets").upload(path, f, { contentType: f.type }); if (error) return errToast(error);
    const url = `${location.origin}/media/${path}`;
    await sb.from("teams").update({ avatar_url: url }).eq("id", T()); state.team.avatar_url = url; toast("Logo updated"); reload();
  });
  on(body, "click", "[data-invite]", () => formModal({ title: "Invite to team", fields: [{ name: "email", label: "Email", placeholder: "teammate@example.com", type: "email" }, { name: "role", label: "Role", type: "select", value: "member", options: [{ value: "member", label: "Member" }, { value: "admin", label: "Admin" }] }], submit: "Send invite", validate: (v) => EMAIL_RE.test(v.email),
    async onSubmit(v) { const r = await api("POST", "/dashboard/invite", { email: v.email, role: v.role }); setTimeout(() => modal({ title: r.emailed ? "Invite sent" : "Share the invite link", body: `<p class="desc">${r.emailed ? `We emailed ${esc(v.email)}. You can also share this link:` : `Email isn’t set up for system messages yet, so send ${esc(v.email)} this link yourself:`}</p><div class="input-wrap"><input class="input mono" readonly value="${esc(r.link)}" style="padding-right:36px"><span class="trail"><button class="ibtn" data-copy="${esc(r.link)}">${icon("copy")}</button></span></div>`, foot: `<button class="btn btn-primary" data-cancel>Done</button>` }).then(reload), 50); } }));
  if (ctx?.query?.invite) setTimeout(() => (body.querySelector("[data-invite]") as HTMLElement | null)?.click(), 0);
  on(body, "click", "[data-inv]", (_e, b) => menu(b, [{ label: "Copy invite link", icon: "link", onClick: () => { const i = invites.find((x) => x.id === b.dataset.inv); navigator.clipboard.writeText(`${location.origin}/invite/${i.token}`).then(() => toast("Link copied")); } }, { label: "Revoke", icon: "x", danger: true, onClick: async () => { await sb.from("team_invites").update({ status: "revoked" }).eq("id", b.dataset.inv); toast("Invite revoked"); reload(); } }], { align: "right" }));
  on(body, "click", "[data-mem]", (_e, b) => {
    const uid = b.dataset.mem, m = members.find((x) => x.user_id === uid), self = uid === state.user.id;
    const admins = members.filter((x) => x.role === "admin").length;
    menu(b, [
      admin && !self && { label: m.role === "admin" ? "Make member" : "Make admin", icon: "shield", onClick: async () => { const { error } = await sb.from("team_members").update({ role: m.role === "admin" ? "member" : "admin" }).eq("team_id", T()).eq("user_id", uid); if (error) return errToast(error); toast("Role updated"); reload(); } },
      { label: self ? "Leave team" : "Remove from team", icon: "logout", danger: true, onClick: async () => {
        if (self && m.role === "admin" && admins <= 1) return toast("Make someone else an admin before leaving", "err");
        if (!(await confirmModal({ title: self ? "Leave team" : "Remove member", desc: self ? "You’ll lose access to this team." : `Remove ${esc(pr[uid]?.email || "this member")}?`, confirm: self ? "Leave" : "Remove" }))) return;
        const { error } = await sb.from("team_members").delete().eq("team_id", T()).eq("user_id", uid); if (error) return errToast(error);
        if (self) { localStorage.removeItem("dlv_team"); await loadTeams(); location.href = state.teams.length ? "/emails" : "/new-team"; } else { toast("Member removed"); reload(); }
      } },
    ].filter(Boolean), { align: "right" });
  });
  on(body, "click", "[data-leave]", async () => { if (!(await confirmModal({ title: "Leave team", desc: "You’ll lose access to this team.", confirm: "Leave" }))) return; await sb.from("team_members").delete().eq("team_id", T()).eq("user_id", state.user.id); localStorage.removeItem("dlv_team"); location.href = "/emails"; });
  on(body, "click", "[data-delteam]", async () => {
    if (!(await confirmModal({ title: "Delete team", desc: `This permanently deletes <b>${esc(t.name)}</b> and everything in it, and removes its domains from the mail provider. This can’t be undone.`, confirm: "Delete team", typed: t.name }))) return;
    try { await api("DELETE", "/dashboard/team", { confirm: t.name }); localStorage.removeItem("dlv_team"); toast("Team deleted"); setTimeout(() => location.href = "/emails", 600); } catch (e) { errToast(e); }
  });
}

// Brand voice: how the team writes. The AI writer in the email editor follows it. Admins edit it.
async function brandVoice(body) {
  const v = await api("GET", "/ai/voice");
  const admin = isAdmin();
  body.innerHTML = `<div style="max-width:720px;display:flex;flex-direction:column;gap:14px">
    <p class="muted" style="margin:0">The AI writer in the email editor writes drafts, rewrites and subject lines in this voice. Describe how your company sounds, or let Delivrie read your website and suggest it.</p>
    ${v.available ? "" : `<div class="banner">${icon("info", 14)} AI writing isn’t switched on for this server yet.</div>`}
    <section class="card card-pad">
      <div class="field"><label for="bv">Brand voice</label><textarea class="textarea" id="bv" rows="9" maxlength="2000" placeholder="- Friendly and direct, like a helpful colleague\n- Short sentences. No jargon or hype words\n- We say “you” and “we”, never “users”\n- Sentence case headings, no exclamation marks\n- Readers are developers at small startups" ${admin ? "" : "disabled"}>${esc(v.voice || "")}</textarea><div class="hint">${admin ? "Up to 2,000 characters." : "Only team admins can change the brand voice."}</div></div>
      ${admin ? `<div class="row-flex" style="gap:8px;flex-wrap:wrap"><input class="input grow" data-site placeholder="https://acme.com" style="min-width:220px" value="${esc(state.team.brand?.website || "")}"><button class="btn btn-secondary" data-learn>${icon("sparkle", 13)} Suggest from website</button><span class="grow"></span><button class="btn btn-primary" data-save>Save</button></div>` : ""}
    </section>
    <p class="hint">${v.monthly_allowance ? `${num(v.used_this_month)} of ${num(v.monthly_allowance)} AI writing requests used this month.` : `${num(v.used_this_month)} AI writing requests this month.`}</p></div>`;
  if (!admin) return;
  const ta = body.querySelector("#bv");
  on(body, "click", "[data-save]", async (_e, b) => { b.disabled = true; try { await api("PUT", "/ai/voice", { voice: ta.value }); toast("Brand voice saved"); } catch (e) { errToast(e); } b.disabled = false; });
  on(body, "click", "[data-learn]", async (_e, b) => {
    const url = body.querySelector("[data-site]").value.trim(); if (!url) return toast("Add your website address", "err");
    const was = b.innerHTML; b.disabled = true; b.innerHTML = `<span class="spinner"></span> Reading ${esc(url.replace(/^https?:\/\//, "").split("/")[0])}…`;
    try { const r = await api("POST", "/ai/voice/learn", { url }); ta.value = r.voice; toast("Suggested from your website. Edit it, then save."); } catch (e) { errToast(e); }
    b.disabled = false; b.innerHTML = was;
  });
}

// Brand kit: logo, colours, font and footer details applied to templates. Starter plan and above.
async function brand(body) {
  const { data: t, error } = await sb.from("teams").select("id,name,plan_transactional,brand").eq("id", T()).single();
  if (error) throw error;
  const allowed = canBrand(t.plan_transactional), admin = isAdmin(), editable = allowed && admin;
  const b = { ...DEFAULT_BRAND, ...(t.brand || {}), social: { ...DEFAULT_BRAND.social, ...(t.brand?.social || {}) } };
  const previews = ["welcome", "receipt", "otp"].map((id) => LIBRARY.find((x) => x.id === id));
  let pv = 0;
  const dis = editable ? "" : "disabled";
  const field = (k, label, ph = "", hint = "") => `<div class="field"><label>${label}</label><input class="input" data-b="${k}" value="${esc(b[k] ?? "")}" placeholder="${esc(ph)}" ${dis}>${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
  const colour = (k, label) => `<div class="field"><label>${label}</label><div class="brand-colour"><input type="color" data-bc="${k}" value="${esc(/^#[0-9a-f]{6}$/i.test(b[k]) ? b[k] : "#000000")}" ${dis}><input class="input mono" data-b="${k}" value="${esc(b[k])}" ${dis}></div></div>`;
  const social = (k, label) => `<div class="field"><label>${label}</label><input class="input" data-s="${k}" value="${esc(b.social[k] || "")}" placeholder="https://" ${dis}></div>`;
  body.innerHTML = `${!allowed ? `<div class="banner" style="margin-bottom:18px">${icon("sparkle", 14)} <span class="grow">Your brand kit puts your logo, colours and font on every template automatically. It’s included on the Starter plan and above.</span><a class="btn btn-ink btn-sm" href="/billing">Upgrade</a></div>` : !admin ? `<div class="banner" style="margin-bottom:18px">${icon("lock", 14)} Only team admins can change the brand kit.</div>` : ""}
    <div class="brand-grid"><div class="brand-form">
      <section class="card card-pad"><h3 class="section-title" style="margin-top:0">Logo</h3>
        <div class="brand-logo"><div class="brand-logo-box" data-logo-box>${b.logo_url ? `<img src="${esc(b.logo_url)}" alt="">` : `<span class="dim">No logo</span>`}</div>
          <div class="row-flex" style="gap:8px;flex-wrap:wrap"><label class="btn btn-secondary btn-sm ${editable ? "" : "disabled"}">${icon("upload", 13)} Upload logo${editable ? '<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden data-logo>' : ""}</label>${b.logo_url && editable ? `<button class="btn btn-ghost btn-sm" data-logo-rm>Remove</button>` : ""}</div></div>
        <div class="hint" style="margin-top:10px">PNG or JPG, wide format, at least twice the display height for sharp results. SVG isn’t supported by most email apps.</div>
        <div class="brand-two">${field("name", "Brand name", t.name, "Shown when there’s no logo, and in template text.")}<div class="field"><label>Logo height</label><input class="input" type="number" min="16" max="80" data-b="logo_height" value="${esc(b.logo_height)}" ${dis}></div></div></section>
      <section class="card card-pad"><h3 class="section-title" style="margin-top:0">Colours</h3>
        <div class="brand-two">${colour("primary", "Buttons and accents")}${colour("button_text", "Button text")}${colour("heading", "Headings")}${colour("text", "Body text")}${colour("muted", "Secondary text")}${colour("background", "Background")}${colour("card", "Card")}</div></section>
      <section class="card card-pad"><h3 class="section-title" style="margin-top:0">Type and shape</h3>
        <div class="brand-two"><div class="field"><label>Font</label>${selectHtml("font", Object.keys(FONTS).map((f) => ({ value: f, label: f })), b.font, "System", dis)}</div><div class="field"><label>Button corner radius</label><input class="input" type="number" min="0" max="30" data-b="radius" value="${esc(b.radius)}" ${dis}></div></div>
        <div class="hint">Inter falls back to the system font in email apps that can’t load web fonts.</div></section>
      <section class="card card-pad"><h3 class="section-title" style="margin-top:0">Footer</h3>
        ${field("address", "Postal address", "Acme Inc., 548 Market St, San Francisco, CA 94104", "Required by anti-spam laws for marketing email.")}
        <div class="brand-two">${field("website", "Website", "https://acme.com")}${field("support_email", "Support email", "support@acme.com")}</div>
        <div class="brand-two">${social("x", "X")}${social("linkedin", "LinkedIn")}${social("instagram", "Instagram")}${social("facebook", "Facebook")}${social("youtube", "YouTube")}</div></section>
      ${editable ? `<div class="row-flex"><span class="grow dim" data-bstate style="font-size:calc(12.5px + var(--fs-up, 0px))">New templates use your brand kit. Open a template and choose Styles → Apply brand to update one you already have.</span><button class="btn btn-primary" data-bsave>Save brand kit</button></div>` : ""}
    </div>
    <div class="brand-preview"><div class="row-flex" style="margin-bottom:10px"><span style="font-weight:500">Preview</span><span class="grow"></span><div class="seg-tabs" style="margin:0">${previews.map((p, i) => `<button class="seg-tab ${i === 0 ? "on" : ""}" data-pv="${i}">${esc(p.name)}</button>`).join("")}</div></div>
      <div class="brand-frame"><iframe sandbox data-frame></iframe></div></div></div>`;
  const frame = body.querySelector("[data-frame]");
  const fit = () => { const w = frame.parentElement.clientWidth; if (w) { frame.style.transform = `scale(${w / 640})`; frame.parentElement.style.height = Math.round(1000 * w / 640) + "px"; } };
  new ResizeObserver(fit).observe(frame.parentElement); fit();
  const draw = () => { const p = previews[pv]; frame.srcdoc = renderVars(renderBlocks(applyBrand(p.content, b, t.name), { subject: p.subject }), samples(p), p.variables); };
  const drawSoon = debounce(draw, 120);
  draw();
  on(body, "click", "[data-pv]", (_e, btn) => { pv = +btn.dataset.pv; body.querySelectorAll("[data-pv]").forEach((x) => x.classList.toggle("on", x === btn)); draw(); });
  if (!editable) return;
  bindSelects(body, (name, v) => { b[name] = v; drawSoon(); });
  on(body, "input", "[data-b]", (_e, inp) => { const k = inp.dataset.b; b[k] = ["logo_height", "radius"].includes(k) ? Number(inp.value) : inp.value.trim(); const c = body.querySelector(`[data-bc="${k}"]`); if (c && /^#[0-9a-f]{6}$/i.test(b[k])) c.value = b[k]; drawSoon(); });
  on(body, "input", "[data-bc]", (_e, inp) => { const k = inp.dataset.bc; b[k] = inp.value; body.querySelector(`[data-b="${k}"]`).value = inp.value; drawSoon(); });
  on(body, "input", "[data-s]", (_e, inp) => { b.social[inp.dataset.s] = inp.value.trim(); drawSoon(); });
  const logoBox = () => { body.querySelector("[data-logo-box]").innerHTML = b.logo_url ? `<img src="${esc(b.logo_url)}" alt="">` : `<span class="dim">No logo</span>`; };
  on(body, "change", "[data-logo]", async (_e, inp) => {
    if (!inp.files[0]) return;
    if (inp.files[0].type === "image/svg+xml") return toast("Use a PNG or JPG: most email apps can’t show SVG", "err");
    const f = (await shrinkImage(inp.files[0], { maxWidth: 600 })).file; if (f.size > 2 * 1024 * 1024) return toast("Logos must be under 2 MB", "err");
    const path = `${T()}/brand-logo-${Date.now()}.${(f.name.split(".").pop() || "png").toLowerCase()}`;
    const { error: e } = await sb.storage.from("email-assets").upload(path, f, { contentType: f.type }); if (e) return errToast(e);
    b.logo_url = `${location.origin}/media/${path}`; logoBox(); draw(); toast("Logo uploaded. Save to keep it.");
  });
  on(body, "click", "[data-logo-rm]", () => { b.logo_url = ""; logoBox(); draw(); });
  on(body, "click", "[data-bsave]", async (_e, btn) => {
    for (const k of ["primary", "button_text", "heading", "text", "muted", "background", "card"]) if (!/^#[0-9a-f]{6}$/i.test(b[k])) return toast(`Use a hex colour like #4F46E5 for ${k.replace("_", " ")}`, "err");
    btn.disabled = true;
    const { data, error: e } = await sb.rpc("set_team_brand", { p_team: T(), p_brand: b });
    btn.disabled = false; if (e) return errToast(e);
    state.team.brand = data; toast("Brand kit saved");
  });
}

async function suppressions(body) {
  body.innerHTML = `<p class="muted" style="margin-bottom:14px">We never send to addresses on this list. Hard bounces and spam complaints are added automatically; unsubscribes from broadcasts are tracked on the contact instead.</p>
    <div class="filters"><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search email"></div><span class="grow"></span><button class="btn btn-secondary" data-export>${icon("download", 13)} Export</button><button class="btn btn-primary" data-add>${icon("plus", 13)} Add</button></div><div data-list></div>`;
  let rows = [];
  const draw = () => { const q = body.querySelector("[data-q]").value.toLowerCase(); const r = rows.filter((x) => x.email.includes(q)); body.querySelector("[data-list]").innerHTML = r.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Email</th><th>Reason</th><th class="r">Added</th><th></th></tr></thead><tbody>${r.slice(0, 500).map((s) => `<tr><td>${esc(s.email)}</td><td>${badge({ bounce: "Bounced", complaint: "Complained", manual: "Manual", unsubscribe: "Unsubscribed" }[s.reason] || s.reason, s.reason === "complaint" ? "red" : s.reason === "bounce" ? "orange" : "gray")}</td><td class="r muted">${ago(s.created_at)}</td><td class="act"><button class="btn btn-ghost btn-sm" data-rm="${esc(s.email)}">Remove</button></td></tr>`).join("")}</tbody></table></div>` : emptyState({ icon: "shield", title: rows.length ? "No matches" : "No suppressed addresses", desc: "Your list is clean." }); };
  const load = async () => { const { data, error } = await sb.from("suppressions").select("*").eq("team_id", T()).order("created_at", { ascending: false }).limit(5000); if (error) throw error; rows = data; draw(); };
  body.querySelector("[data-q]").addEventListener("input", draw);
  on(body, "click", "[data-rm]", async (_e, b) => { if (!(await confirmModal({ title: "Remove from suppression list", desc: `We’ll start sending to ${esc(b.dataset.rm)} again. If it bounced before, it will probably bounce again and hurt your reputation.`, confirm: "Remove", danger: false }))) return; await sb.from("suppressions").delete().eq("team_id", T()).eq("email", b.dataset.rm); toast("Removed"); load(); });
  on(body, "click", "[data-add]", () => formModal({ title: "Suppress addresses", fields: [{ name: "emails", label: "Emails", type: "textarea", placeholder: "one@example.com, two@example.com" }], submit: "Add", validate: (v) => v.emails, async onSubmit(v) { const list = [...new Set(v.emails.split(/[\s,;]+/).map((x) => x.toLowerCase()).filter((x) => EMAIL_RE.test(x)))]; if (!list.length) throw new Error("No valid emails"); const { error } = await sb.from("suppressions").upsert(list.map((email) => ({ team_id: T(), email, reason: "manual" })), { onConflict: "team_id,email", ignoreDuplicates: true }); if (error) throw error; toast(`${plural(list.length, "address", "addresses")} suppressed`); load(); } }));
  on(body, "click", "[data-export]", () => download("suppressions.csv", csv([["email", "reason", "created_at"], ...rows.map((r) => [r.email, r.reason, r.created_at])])));
  await load();
}

async function smtp(body) {
  // Figma 9.4 SMTP: description on the left, copyable fields on the right.
  const field = (k: string, v: string, hint?: string) => `<div class="field"><label>${k}</label><div class="copy-field"><input class="input mono" readonly value="${esc(v)}" aria-label="${k}"><button class="ibtn" data-copy="${esc(v)}" title="Copy ${k.toLowerCase()}">${icon("copy", 14)}</button></div>${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  body.innerHTML = `<section class="u-card"><div class="u-side"><h3>SMTP</h3><p>Send with SMTP instead of the REST API, from tools like WordPress, Laravel, Django, Ghost or Supabase Auth. Use an API key as the password.</p></div>
      <div class="u-rows" style="gap:14px">${field("Host", "smtp.delivrie.io")}${field("Port", "587")}${field("Username", "delivrie")}${field("Password", "YOUR_API_KEY", `A Delivrie API key; a sending-only key is enough. <a href="/api-keys">Create one</a>`)}
      <p class="hint">Use 465 or 2465 for implicit TLS, 587 or 2587 for STARTTLS. Send from an address on a verified domain; add <span class="mono">X-Delivrie-Tags: name=value</span> to tag messages. SMTP mail gets the same limits, logs, webhooks and suppressions as the API.</p></div></section>
    <h3 class="section-title">Or send with the API</h3>${codeBlock(`curl -X POST ${location.origin}/api/emails \\\n  -H "Authorization: Bearer dlv_xxxxxxxxx" \\\n  -H "Content-Type: application/json" \\\n  -d '{"from":"You <you@yourdomain.com>","to":["them@example.com"],"subject":"Hi","html":"<p>Hello</p>"}'`, { lang: "sh" })}`;
}

async function integrations(body) {
  const mcpUrl = `${API_BASE}/mcp`;
  body.innerHTML = `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:14px">
    <div class="card card-pad"><div class="row-flex"><span class="avatar sq" style="width:30px;height:30px">${icon("sparkle", 15)}</span><h3>MCP server</h3>${badge("Available", "green")}</div><p class="muted" style="margin:10px 0">Let AI assistants send email, manage contacts and check delivery through 106 tools. Authenticate with an API key.</p>
      <div class="field"><label>Server URL</label><div class="input-wrap"><input class="input mono" readonly value="${esc(mcpUrl)}" style="padding-right:36px"><span class="trail"><button class="ibtn" data-copy="${esc(mcpUrl)}">${icon("copy")}</button></span></div></div>
      <div style="margin-top:12px">${codeBlock(JSON.stringify({ mcpServers: { delivrie: { url: mcpUrl, headers: { Authorization: "Bearer dlv_xxxxxxxxx" } } } }, null, 2), { lang: "json", lines: false })}</div></div>
    <div class="card card-pad"><div class="row-flex"><span class="avatar sq" style="width:30px;height:30px"><img src="/assets/cloudflare.png" width="22" height="10" alt="" style="display:block"></span><h3>Cloudflare DNS</h3>${badge("Available", "green")}</div><p class="muted" style="margin:10px 0">Add a domain's DNS records to Cloudflare automatically: open the domain and choose Set up with Cloudflare.</p><a class="btn btn-secondary btn-sm" href="/domains">Go to domains</a></div>
    <div class="card card-pad"><div class="row-flex"><span class="avatar sq" style="width:30px;height:30px">${icon("shield", 15)}</span><h3>Supabase Auth</h3>${badge("Via SMTP", "gray")}</div><p class="muted" style="margin:10px 0">Supabase Auth needs SMTP. Use smtp.delivrie.io, port 587 or 465, username delivrie and an API key as the password — see the SMTP tab.</p><a class="btn btn-secondary btn-sm" href="/settings/smtp">SMTP settings</a></div>
    <div class="card card-pad"><div class="row-flex"><span class="avatar sq" style="width:30px;height:30px">${icon("webhook", 15)}</span><h3>Webhooks</h3>${badge("Available", "green")}</div><p class="muted" style="margin:10px 0">Pipe delivery events into Zapier, n8n or your own backend with signed webhooks.</p><a class="btn btn-secondary btn-sm" href="/webhooks">Manage webhooks</a></div></div>
    <h3 class="section-title" style="margin-top:24px">Apps</h3>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px">${APPS.map(([name, desc, href, ic]) => `<a class="card card-pad" href="${href}" style="display:block;color:inherit"><div class="row-flex" style="gap:8px"><span class="avatar sq" style="width:26px;height:26px">${ic === "vercel" ? brandIcon(ic, 12) : icon(ic, 13)}</span><b style="font-weight:500">${name}</b></div><p class="muted" style="margin:8px 0 0;font-size:calc(13px + var(--fs-up, 0px))">${desc}</p></a>`).join("")}</div>
    <h3 class="section-title row-flex" style="margin-top:24px;gap:8px">${brandIcon("vercel", 14)} Vercel</h3><div data-vercel><p class="dim"><span class="spinner"></span></p></div>`;
  const vbox = body.querySelector("[data-vercel]");
  const drawVercel = async () => {
    try {
      const v = await api("GET", "/dashboard/vercel");
      vbox.innerHTML = v.data.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Projects</th><th>Connected</th><th></th></tr></thead><tbody>${v.data.map((c) => `<tr><td>${c.projects.map((p) => `<span class="mono">${esc(p.name)}</span>`).join(", ") || `<span class="dim">Not finished</span>`}</td><td class="muted">${fmtDate(c.created_at)}</td><td style="text-align:right"><button class="btn btn-ghost btn-sm" data-vdel="${c.id}">Disconnect</button></td></tr>`).join("")}</tbody></table></div>`
        : `<p class="muted" style="margin:0">Add the Delivrie integration from Vercel to set <code>DELIVRIE_API_KEY</code> on your projects automatically. <a class="link" href="/docs/vercel">How it works</a></p>`;
      vbox.insertAdjacentHTML("beforeend", `<a class="btn btn-vercel btn-sm" style="margin-top:12px" href="${VERCEL_INSTALL}" target="_blank" rel="noopener">${brandIcon("vercel", 12)} ${v.data.length ? "Add more projects in Vercel" : "Add to Vercel"}</a>`);
    } catch (e) { vbox.innerHTML = `<p class="dim">${esc((e as Error).message)}</p>`; }
  };
  on(body, "click", "[data-vdel]", async (_e, b) => {
    if (!(await confirmModal({ title: "Disconnect Vercel", desc: "Delivrie deletes the integration’s API key and removes DELIVRIE_API_KEY from those Vercel projects. Their next deploys can’t send email until you add a key again.", confirm: "Disconnect" }))) return;
    try { await api("DELETE", `/dashboard/vercel/${b.dataset.vdel}`); toast("Vercel disconnected"); drawVercel(); } catch (e) { errToast(e); }
  });
  drawVercel();
}
const VERCEL_INSTALL = "https://vercel.com/integrations/delivrie/new";
const APPS = [
  ["Claude Code, Cursor, Codex", "A plugin with Delivrie’s MCP server and skills for adding email to your app.", "/docs/agent-plugins", "terminal"],
  ["Zapier", "Send email and sync contacts from 7,000+ apps; trigger Zaps on deliveries and replies.", "/docs/zapier", "zap"],
  ["n8n", "Community nodes for sending, contacts, the Inbox, and an event trigger.", "/docs/n8n", "split"],
  ["Auth0", "Send Auth0’s sign-up, reset and MFA emails through Delivrie.", "/docs/auth0", "shield"],
  ["Vercel", "Sets DELIVRIE_API_KEY on your Vercel projects.", "/docs/vercel", "vercel"],
];

async function documents(body) {
  const docs = [["Data Processing Agreement", "GDPR-ready DPA covering how we process personal data on your behalf."], ["Subprocessors", "Amazon Web Services (email delivery, us/eu regions), Supabase (database and auth), Vercel (dashboard hosting)."], ["Security overview", "Encryption in transit and at rest, access controls, and incident response."], ["SOC 2 report", "Not yet available."]];
  body.innerHTML = `<p class="muted" style="margin-bottom:14px">Compliance documents for your security and legal reviews.</p><div class="table-wrap"><table class="t"><tbody>${docs.map(([n, d], i) => `<tr><td><div style="font-weight:500">${n}</div><div class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">${d}</div></td><td class="r">${i === 1 ? "" : i === 3 ? badge("Unavailable", "gray") : `<a class="btn btn-secondary btn-sm" href="/help?contact=1&subject=${encodeURIComponent("Request: " + n)}">Request</a>`}</td></tr>`).join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------ unsubscribe page editor
export const PAGE_DEFAULT = { heading: "Manage your subscription", message: "Choose which emails you’d like to get from us.", button: "#111111", background: "#f5f5f5", card: "#ffffff", text: "#111111", show_topics: true, show_logo: true, confirm: "You’ve been unsubscribed." };
export function unsubPreview(team, p, topics, email = "ada@example.com") {
  return `<div style="background:${esc(p.background)};padding:40px 16px;min-height:100%;font-family:-apple-system,Segoe UI,Inter,sans-serif;color:${esc(p.text)}"><div style="max-width:440px;margin:0 auto;background:${esc(p.card)};border-radius:14px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,.08)">
    ${p.show_logo ? `<div style="display:flex;align-items:center;gap:10px;margin-bottom:18px">${team.avatar_url ? `<img src="${esc(team.avatar_url)}" style="width:32px;height:32px;border-radius:8px;object-fit:cover">` : `<div style="width:32px;height:32px;border-radius:8px;background:${esc(p.button)};color:#fff;display:grid;place-items:center;font-weight:600">${esc((team.name || "?")[0])}</div>`}<b>${esc(team.name)}</b></div>` : ""}
    <h2 style="margin:0 0 6px;font-size:20px">${esc(p.heading)}</h2><p style="margin:0 0 18px;opacity:.7;font-size:max(14px, var(--fs-min, 0px))">${esc(p.message)}<br><span style="opacity:.8">${esc(email)}</span></p>
    ${p.show_topics && topics.length ? topics.map((t) => `<label style="display:flex;gap:10px;padding:10px 0;border-top:1px solid rgba(0,0,0,.08);font-size:max(14px, var(--fs-min, 0px))"><input type="checkbox" checked data-topic="${t.id}"><span><b style="font-weight:500">${esc(t.name)}</b>${t.description ? `<br><span style="opacity:.6;font-size:calc(12.5px + var(--fs-up, 0px))">${esc(t.description)}</span>` : ""}</span></label>`).join("") : ""}
    <label style="display:flex;gap:10px;padding:10px 0;border-top:1px solid rgba(0,0,0,.08);font-size:max(14px, var(--fs-min, 0px))"><input type="checkbox" data-all> Unsubscribe from all emails</label>
    <button data-save style="margin-top:14px;width:100%;height:40px;border:0;border-radius:8px;background:${esc(p.button)};color:#fff;font-weight:600;font-size:max(14px, var(--fs-min, 0px));cursor:pointer">Save preferences</button></div>
    <p style="text-align:center;font-size:calc(12px + var(--fs-up, 0px));opacity:.5;margin-top:16px">Powered by Delivrie</p></div>`;
}
export async function unsubscribeEditor(ctx) {
  const [{ data: t }, { data: topics }] = await Promise.all([sb.from("teams").select("id,name,avatar_url,unsubscribe_page").eq("id", T()).single(), sb.from("topics").select("id,name,description").eq("team_id", T()).eq("visibility", "public")]);
  const p = { ...PAGE_DEFAULT, ...(t.unsubscribe_page || {}) };
  document.title = "Unsubscribe page · Delivrie";
  const root = ctx.root;
  const field = (k, label, type = "text") => `<div class="insp-row"><span>${label}</span>${type === "color" ? `<div class="input-wrap"><input class="input mono" data-k="${k}" value="${esc(p[k])}" style="padding-right:30px"><span class="trail" style="right:9px"><span class="swatch" style="background:${esc(p[k])}"></span></span></div>` : type === "toggle" ? `<input type="checkbox" class="toggle" data-k="${k}" ${p[k] ? "checked" : ""}>` : `<input class="input" data-k="${k}" value="${esc(p[k])}">`}</div>`;
  root.innerHTML = `<div class="editor-shell"><div class="editor-top"><a class="ibtn" href="/settings">${icon("arrow-left", 15)}</a><span class="dim">Settings</span><span class="dim">/</span><span>Unsubscribe page</span><span class="grow"></span><button class="btn btn-ghost btn-sm" data-reset>Reset</button><button class="btn btn-primary btn-sm" data-save ${isAdmin() ? "" : "disabled title='Admins only'"}>Save</button></div>
    <div class="editor-main"><div class="editor-canvas" data-prev style="background:#1c1a1b"></div><aside class="inspector">
      <div class="insp-sec"><h4>Content</h4>${field("heading", "Heading")}${field("message", "Message")}${field("confirm", "Confirmation")}${field("show_logo", "Show logo", "toggle")}${field("show_topics", "Show topics", "toggle")}</div>
      <div class="insp-sec"><h4>Colors</h4>${field("background", "Background", "color")}${field("card", "Card", "color")}${field("text", "Text", "color")}${field("button", "Button", "color")}</div>
      <div class="insp-sec"><p class="hint">Every broadcast footer links here. Topics come from <a class="link" href="/contacts/topics">Audience → Topics</a>; only public topics are shown.</p></div></aside></div></div>`;
  const draw = () => { root.querySelector("[data-prev]").innerHTML = unsubPreview(t, p, topics || []); };
  root.querySelector(".inspector").addEventListener("input", (e) => { const k = e.target.dataset.k; if (!k) return; p[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; const sw = e.target.parentElement.querySelector(".swatch"); if (sw) sw.style.background = e.target.value; draw(); });
  root.querySelector("[data-reset]").onclick = () => { Object.assign(p, PAGE_DEFAULT); ctx.root.querySelectorAll("[data-k]").forEach((i) => { if (i.type === "checkbox") i.checked = !!p[i.dataset.k]; else i.value = p[i.dataset.k]; }); draw(); };
  root.querySelector("[data-save]").onclick = async () => { const { error } = await sb.from("teams").update({ unsubscribe_page: p }).eq("id", T()); if (error) return errToast(error); toast("Unsubscribe page saved"); };
  draw();
}

// ------------------------------------------------------------ profile
export async function profile(ctx) {
  ctx.crumb("users", "Profile");
  const root = ctx.root;
  const u = state.user;
  const [{ data: prof }, { data: factors }, ids, mfaInfo] = await Promise.all([sb.from("profiles").select("*").eq("id", u.id).single(), sb.auth.mfa.listFactors(), sb.auth.getUserIdentities().catch(() => ({ data: null })), api("GET", "/account/mfa").catch(() => null)]);
  const totp = (factors?.totp || []).filter((f) => f.status === "verified");
  const identities = ids?.data?.identities || u.identities || [];
  const has = (p) => identities.some((i) => i.provider === p);
  root.innerHTML = `<div class="page narrow"><div class="page-head"><h1>Profile</h1></div>
    <div class="card card-pad"><div class="row-flex" style="gap:14px;margin-bottom:16px"><span class="avatar" style="width:44px;height:44px;font-size:16px">${esc(initials(prof?.full_name || u.email))}</span><div><div style="font-weight:500">${esc(prof?.full_name || "Add your name")}</div><div class="muted">${esc(u.email)}</div></div></div>
      <div class="field"><label>Full name</label><div class="row-flex"><input class="input" data-fname value="${esc(prof?.full_name || "")}" placeholder="Ada Lovelace"><button class="btn btn-secondary" data-savename>Save</button></div></div>
      <div class="field" style="margin-top:12px"><label>Email</label><div class="row-flex"><input class="input" data-email value="${esc(u.email)}"><button class="btn btn-secondary" data-saveemail>Change</button></div>${u.new_email ? `<span class="hint">Waiting for you to confirm ${esc(u.new_email)}.</span>` : `<span class="hint">We’ll send a confirmation link to the new address.</span>`}</div></div>
    <h3 class="section-title">Password</h3><div class="card card-pad"><div class="row-flex"><div class="grow muted">${has("email") ? "Change the password you use to log in." : "Set a password so you can also log in with email."}</div><button class="btn btn-secondary" data-pw>${has("email") ? "Change password" : "Set password"}</button></div></div>
    <h3 class="section-title">Two-factor authentication</h3><div class="card">${totp.length ? `${totp.map((f, i) => `<div class="row-flex" style="padding:14px 16px;${i ? "border-top:1px solid var(--border)" : ""}">${icon("shield", 15)}<div class="grow"><div style="font-weight:500">Authenticator app${totp.length > 1 ? ` ${i + 1}` : ""}</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Added ${fmtDate(f.created_at)}</div></div>${badge("On", "green")}<button class="btn btn-ghost btn-sm" data-mfaoff="${f.id}" style="color:var(--red)">Remove</button></div>`).join("")}
      <div class="row-flex" style="padding:14px 16px;border-top:1px solid var(--border)">${icon("key", 15)}<div class="grow"><div style="font-weight:500">Recovery codes</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">${mfaInfo ? `${mfaInfo.recovery_codes_left} of 10 left. Each one signs you in once if you lose your phone.` : "Sign in with a code if you lose your phone."}</div></div><button class="btn btn-secondary btn-sm" data-newcodes>${mfaInfo?.recovery_codes_left ? "Make new codes" : "Make codes"}</button></div>
      ${mfaInfo?.reset ? `<div class="row-flex" style="padding:14px 16px;border-top:1px solid var(--border);background:rgba(229,72,77,.06)">${icon("alert", 15)}<div class="grow"><div style="font-weight:500">Two-factor reset ${mfaInfo.reset.status === "pending" ? `on ${fmtDateTime(mfaInfo.reset.effective_at)}` : "waiting for email confirmation"}</div><div class="muted" style="font-size:calc(12.5px + var(--fs-up, 0px))">Someone asked to remove two-factor because the authenticator was lost. If that wasn’t you, cancel it and change your password.</div></div><button class="btn btn-secondary btn-sm" data-cancelreset>Cancel reset</button></div>` : ""}
      <div class="row-flex" style="padding:14px 16px;border-top:1px solid var(--border)"><div class="grow muted">Add a second authenticator (another phone or your password manager), so losing one device doesn’t lock you out.</div><button class="btn btn-ghost btn-sm" data-mfa>Add authenticator</button></div>` : `<div class="row-flex card-pad"><div class="grow muted">Protect your account with a code from an authenticator app like 1Password, Authy or Google Authenticator.</div><button class="btn btn-secondary" data-mfa>Enable</button></div>`}</div>
    <h3 class="section-title">Connected accounts</h3><div class="card">${[["google", "Google"], ["github", "GitHub"]].map(([p, l], i) => `<div class="row-flex" style="padding:14px 16px;${i ? "border-top:1px solid var(--border)" : ""}">${brandIcon(p, 18)}<span class="grow">${l}</span>${has(p) ? `${badge("Connected", "green")}${identities.length > 1 ? `<button class="btn btn-ghost btn-sm" data-unlink="${p}">Disconnect</button>` : ""}` : `<button class="btn btn-secondary btn-sm" data-link="${p}">Connect</button>`}</div>`).join("")}</div>
    <h3 class="section-title">Teams</h3><div class="card">${state.teams.map((t, i) => `<div class="row-flex" style="padding:12px 16px;${i ? "border-top:1px solid var(--border)" : ""}"><span class="avatar sq yellow" style="width:24px;height:24px;font-size:calc(11px + var(--fs-up, 0px))">${esc(initials(t.name))}</span><span class="grow">${esc(t.name)}</span><span class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">${esc(t.role)}</span>${t.id === state.team.id ? badge("Current", "gray") : `<button class="btn btn-ghost btn-sm" data-switch="${t.id}">Switch</button>`}</div>`).join("")}</div>
    <h3 class="section-title" style="color:var(--red)">Delete account</h3><div class="card card-pad row-flex" style="border-color:rgba(229,72,77,.35)"><div class="grow muted">Permanently delete your account. Teams where you’re the only member must be deleted first.</div><button class="btn btn-danger" data-delacct>Delete account</button></div></div>`;
  const reload = () => ctx.navigate("/profile", { replace: true });
  on(root, "click", "[data-savename]", async () => { const v = root.querySelector("[data-fname]").value.trim(); const { error } = await sb.from("profiles").update({ full_name: v || null }).eq("id", u.id); if (error) return errToast(error); await sb.auth.updateUser({ data: { full_name: v } }); toast("Name saved"); reload(); });
  on(root, "click", "[data-saveemail]", async () => {
    const v = root.querySelector("[data-email]").value.trim().toLowerCase(); if (v === u.email) return; if (!EMAIL_RE.test(v)) return toast("Enter a valid email", "err");
    const { error } = await sb.auth.updateUser({ email: v }); if (error) return errToast(error);
    formModal({ title: "Confirm your new email", fields: [{ name: "next", label: `Code sent to ${v}`, placeholder: "12345678" }, { name: "current", label: `Code sent to ${u.email} (if you got one)`, placeholder: "Optional" }], submit: "Confirm change", validate: (f) => /^\d{6,10}$/.test(f.next.trim()),
      async onSubmit(f) {
        const a = await sb.auth.verifyOtp({ email: v, token: f.next.trim(), type: "email_change" }); if (a.error) throw new Error("The code for " + v + " didn’t work.");
        if (f.current.trim()) { const b = await sb.auth.verifyOtp({ email: u.email, token: f.current.trim(), type: "email_change" }); if (b.error) throw new Error("The code for " + u.email + " didn’t work."); }
        const { data } = await sb.auth.getUser(); state.user = data.user;
        toast(data.user?.email === v ? "Email address updated" : "Almost done. Enter the code sent to your current address too.", data.user?.email === v ? "ok" : "info", 6000); reload();
      } });
  });
  on(root, "click", "[data-pw]", () => formModal({ title: "Change password", fields: [{ name: "pw", label: "New password", type: "password", autocomplete: "new-password", hint: "At least 10 characters." }, { name: "pw2", label: "Confirm password", type: "password", autocomplete: "new-password" }], submit: "Save password", validate: (v) => v.pw.length >= 10 && v.pw === v.pw2, async onSubmit(v) { const { error } = await sb.auth.updateUser({ password: v.pw }); if (error) throw error; toast("Password updated"); api("POST", "/account/password-changed").catch(() => {}); } }));
  // Supabase returns the QR code as "data:image/svg+xml;utf-8,<svg …>" with raw quotes and spaces, which break an
  // <img src>; re-encode the SVG so the attribute holds it whole.
  const qrSrc = (q: string) => { const i = q.indexOf(","); const head = q.slice(0, i), svg = q.slice(i + 1); return /;base64$/i.test(head) || !svg.trim().startsWith("<") ? q : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; };
  on(root, "click", "[data-mfa]", async () => {
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator " + Date.now().toString(36) });
    if (error) return errToast(error);
    modal({ title: "Set up two-factor", dismissable: false, body: `<p class="desc">Scan this QR code with your authenticator app, then enter the 6-digit code.</p><div style="display:grid;place-items:center;background:#fff;border-radius:10px;padding:14px;width:200px;margin:0 auto"><img src="${esc(qrSrc(data.totp.qr_code))}" width="172" height="172" alt="QR code"></div><div class="hint" style="text-align:center">Can’t scan? Enter this key: <button class="mono" data-copy="${esc(data.totp.secret)}" style="color:var(--fg)">${esc(data.totp.secret)}</button></div><div class="field"><label>Code</label><input class="input mono" inputmode="numeric" maxlength="6" data-code placeholder="123456" style="letter-spacing:.3em;text-align:center;font-size:16px"></div>`,
      foot: `<button class="btn btn-ghost" data-x2>Cancel</button><button class="btn btn-primary" data-ok>Verify</button>`,
      onMount(m, close) {
        m.querySelector("[data-x2]").onclick = async () => { await sb.auth.mfa.unenroll({ factorId: data.id }); close(); };
        const ok = async () => { const code = m.querySelector("[data-code]").value.trim(); if (!/^\d{6}$/.test(code)) return toast("Enter the 6-digit code", "err"); const { error: e } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code }); if (e) return toast("That code didn’t work — try the next one", "err"); close(); const first = !totp.length; toast(first ? "Two-factor is on" : "Authenticator added"); if (first) await makeCodes(true); if (location.search.includes("mfa=required")) { location.href = "/emails"; return; } reload(); };
        m.querySelector("[data-ok]").onclick = ok; m.querySelector("[data-code]").addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
      } });
  });
  // Recovery codes: shown once, right after two-factor goes on (and when someone makes a new set).
  async function makeCodes(first = false) {
    let codes: string[];
    try { ({ codes } = await api("POST", "/account/mfa/recovery-codes")); }
    catch (e) { if ((e as Error)?.name === "reauthentication_needed") return toast("Sign out and back in with your authenticator code, then make new codes.", "err", 6000); return errToast(e); }
    const text = `Delivrie recovery codes for ${u.email}\nEach code works once. Keep them somewhere safe, like your password manager.\n\n${codes.join("\n")}\n`;
    await new Promise<void>((done) => modal({ title: first ? "Save your recovery codes" : "Your new recovery codes", dismissable: false,
      body: `<p class="desc">If you lose your phone, sign in with your password and one of these codes. Each works once. ${first ? "" : "Your old codes no longer work. "}You won’t see them again, so save them now, for example in your password manager.</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;padding:14px 16px;border:1px solid var(--border);border-radius:10px;font-family:var(--mono);font-size:calc(14px + var(--fs-up, 0px));margin:12px 0">${codes.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
        <div class="row-flex" style="gap:8px"><button class="btn btn-secondary btn-sm" data-copycodes>${icon("copy", 13)} Copy</button><button class="btn btn-secondary btn-sm" data-dl>${icon("download", 13)} Download</button></div>
        <label class="row-flex" style="margin-top:14px;gap:8px"><input type="checkbox" data-saved> I saved my recovery codes</label>`,
      foot: `<button class="btn btn-primary" data-done disabled>Done</button>`,
      onMount(m, close) {
        m.querySelector("[data-copycodes]").onclick = () => copyText(codes.join("\n"), "Codes copied");
        m.querySelector("[data-dl]").onclick = () => download("delivrie-recovery-codes.txt", text, "text/plain");
        const doneBtn = m.querySelector("[data-done]"), box = m.querySelector("[data-saved]");
        box.onchange = () => { doneBtn.disabled = !box.checked; };
        doneBtn.onclick = () => { close(); done(); };
      } }));
  }
  on(root, "click", "[data-newcodes]", async () => {
    if (mfaInfo?.recovery_codes_left && !(await confirmModal({ title: "Make new recovery codes", desc: "Your current codes will stop working.", confirm: "Make new codes" }))) return;
    await makeCodes(); reload();
  });
  on(root, "click", "[data-cancelreset]", async () => {
    try { await api("POST", "/account/mfa/reset/cancel"); toast("Reset cancelled. Two-factor stays on."); reload(); }
    catch (e) { if ((e as Error)?.name === "reauthentication_needed") return toast("Sign out and back in with your authenticator code, then cancel the reset.", "err", 6000); errToast(e); }
  });
  on(root, "click", "[data-mfaoff]", async (_e, b) => { if (!(await confirmModal({ title: "Remove two-factor", desc: "You’ll only need your password to log in.", confirm: "Remove" }))) return; const { error } = await sb.auth.mfa.unenroll({ factorId: b.dataset.mfaoff }); if (error) return errToast(error.message.includes("AAL2") ? new Error("Log out and back in with your code first, then try again.") : error); toast("Two-factor removed"); reload(); });
  on(root, "click", "[data-link]", async (_e, b) => { const { error } = await sb.auth.linkIdentity({ provider: b.dataset.link, options: { redirectTo: `${location.origin}/profile` } }); const name = b.dataset.link === "google" ? "Google" : "GitHub"; if (error) errToast(/manual linking/i.test(error.message) ? new Error(`Connecting ${name} to an existing login isn’t turned on yet.`) : error.message.includes("disabled") || error.message.includes("not enabled") ? new Error(`${name} sign-in isn’t enabled on this workspace yet.`) : error); });
  on(root, "click", "[data-unlink]", async (_e, b) => { const idn = identities.find((i) => i.provider === b.dataset.unlink); const { error } = await sb.auth.unlinkIdentity(idn); if (error) return errToast(error); toast("Disconnected"); reload(); });
  on(root, "click", "[data-switch]", (_e, b) => { setTeam(b.dataset.switch); location.href = "/emails"; });
  on(root, "click", "[data-delacct]", async () => {
    if (!(await confirmModal({ title: "Delete account", desc: "This permanently deletes your login. It can’t be undone.", confirm: "Delete account", typed: "DELETE" }))) return;
    try { await api("DELETE", "/account"); await sb.auth.signOut(); location.href = "/login?deleted=1"; }
    catch (e) {
      // The API asks for a fresh sign-in (and two-factor, if it's on) before deleting: sign in again, come back here.
      if ((e as Error)?.name !== "reauthentication_needed") return errToast(e);
      if (!(await confirmModal({ title: "Sign in again", desc: "For your security, sign in again before deleting your account. You’ll come back here, and then have 15 minutes to delete it.", confirm: "Sign in again" }))) return;
      await sb.auth.signOut();
      location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    }
  });
}
