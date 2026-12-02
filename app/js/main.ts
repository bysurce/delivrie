import { sb, state, loadSession, loadTeams, setTeam, api } from "./lib/sb.js";
import { $, $$, esc, icon, menu, popover, toast, errToast, initials, on, modal } from "./lib/ui.js";
import { MARK } from "./lib/icons.js";
import { applyTheme } from "./lib/theme.js";
import { intentFrom, rememberNext, nextAfterAuth } from "./lib/intent.js";
applyTheme();

// ---------------------------------------------------------------- routes
// [pattern, module, export, kind]  kind: public | auth (signed in, no team needed) | app (shell) | full (signed in, team, no shell)
const ROUTES = [
  ["/login", "auth", "login", "public"], ["/signup", "auth", "signup", "public"], ["/reset", "auth", "reset", "public"], ["/reset/new", "auth", "resetNew", "public"],
  ["/confirm", "auth", "confirm", "public"], ["/verify", "auth", "verify", "public"], ["/mfa", "auth", "mfa", "public"],
  ["/new-team", "auth", "newTeam", "auth"], ["/invite/:token", "auth", "invite", "public"],
  ["/unsubscribe", "public", "unsubscribe", "public"], ["/share/:token", "public", "share", "public"], ["/docs", "docs", "default", "public"], ["/docs/:a", "docs", "default", "public"], ["/docs/:a/:b", "docs", "default", "public"],
  ["/onboarding", "onboarding", "default", "app"],
  ["/emails", "emails", "list", "app"], ["/inbox", "inbox", "default", "app"], ["/inbox/:id", "inbox", "default", "app"], ["/emails/:id", "emails", "detail", "app"],
  ["/automations", "automations", "list", "app"], ["/automations/:id", "automations", "editor", "app"], ["/automations/:id/runs", "automations", "runs", "app"], ["/events", "events", "list", "app"], ["/events/:name", "events", "detail", "app"],
  ["/broadcasts", "broadcasts", "list", "app"], ["/broadcasts/:id", "broadcasts", "report", "app"], ["/broadcasts/:id/edit", "broadcast-edit", "default", "full"], ["/broadcasts/:id/scheduled", "broadcasts", "scheduled", "full"],
  ["/templates", "templates", "gallery", "app"], ["/templates/:id", "templates", "editor", "full"],
  ["/contacts", "audience", "contacts", "app"], ["/contacts/import", "audience", "importCsv", "app"], ["/contacts/properties", "audience", "properties", "app"], ["/contacts/topics", "audience", "topics", "app"],
  ["/segments", "audience", "segments", "app"], ["/segments/:id", "audience", "segment", "app"],
  ["/metrics", "insights", "metrics", "app"], ["/logs", "insights", "logs", "app"], ["/logs/:id", "insights", "log", "app"], ["/ai-activity", "audit", "aiActivity", "app"],
  ["/domains", "domains", "list", "app"], ["/domains/new", "domains", "add", "app"], ["/domains/:id", "domains", "detail", "app"], ["/domains/:id/receiving", "receiving", "setup", "app"],
  ["/api-keys", "keys", "apiKeys", "app"], ["/webhooks", "keys", "webhooks", "app"], ["/suppressions", "suppressions", "default", "app"], ["/webhooks/:id", "keys", "webhook", "app"],
  ["/billing", "billing", "default", "app"], ["/billing/:tab", "billing", "default", "app"],
  ["/settings/unsubscribe-page", "settings", "unsubscribeEditor", "full"], ["/settings", "settings", "default", "app"], ["/settings/:tab", "settings", "default", "app"],
  ["/oauth/authorize", "security", "authorize", "full"], ["/integrations/vercel", "integrations", "vercel", "full"], ["/profile", "settings", "profile", "app"], ["/help", "help", "help", "app"],
  ["/admin", "admin", "default", "auth"], ["/admin/:tab", "admin", "default", "auth"],
].map(([p, mod, exp, kind]) => {
  const keys = [];
  const re = new RegExp("^" + p.replace(/:([a-z]+)/g, (_m, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  return { p, re, keys, mod, exp, kind };
});
const modules = {};
const load = (m) => (modules[m] ||= import(`./pages/${m}.js`));

export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search && !replace) return render();
  history[replace ? "replaceState" : "pushState"]({}, "", path);
  render();
}
window.addEventListener("popstate", () => render());
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download") || a.dataset.native !== undefined || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const href = a.getAttribute("href");
  if (!href.startsWith("/") || href.startsWith("/api/") || href.startsWith("//")) return;
  if (href.startsWith("/#") || href === "/") return;
  e.preventDefault();
  navigate(href);
});

// ---------------------------------------------------------------- shell
/** What every page module's render function receives. */
export interface PageContext {
  params: any; query: Record<string, string>; path: string;
  navigate: (path: string, opts?: { replace?: boolean }) => Promise<void>;
  crumb: (...args: any[]) => any; crumbs: (...args: any[]) => any;
  /** Where the page draws itself. */
  root?: HTMLElement;
}

function teamAvatar(t, cls = "") {
  return t?.avatar_url ? `<span class="avatar sq ${cls}"><img src="${esc(t.avatar_url)}" alt=""></span>` : `<span class="avatar sq yellow ${cls}">${esc((t?.name || "?")[0].toUpperCase())}</span>`;
}
// Setup checklist in the sidebar until the team has a key, a first email and a verified domain.
let setupBusy = false;
async function setupCard() {
  const box = $("[data-setup]"); if (!box || !state.team || setupBusy) return;
  const doneKey = `dlv_setup_done_${state.team.id}`;
  try { if (localStorage.getItem(doneKey)) { box.innerHTML = ""; return; } } catch {}
  setupBusy = true;
  try {
    const [keys, emails, doms] = await Promise.all([api("GET", "/api-keys"), api("GET", "/emails?limit=1"), api("GET", "/domains")]);
    const steps = [["API key", (keys.data || []).length > 0], ["First email", (emails.data || []).length > 0], ["Verified domain", (doms.data || []).some((d) => d.status === "verified")]];
    const done = steps.filter((x) => x[1]).length;
    if (done === steps.length) { try { localStorage.setItem(doneKey, "1"); } catch {} box.innerHTML = ""; return; }
    box.innerHTML = `<a class="setup-card" href="/onboarding"><span class="row"><b>Get started</b><span class="n">${done} of ${steps.length}</span></span><span class="bar"><i style="width:${Math.round(done / steps.length * 100)}%"></i></span><span class="next">Next: ${esc(steps.find((x) => !x[1])[0])}</span></a>`;
  } catch { box.innerHTML = ""; } finally { setupBusy = false; }
}

// ---------------------------------------------------------------- the dashboard shell (Figma: every app page, e.g. Emails 1.1 · All emails)
// An icon rail on the left (one icon per section), a panel with that section's pages and filters, and the page itself.
interface PanelItem { label: string; icon: string; href: string; count?: string; chevron?: boolean; dot?: string }
interface Section { id: string; label: string; icon: string; paths: RegExp; action?: { icon: string; href: string; title: string }; groups: [string, PanelItem[]][] }
const SECTIONS: Section[] = [
  { id: "emails", label: "Emails", icon: "mail", paths: /^\/(emails|onboarding)(\/|$)/, action: { icon: "send", href: "/docs/send-email", title: "Send an email" }, groups: [
    ["Statuses", [{ label: "All emails", icon: "mail", href: "/emails", count: "emails" }, { label: "Delivered", icon: "check-circle", href: "/emails?status=delivered" }, { label: "Opened", icon: "eye", href: "/emails?status=opened" }, { label: "Held for approval", icon: "pause", href: "/emails?status=held", count: "held" }, { label: "Bounced", icon: "x-circle", href: "/emails?status=bounced" }, { label: "Suppressed", icon: "x-circle", href: "/emails?status=suppressed" }]],
    ["Quick Filters", [{ label: "API keys", icon: "key", href: "/api-keys", chevron: true }, { label: "Domains", icon: "globe", href: "/domains", chevron: true }, { label: "Suppressions", icon: "shield", href: "/suppressions", chevron: true }]],
    ["More", [{ label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }, { label: "Receiving", icon: "inbox", href: "/emails?tab=receiving" }, { label: "Analytics", icon: "chart", href: "/metrics" }]]] },
  { id: "inbox", label: "Inbox", icon: "inbox", paths: /^\/inbox(\/|$)/, groups: [
    ["Inbox", [{ label: "All messages", icon: "inbox", href: "/inbox" }, { label: "Needs reply", icon: "reply", href: "/inbox?folder=needs" }, { label: "Assigned to me", icon: "users", href: "/inbox?folder=mine" }]],
    ["Views", [{ label: "Drafts", icon: "edit", href: "/inbox?folder=drafts" }, { label: "Spam", icon: "alert", href: "/inbox?folder=spam" }, { label: "Archived", icon: "archive", href: "/inbox?folder=archived" }]]] },
  { id: "broadcasts", label: "Broadcasts", icon: "send", paths: /^\/broadcasts(\/|$)/, action: { icon: "plus", href: "/broadcasts?new=1", title: "New broadcast" }, groups: [
    ["Status", [{ label: "All broadcasts", icon: "send", href: "/broadcasts" }, { label: "Drafts", icon: "edit", href: "/broadcasts?status=draft" }, { label: "Scheduled", icon: "clock", href: "/broadcasts?status=scheduled" }, { label: "Sent", icon: "check-circle", href: "/broadcasts?status=sent" }]],
    ["Audience", [{ label: "Segments", icon: "layers", href: "/segments", chevron: true }, { label: "Topics", icon: "tag", href: "/contacts/topics", chevron: true }]],
    ["More", [{ label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }, { label: "Analytics", icon: "chart", href: "/metrics" }]]] },
  { id: "templates", label: "Templates", icon: "template", paths: /^\/templates(\/|$)/, action: { icon: "plus", href: "/templates?new=1", title: "Create template" }, groups: [
    ["Templates", [{ label: "All templates", icon: "template", href: "/templates" }]],
    ["More", [{ label: "Brand kit", icon: "layers", href: "/settings/brand" }, { label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }]]] },
  { id: "automations", label: "Automations", icon: "split", paths: /^\/(automations|events)(\/|$)/, action: { icon: "plus", href: "/automations?new=1", title: "New automation" }, groups: [
    ["Views", [{ label: "All automations", icon: "zap", href: "/automations" }]],
    ["More", [{ label: "Events", icon: "code", href: "/events" }, { label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }]]] },
  { id: "audience", label: "Audience", icon: "users", paths: /^\/(contacts|segments|suppressions)(\/|$)/, action: { icon: "plus", href: "/contacts?add=1", title: "Add contact" }, groups: [
    ["Audience", [{ label: "Contacts", icon: "users", href: "/contacts", count: "contacts" }, { label: "Segments", icon: "layers", href: "/segments" }, { label: "Topics", icon: "tag", href: "/contacts/topics" }, { label: "Properties", icon: "list", href: "/contacts/properties" }]],
    ["Deliverability", [{ label: "Suppressions", icon: "x", href: "/suppressions" }, { label: "Imports", icon: "upload", href: "/contacts/import" }]],
    ["More", [{ label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }]]] },
  { id: "insights", label: "Insights", icon: "chart", paths: /^\/(metrics|logs|ai-activity)(\/|$)/, groups: [
    ["Reports", [{ label: "Overview", icon: "chart", href: "/metrics" }, { label: "Logs", icon: "list", href: "/logs" }]],
    ["More", [{ label: "AI activity", icon: "sparkle", href: "/ai-activity" }]]] },
  { id: "domains", label: "Domains", icon: "globe", paths: /^\/domains(\/|$)/, action: { icon: "plus", href: "/domains/new", title: "Add domain" }, groups: [
    ["Domains", [{ label: "All domains", icon: "globe", href: "/domains", count: "domains" }]],
    ["More", [{ label: "Dedicated IPs", icon: "inbox", href: "/settings/dedicated-ips" }, { label: "AI Tools", icon: "sparkle", href: "/ai-activity", chevron: true }]]] },
  { id: "developers", label: "Developers", icon: "code", paths: /^\/(api-keys|webhooks)(\/|$)/, groups: [
    ["Build", [{ label: "API keys", icon: "key", href: "/api-keys", count: "keys" }, { label: "Webhooks", icon: "code", href: "/webhooks", count: "webhooks" }, { label: "Logs", icon: "list", href: "/logs" }]],
    ["Agents", [{ label: "MCP", icon: "sparkle", href: "/docs/mcp" }, { label: "Connected apps", icon: "layers", href: "/settings/connected-apps" }]],
    ["More", [{ label: "Docs", icon: "book", href: "/docs" }]]] },
];
const SETTINGS: Section = { id: "settings", label: "Settings", icon: "gear", paths: /^\/(settings|billing|profile|help)(\/|$)/, groups: [
  ["Workspace", [{ label: "Team", icon: "users", href: "/settings/team" }, { label: "Billing", icon: "card", href: "/billing" }, { label: "Usage", icon: "chart", href: "/settings/usage" }, { label: "Brand", icon: "layers", href: "/settings/brand" }, { label: "Brand voice", icon: "edit", href: "/settings/brand-voice" }, { label: "SMTP", icon: "mail", href: "/settings/smtp" }, { label: "Integrations", icon: "zap", href: "/settings/integrations" }, { label: "Unsubscribe page", icon: "x-circle", href: "/settings/unsubscribe-page" }, { label: "Documents", icon: "folder", href: "/settings/documents" }]],
  ["Security", [{ label: "Security", icon: "lock", href: "/settings/security" }, { label: "Connected apps", icon: "key", href: "/settings/connected-apps" }, { label: "Audit log", icon: "list", href: "/settings/audit-log" }]],
  ["Account", [{ label: "Profile", icon: "users", href: "/profile" }, { label: "Help", icon: "help", href: "/help" }]]] };
const ALL_SECTIONS = [...SECTIONS, SETTINGS];
const sectionFor = (p) => ALL_SECTIONS.find((s) => s.paths.test(p)) || SECTIONS[0];
// What a panel link counts. Each is one quick request, run once per visit to the section.
const COUNTS: Record<string, () => Promise<number | null>> = {
  emails: async () => (await sb.from("emails").select("id", { count: "estimated", head: true }).eq("team_id", state.team.id)).count ?? null,
  held: async () => (await sb.from("emails").select("id", { count: "exact", head: true }).eq("team_id", state.team.id).eq("status", "held")).count ?? null,
  contacts: async () => (await sb.from("contacts").select("id", { count: "estimated", head: true }).eq("team_id", state.team.id)).count ?? null,
  domains: async () => (await sb.from("domains").select("id", { count: "exact", head: true }).eq("team_id", state.team.id)).count ?? null,
  keys: async () => (await sb.from("api_keys").select("id", { count: "exact", head: true }).eq("team_id", state.team.id)).count ?? null,
  webhooks: async () => (await sb.from("webhooks").select("id", { count: "exact", head: true }).eq("team_id", state.team.id)).count ?? null,
};
const countCache: Record<string, string> = {};
const short = (n) => n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? n.toLocaleString("en-US") : String(n);

function railHtml() {
  const item = (s: Section) => `<a class="rail-i" href="${s.groups[0][1][0].href}" data-rail="${s.id}" aria-label="${s.label}" data-tip="${s.label}">${icon(s.icon, 17)}${s.id === "inbox" ? '<i class="rail-b" data-inbox-badge hidden></i>' : ""}</a>`;
  const me = initials(state.profile?.full_name || state.user?.email || "?");
  return `<nav class="rail" aria-label="Sections">
    <button class="rail-ws" id="ws-btn" aria-label="Team: ${esc(state.team?.name || "")}" data-tip="${esc(state.team?.name || "")}">${state.team?.avatar_url ? `<img src="${esc(state.team.avatar_url)}" alt="">` : esc((state.team?.name || "?")[0].toUpperCase())}</button>
    <span class="rail-gap"></span>${SECTIONS.map(item).join("")}<span class="rail-sp"></span>
    <button class="rail-i" id="nav-search" aria-label="Search" data-tip="Search (⌘K)">${icon("search", 17)}</button>
    <a class="rail-i" href="/settings/team" data-rail="settings" aria-label="Settings" data-tip="Settings">${icon("gear", 17)}</a>
    <button class="rail-ai" id="rail-ai" aria-label="Ask Delivrie" data-tip="Ask Delivrie">${icon("sparkle", 17)}</button>
    <button class="rail-me" id="who-btn" aria-label="Account" data-tip="${esc(state.user?.email || "")}">${esc(me)}</button>
  </nav>`;
}
function panelHtml(s: Section) {
  const cur = location.pathname + location.search;
  const best = s.groups.flatMap((g) => g[1]).filter((i) => { const [p, q] = i.href.split("?"); return (location.pathname === p || location.pathname.startsWith(p + "/")) && (!q || location.search.includes(q)); })
    .sort((a, b) => b.href.length - a.href.length)[0];
  const row = (i: PanelItem) => `<a class="pn-i ${i === best ? "on" : ""}" href="${i.href}"${i.href.startsWith("/docs") ? " data-native" : ""}>${icon(i.icon, 15)}<span class="t">${esc(i.label)}</span>${i.count ? `<span class="n" data-count="${i.count}">${countCache[i.count] ?? ""}</span>` : ""}${i.chevron ? icon("chevron-right", 13, "cv") : ""}</a>`;
  void cur;
  const all = `<nav class="pn-secs" aria-label="Sections">${ALL_SECTIONS.map((x) => `<a href="${x.groups[0][1][0].href}" class="${x.id === s.id ? "on" : ""}" aria-label="${x.label}">${icon(x.icon, 15)}</a>`).join("")}</nav>`;
  return `${all}<div class="pn-h"><b>${esc(s.label)}</b>${s.action ? `<a class="pn-act" href="${s.action.href}" aria-label="${esc(s.action.title)}" title="${esc(s.action.title)}"${s.action.href.startsWith("/docs") ? " data-native" : ""}>${icon(s.action.icon, 13)}</a>` : ""}<button class="pn-col" data-pn-toggle aria-label="Collapse sidebar" data-tip="Collapse sidebar (⌘\\)">${icon("sidebar", 15)}</button></div>
    ${s.groups.map(([g, items]) => `<p class="pn-l">${esc(g)}</p>${items.map(row).join("")}`).join("")}
    <span class="pn-sp"></span><div data-setup></div>`;
}
let panelSection = "";
function drawPanel() {
  const s = sectionFor(location.pathname);
  const el = $("#pn"); if (!el) return;
  el.innerHTML = panelHtml(s);
  $$("[data-rail]").forEach((a) => a.classList.toggle("on", a.dataset.rail === s.id));
  if (panelSection !== s.id) {
    panelSection = s.id;
    for (const k of s.groups.flatMap((g) => g[1]).map((i) => i.count).filter(Boolean)) {
      COUNTS[k]?.().then((n) => { if (n == null) return; countCache[k] = short(n); $$(`[data-count="${k}"]`).forEach((x) => { x.textContent = countCache[k]; }); }).catch(() => {});
    }
  }
}

function shellHtml() {
  return `<div class="shell v2">
    ${railHtml()}
    <div class="main"><section class="panel">
      <aside class="pn" id="pn" aria-label="Section"></aside>
      <div class="pg">
        <button class="pn-open" data-pn-toggle aria-label="Open sidebar" data-tip="Open sidebar (⌘\\)">${icon("sidebar", 15)}</button>
        <header class="topbar"><button class="ibtn mobile-only" id="side-toggle">${icon("sidebar", 15)}</button><div class="crumbs" id="crumbs"></div></header>
        <div class="content" id="content"></div>
      </div>
    </section></div></div>`;
}
const PN_KEY = "dlv.pn.off";
function setPanelOff(off: boolean) {
  document.querySelector(".shell.v2")?.classList.toggle("pn-off", off);
  try { localStorage.setItem(PN_KEY, off ? "1" : "0"); } catch {}
}
function bindShell(root) {
  // Desktop: the section panel collapses to give the page full width, and reopens from the button, ⌘\ or the current rail icon.
  let off = false; try { off = localStorage.getItem(PN_KEY) === "1"; } catch {}
  root.querySelector(".shell.v2")?.classList.toggle("pn-off", off);
  const isOff = () => !!document.querySelector(".shell.v2.pn-off");
  root.addEventListener("click", (e) => {
    const t = (e.target as Element);
    if (t.closest("[data-pn-toggle]")) { e.preventDefault(); setPanelOff(!isOff()); return; }
    const r = t.closest("a.rail-i.on") as HTMLElement | null;
    if (r && isOff() && innerWidth > 900) { setPanelOff(false); }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "\\" && innerWidth > 900) { e.preventDefault(); setPanelOff(!isOff()); }
  });
  root.querySelector("#ws-btn").addEventListener("click", (e) => accountMenu(e.currentTarget));
  root.querySelector("#nav-search").addEventListener("click", () => palette());
  root.querySelector("#who-btn")?.addEventListener("click", (e) => accountMenu(e.currentTarget));
  root.querySelector("#rail-ai")?.addEventListener("click", () => import("./lib/chat.js").then((m) => m.openChat()).catch(() => {}));
  // Phones: the section panel slides in over the page; tap outside, pick a page or press Escape to close it.
  const side = root.querySelector("#pn");
  let scrim = root.querySelector(".side-scrim");
  if (!scrim) { scrim = document.createElement("div"); scrim.className = "side-scrim"; side.after(scrim); }
  const setSide = (open) => { side.classList.toggle("open", open); scrim.classList.toggle("on", open); };
  root.querySelector("#side-toggle").addEventListener("click", () => setSide(!side.classList.contains("open")));
  scrim.addEventListener("click", () => setSide(false));
  side.addEventListener("click", (e) => { if ((e.target as Element).closest<HTMLElement>("a.pn-i")) setSide(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && side.classList.contains("open")) setSide(false); });
}
function markNav() {
  drawPanel();
  $("#pn")?.classList.remove("open");
}
export function crumbs(html) { const c = $("#crumbs"); if (c) c.innerHTML = html; }
export function crumb(ic, label, parent) {
  crumbs(parent ? `${icon(ic, 14)}<a href="${parent[1]}">${esc(parent[0])}</a><span class="sep">${icon("chevron-right", 12)}</span><span class="ellipsis">${esc(label)}</span>` : `${icon(ic, 14)}<span>${esc(label)}</span>`);
  document.title = `${label} · Delivrie`;
}

function accountMenu(anchor) {
  const u = state.user;
  const name = state.profile?.full_name || u.email.split("@")[0];
  menu(anchor, [
    { html: `<span class="row-flex" style="gap:8px"><span class="avatar">${esc(initials(name))}</span><span style="display:flex;flex-direction:column;line-height:1.25"><span>${esc(name)}</span><span class="dim" style="font-size:calc(11.5px + var(--fs-up, 0px))">${esc(u.email)}</span></span></span>`, onClick: () => navigate("/profile") },
    { sep: true },
    { label: "My profile", icon: "users", kbd: "G P", onClick: () => navigate("/profile") },
    { label: "Team settings", icon: "gear", kbd: "G S", onClick: () => navigate("/settings/team") },
    { header: "Teams" },
    ...state.teams.map((t) => ({ html: `<span class="row-flex">${teamAvatar(t)}<span>${esc(t.name)}</span></span>`, checked: t.id === state.team?.id, onClick: () => { setTeam(t.id); navigate("/emails"); render(true); } })),
    { label: "Create team", icon: "plus", onClick: () => createTeamModal() },
    { sep: true },
    { label: "Documentation", icon: "book", onClick: () => navigate("/docs") },
    { label: "Changelog", icon: "zap", onClick: () => navigate("/docs") },
    { label: "Onboarding", icon: "terminal", onClick: () => navigate("/onboarding") },
    ...(state.platformAdmin ? [{ sep: true }, { label: "Admin", icon: "shield", onClick: () => navigate("/admin") }] : []),
    { sep: true },
    { label: "Log out", icon: "logout", kbd: "⇧ Q", onClick: logout },
  ], { width: 250 });
}
export async function logout() { await sb.auth.signOut(); state.team = null; state.teams = []; navigate("/login"); }
export function createTeamModal() {
  import("./lib/ui.js").then(({ formModal }) => formModal({
    title: "Create team", fields: [{ name: "name", label: "Team name", placeholder: "Acme" }], submit: "Create team", validate: (v) => v.name.length > 0,
    async onSubmit(v) { const { data, error } = await sb.rpc("create_team", { team_name: v.name }); if (error) throw error; await loadTeams(); setTeam(data); toast("Team created"); navigate("/onboarding"); render(true); },
  }));
}

function feedback(anchor) {
  popover(anchor, `<div style="padding:12px;display:flex;flex-direction:column;gap:10px"><textarea class="textarea" rows="4" placeholder="Have an idea to improve this page? Tell the Delivrie team."></textarea>
    <div class="row-flex"><span class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">Need help? <a class="link" href="/help">Contact us</a></span><button class="btn btn-primary btn-sm" style="margin-left:auto" data-send>Send</button></div></div>`, {
    align: "right", width: 340,
    onMount(p, close) {
      const ta = p.querySelector("textarea"); ta.focus();
      p.querySelector("[data-send]").addEventListener("click", async () => {
        if (!ta.value.trim()) return;
        try {
          await api("POST", "/account/feedback", { message: ta.value, page: location.pathname, team_id: state.team?.id });
          p.innerHTML = `<div style="padding:22px;text-align:center;display:flex;flex-direction:column;gap:6px;align-items:center"><span style="color:var(--green-2)">${icon("check-circle", 20)}</span><b style="font-weight:500">Your feedback was sent</b><span class="muted">Thanks. We read every note.</span></div>`;
          setTimeout(close, 2200);
        } catch (e) { errToast(e); }
      });
    },
  });
}

function palette() {
  const items = [
    ...ALL_SECTIONS.flatMap((x) => x.groups.flatMap((g) => g[1])).filter((i, n, a) => a.findIndex((y) => y.href === i.href) === n).map((i) => ({ label: i.label, icon: i.icon, href: i.href })),
    { label: "Create broadcast", icon: "plus", href: "/broadcasts?new=1" }, { label: "Add domain", icon: "plus", href: "/domains/new" }, { label: "Create API key", icon: "plus", href: "/api-keys?new=1" },
    { label: "Add contacts", icon: "plus", href: "/contacts?add=1" }, { label: "Import CSV", icon: "upload", href: "/contacts/import" }, { label: "Profile", icon: "users", href: "/profile" },
    { label: "Help", icon: "help", href: "/help" }, { label: "Docs", icon: "book", href: "/docs" }, { label: "Get started", icon: "terminal", href: "/onboarding" },
  ];
  modal({
    body: `<div class="input-wrap"><span class="lead">${icon("search", 14)}</span><input class="input" placeholder="Search pages and actions…" style="height:38px"></div><div data-list style="display:flex;flex-direction:column;gap:1px;max-height:340px;overflow:auto"></div>`,
    onMount(m, close) {
      const inp = m.querySelector("input"), list = m.querySelector("[data-list]");
      let sel = 0, cur = [];
      const draw = () => {
        const q = inp.value.toLowerCase();
        cur = items.filter((i) => i.label.toLowerCase().includes(q));
        sel = Math.min(sel, Math.max(0, cur.length - 1));
        list.innerHTML = cur.map((i, n) => `<button class="nav-item ${n === sel ? "on" : ""}" data-i="${n}">${icon(i.icon, 14)}<span>${esc(i.label)}</span></button>`).join("") || `<div class="dim" style="padding:12px">No results</div>`;
      };
      const go = (n) => { const i = cur[n]; if (i) { close(); navigate(i.href); } };
      inp.addEventListener("input", draw);
      inp.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { sel = Math.min(sel + 1, cur.length - 1); draw(); e.preventDefault(); } if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); } if (e.key === "Enter") go(sel); });
      on(list, "click", "[data-i]", (_e, b) => go(+b.dataset.i));
      draw();
    },
  });
}

// keyboard shortcuts: ⌘K palette, G then key, ⇧Q logout
let gPending = 0;
document.addEventListener("keydown", (e) => {
  if (!state.team || (e.target as Element).closest<HTMLElement>("input,textarea,[contenteditable]")) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); return; }
  if (e.shiftKey && e.key === "Q") { logout(); return; }
  if (e.key.toLowerCase() === "g" && !e.metaKey && !e.ctrlKey) { gPending = Date.now(); return; }
  if (Date.now() - gPending < 1200) {
    const map = { p: "/profile", s: "/settings", $: "/billing", e: "/emails", b: "/broadcasts", t: "/templates", c: "/contacts", d: "/domains", k: "/api-keys", w: "/webhooks", m: "/metrics", l: "/logs" };
    const to = map[e.key.toLowerCase()]; gPending = 0;
    if (to) { e.preventDefault(); navigate(to); }
  }
});

// ---------------------------------------------------------------- render
let shellMounted = false, renderId = 0;
const app = () => document.getElementById("app");

export async function render(forceShell = false) {
  const id = ++renderId;
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const r = ROUTES.find((x) => x.re.test(path));
  const query = Object.fromEntries(new URLSearchParams(location.search));
  if (!r) { location.replace("/"); return; }
  const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(path.match(r.re)[i + 1])]));

  if (r.kind !== "public" || ["/login", "/signup"].includes(path)) {
    await loadSession();
    if (state.user && !state.teams.length) await loadTeams();
    if (state.user && state.platformAdmin === undefined) { state.platformAdmin = false; sb.rpc("platform_role").then(({ data }) => { state.platformRole = data || null; state.platformAdmin = !!data; if (data && data !== "viewer") import("./lib/support-alerts.js").then((m) => m.startSupportAlerts(data)).catch(() => {}); }, () => {}); }
  }
  if (r.kind !== "public" && !state.user) { navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true }); return; }
  // Where to go after signing in (?next=…, or ?plan=pro from the pricing page). Kept through sign-up, the emailed code and team setup.
  if (["/login", "/signup"].includes(path)) rememberNext(intentFrom(query));
  if (["/login", "/signup"].includes(path) && state.user) {
    // a signed-in user with an MFA factor still needs the second step
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") { navigate("/mfa", { replace: true }); return; }
    navigate(nextAfterAuth(), { replace: true }); return;
  }
  if ((r.kind === "app" || r.kind === "full") && !state.team) { rememberNext(location.pathname + location.search); navigate("/new-team", { replace: true }); return; }

  const mod = await load(r.mod);
  if (id !== renderId) return;
  const fn = mod[r.exp];
  const ctx: PageContext = { params, query, navigate, crumb, crumbs, path };
  if (r.kind === "app") {
    if (!shellMounted || forceShell || !$("#content")) { app().innerHTML = shellHtml(); bindShell(app()); shellMounted = true; }
    import("./lib/chat.js").then((m) => m.mountChat()).catch(() => {});
    markNav();
    setupCard();
    const content = $("#content");
    content.innerHTML = "";
    content.scrollTop = 0;
    ctx.root = content;
    await safeRun(fn, ctx, content);
    if (id === renderId) enter(content);
  } else {
    shellMounted = false;
    app().innerHTML = "";
    ctx.root = app();
    await safeRun(fn, ctx, app());
    if (id === renderId) enter(app());
  }
}
// Page entrance: fade/slide the page in, stagger rows and cards, count numbers up.
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function enter(root) {
  if (calm()) return;
  root.classList.remove("enter"); void root.offsetWidth; root.classList.add("enter");
  setTimeout(() => root.classList.remove("enter"), 900);
  countUp(root);
}
export function countUp(root) {
  if (calm()) return;
  root.querySelectorAll(".stat .v, [data-count]").forEach((el) => {
    const target = el.matches("[data-count]") ? el : [...el.childNodes].find((n) => n.nodeType === 1 && /^[\d,.]+%?$/.test(n.textContent.trim())) || (/^[\d,.]+%?$/.test(el.textContent.trim()) ? el : null);
    if (!target || target.dataset.counted) return;
    const raw = target.textContent.trim(), pct = raw.endsWith("%"), dec = (raw.split(".")[1] || "").replace("%", "").length;
    const end = parseFloat(raw.replace(/[,%]/g, ""));
    if (!isFinite(end) || end === 0) return;
    target.dataset.counted = "1";
    const t0 = performance.now(), dur = 700;
    const fmt = (v) => (dec ? v.toFixed(dec) : Math.round(v).toLocaleString("en-US")) + (pct ? "%" : "");
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); target.textContent = fmt(end * e); if (k < 1) requestAnimationFrame(tick); else target.textContent = raw; };
    requestAnimationFrame(tick);
  });
}
async function safeRun(fn, ctx, root) {
  try { await fn(ctx); }
  catch (e) {
    console.error(e);
    // A malformed id in the URL (22P02) or a record that no longer exists (.single() found no row: PGRST116)
    // is a missing page, not a crash: say so instead of showing the database error.
    if (["22P02", "PGRST116"].includes(e?.code || e?.name)) { // must() puts the database code in .name
      const back = "/" + (location.pathname.split("/")[1] || "emails");
      root.innerHTML = `<div class="page narrow"><div class="empty"><div class="head-ico">${icon("search", 16)}</div><h3>Not found</h3><p>This item doesn’t exist, or it was deleted.</p><a class="btn btn-secondary" href="${esc(back)}">Go back</a></div></div>`;
      return;
    }
    root.innerHTML = `<div class="page narrow"><div class="empty"><div class="head-ico">${icon("alert", 16)}</div><h3>Something went wrong</h3><p>${esc(e?.message || e)}</p><button class="btn btn-secondary" onclick="location.reload()">Reload</button></div></div>`;
  }
}

sb.auth.onAuthStateChange((event, session) => {
  state.session = session; state.user = session?.user || null;
  if (event === "PASSWORD_RECOVERY") navigate("/reset/new");
  if (event === "SIGNED_OUT") { state.teams = []; state.team = null; }
});

window.DLV = { MARK };
render();
