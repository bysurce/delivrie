import { sb, state, loadSession, loadTeams, setTeam, api, exitViewAs } from "./lib/sb.js";
import { $, $$, esc, icon, menu, popover, toast, errToast, initials, on, modal } from "./lib/ui.js";
import { MARK } from "./lib/icons.js";
import { applyTheme, themeSwitch } from "./lib/theme.js";
import { intentFrom, rememberNext, nextAfterAuth } from "./lib/intent.js";
applyTheme();

// ---------------------------------------------------------------- routes
// [pattern, module, export, kind]  kind: public | auth (signed in, no team needed) | app (shell) | full (signed in, team, no shell)
const ROUTES = [
  ["/login", "auth", "login", "public"], ["/signup", "auth", "signup", "public"], ["/reset", "auth", "reset", "public"], ["/reset/new", "auth", "resetNew", "public"],
  ["/confirm", "auth", "confirm", "public"], ["/verify", "auth", "verify", "public"], ["/mfa", "auth", "mfa", "public"], ["/mfa-reset", "auth", "mfaReset", "public"],
  ["/new-team", "auth", "newTeam", "auth"], ["/workspaces", "auth", "pickTeam", "auth"], ["/welcome", "auth", "welcome", "app"], ["/invite/:token", "auth", "invite", "public"],
  ["/unsubscribe", "public", "unsubscribe", "public"], ["/review", "public", "review", "public"], ["/share/:token", "public", "share", "public"], ["/view", "public", "viewEmail", "public"], ["/wrapped", "wrapped", "landing", "public"], ["/wrapped/:login", "wrapped", "story", "public"], ["/docs", "docs", "default", "public"], ["/docs/:a", "docs", "default", "public"], ["/docs/:a/:b", "docs", "default", "public"],
  ["/onboarding", "onboarding", "default", "app"],
  ["/emails", "emails", "list", "app"], ["/inbox", "inbox", "default", "app"], ["/mailboxes", "mailboxes", "default", "app"], ["/inbox/:id", "inbox", "default", "app"], ["/emails/:id", "emails", "detail", "app"],
  ["/automations", "automations", "list", "app"], ["/automations/:id", "automations", "editor", "app"], ["/automations/:id/runs", "automations", "runs", "app"], ["/events", "events", "list", "app"], ["/events/:name", "events", "detail", "app"],
  ["/broadcasts", "broadcasts", "list", "app"], ["/broadcasts/:id", "broadcasts", "report", "app"], ["/broadcasts/:id/edit", "broadcast-edit", "default", "full"], ["/broadcasts/:id/scheduled", "broadcasts", "scheduled", "full"],
  ["/templates", "templates", "gallery", "app"], ["/templates/headers", "templates", "headers", "app"], ["/templates/:id", "templates", "editor", "app"],
  ["/contacts", "audience", "contacts", "app"], ["/contacts/import", "audience", "importCsv", "app"], ["/contacts/properties", "audience", "properties", "app"], ["/contacts/topics", "audience", "topics", "app"],
  ["/segments", "audience", "segments", "app"], ["/segments/:id", "audience", "segment", "app"],
  ["/metrics", "insights", "metrics", "app"], ["/logs", "insights", "logs", "app"], ["/logs/:id", "insights", "log", "app"], ["/ai-activity", "audit", "aiActivity", "app"],
  ["/domains", "domains", "list", "app"], ["/domains/new", "domains", "add", "app"], ["/domains/:id", "domains", "detail", "app"], ["/domains/:id/receiving", "receiving", "setup", "app"],
  ["/api-keys", "keys", "apiKeys", "app"], ["/mcp", "keys", "mcpPage", "app"], ["/connected-apps", "security", "connectedAppsPage", "app"], ["/webhooks", "keys", "webhooks", "app"], ["/suppressions", "suppressions", "default", "app"], ["/webhooks/:id", "keys", "webhook", "app"],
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

/** A sidebar entry: a link, or a section that groups more links. */
interface NavEntry { href?: string; label?: string; icon?: string; section?: string; items?: NavEntry[]; /** Shown only to teams with metadata.<beta>_beta (features not launched yet). */ beta?: string }
// Figma Delivrie/Sidebar (995:44602). Developers covers API keys, webhooks, logs and MCP; Settings covers team, billing,
// security and the rest (each opens on its first tab and shows the others as tabs, see SECTION_TABS).
const NAV: NavEntry[] = [
  { href: "/emails", label: "Emails", icon: "mail" },
  { href: "/inbox", label: "Inbox", icon: "inbox" },
  { href: "/mailboxes", label: "Mailboxes", icon: "users", beta: "mailboxes" },
  { href: "/broadcasts", label: "Broadcasts", icon: "send" },
  { href: "/templates", label: "Templates", icon: "template" },
  { href: "/automations", label: "Automations", icon: "zap" },
  { section: "Audience", items: [{ href: "/contacts", label: "Contacts", icon: "users" }, { href: "/segments", label: "Segments", icon: "layers" }] },
  { section: "Insights", items: [{ href: "/metrics", label: "Metrics", icon: "chart" }, { href: "/ai-activity", label: "AI activity", icon: "sparkle" }] },
  { section: "Configure", items: [{ href: "/domains", label: "Domains", icon: "globe" }, { href: "/api-keys", label: "Developers", icon: "code" }, { href: "/settings", label: "Settings", icon: "gear" }] },
];
/** Pages a sidebar entry also covers, so it stays highlighted on them. */
const NAV_ALSO: Record<string, string[]> = { "/api-keys": ["/webhooks", "/logs", "/integrations", "/mcp", "/connected-apps"], "/settings": ["/billing", "/security", "/suppressions", "/team", "/audit", "/usage"] };
/** The tabs shown along the top of grouped sections (Figma Developers 744:595, Settings 746:688). */
const SECTION_TABS: { match: string[]; tabs: [string, string][] }[] = [
  { match: ["/api-keys", "/webhooks", "/logs", "/mcp", "/connected-apps"], tabs: [["/api-keys", "API keys"], ["/webhooks", "Webhooks"], ["/logs", "Logs"], ["/mcp", "MCP"], ["/connected-apps", "Connected apps"]] },
];
function teamAvatar(t, cls = "") {
  return t?.avatar_url ? `<span class="avatar sq ${cls}"><img src="${esc(t.avatar_url)}" alt=""></span>` : `<span class="avatar sq yellow ${cls}">${esc((t?.name || "?")[0].toUpperCase())}</span>`;
}
function navLink(i) { return `<a class="nav-item" href="${i.href}" data-nav="${i.href}" data-ic="${i.icon}">${icon(i.icon, 15)}<span>${i.label}</span></a>`; }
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

function shellHtml() {
  return `<div class="shell">
    <nav class="side" id="side">
      <div class="ws">
        <button class="ws-btn grow" id="ws-btn">${teamAvatar(state.team)}<span class="n">${esc(state.team?.name || "")}</span>${icon("chevron-down", 12, "dim")}</button>
        <button class="ibtn" id="nav-search" title="Search (⌘K)">${icon("search", 15)}</button>
        <a class="ibtn boxed" href="/broadcasts?new=1" title="New broadcast" style="border-radius:14px">${icon("edit", 14)}</a>
      </div>
      ${NAV.filter((n) => !n.beta || state.team?.metadata?.[`${n.beta}_beta`] === true).map((n) => n.section ? `<div class="nav-sec">${n.section}</div><div class="nav-group">${n.items.map(navLink).join("")}</div>` : navLink(n)).join("")}
      <div class="side-spacer"></div>
      <button type="button" class="nav-item" id="side-chat" aria-expanded="false" data-ic="chat">${icon("inbox", 15)}<span>Chat with us</span><span class="side-badge" hidden></span></button>
      <a class="nav-item" href="/profile#notifications" data-nav="/profile" data-ic="bell">${icon("bell", 15)}<span>Notifications</span></a>
      <a class="nav-item" href="/help" data-nav="/help" data-ic="help">${icon("help", 15)}<span>Help</span></a>
      <div class="side-foot"><button class="who" id="who-btn"><span class="avatar me">${esc(initials(state.profile?.full_name || state.user?.email || "?"))}</span><span class="who-t"><span>${esc(state.profile?.full_name || state.user?.email?.split("@")[0] || "")}</span><small>${esc(state.user?.email || "")}</small></span></button></div>
    </nav>
    <div class="main"><section class="panel">
      ${(state as any).viewAs ? `<div class="app-viewas" role="status"><span>Viewing <b>${esc((state as any).viewAs.name)}</b> as Delivrie staff. Read-only: nothing can be changed or sent.</span><button class="btn btn-sm" data-exit-viewas>Exit</button></div>` : ""}
      <div class="app-notices" data-notices></div>
      <div class="app-incident" data-incident hidden role="status"><span class="ai-dot" aria-hidden="true"></span><span data-incident-text>Email sending is temporarily unavailable — we’re working to restore it.</span><a href="/status">View status</a></div>
      <header class="topbar"><button class="ibtn mobile-only" id="side-toggle">${icon("sidebar", 15)}</button><div class="crumbs" id="crumbs"></div>
        <div class="top-links"><button class="btn btn-ghost" id="feedback-btn">${icon("edit", 13)}<span class="tl-label">Feedback</span></button><a class="btn btn-ghost" href="/help">Help</a><a class="btn btn-ghost" href="/docs">Docs</a></div>
      </header>
      <div class="content" id="content"></div>
    </section></div></div>`;
}
let incidentTimer = null;
// Show a top banner while sending (or any public-status component) is down; auto-clears when it recovers.
// Also shows the announcement bar's message (Admin → Website → Announcement bar) when it's set to appear in the app,
// for planned maintenance and similar notices.
function checkIncident() {
  const bar = document.querySelector(".app-incident[data-incident]") as HTMLElement;
  if (!bar) return;
  const status = fetch("/api/public/status", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  const site = fetch("/api/public/site", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  Promise.all([status, site]).then(([s, cfg]) => {
    const sending = (s?.components || []).find((c) => c.id === "sending");
    const down = !!sending && sending.state === "down";
    const disrupted = !!s?.status && s.status !== "operational";
    const notice = cfg?.banner?.on && cfg.banner.app && cfg.banner.text ? cfg.banner : null;
    const t = bar.querySelector("[data-incident-text]");
    const a = bar.querySelector("a") as HTMLAnchorElement;
    bar.classList.toggle("notice", !down && !disrupted && !!notice);
    if (t) t.textContent = down ? "Email sending is temporarily unavailable — we’re working to restore it." : disrupted ? "Some systems are degraded — see status for details." : notice?.text || "";
    if (a) { a.href = !down && !disrupted && notice?.link ? notice.link : "/status"; a.textContent = !down && !disrupted && notice?.link ? (notice.link_text || "Learn more").replace(/[\s→>»]+$/, "") : "View status"; }
    bar.hidden = !(down || disrupted || notice);
  }).catch(() => {});
}
// Live content check (abuse_guard.ts): what someone types into a composer, editor or AI prompt is screened as they
// type, a second and a half after they pause, so a scam is stopped before Send is ever pressed.
let screenTimer = 0, screenLast = "";
function liveScreen(e: Event) {
  const el = e.target as HTMLElement;
  if (!el || location.pathname.startsWith("/admin")) return;
  const isText = el.matches?.("textarea, [contenteditable=''], [contenteditable=true], input[name=subject], input[name*=subject], input[name=preview_text], input[name=from], input[type=text], input:not([type])");
  if (!isText || el.matches("input[type=password], input[type=email], input[name*=search], input[type=search]")) return;
  clearTimeout(screenTimer);
  screenTimer = setTimeout(() => {
    const box = el.closest("form, .modal, dialog, [role=dialog], .editor, .composer, [data-compose], main, .content") || el;
    const subject = (box.querySelector("input[name=subject], input[name*=subject]") as HTMLInputElement)?.value || "";
    const from = (box.querySelector("input[name=from], select[name=from]") as HTMLInputElement)?.value || "";
    const parts: string[] = [];
    box.querySelectorAll("textarea, input[type=text], input:not([type])").forEach((x) => { const v = (x as HTMLInputElement).value; if (v && !(x as HTMLInputElement).matches("[name*=search]")) parts.push(v); });
    box.querySelectorAll("[contenteditable=''], [contenteditable=true]").forEach((x) => parts.push((x as HTMLElement).innerText));
    const text = parts.join("\n").slice(0, 50000);
    const key = subject + "|" + text;
    if (key === screenLast || (subject + text).replace(/\s+/g, "").length < 30) return;
    screenLast = key;
    api("POST", "/dashboard/screen", { from, subject, text }).catch(() => {});
  }, 1500) as unknown as number;
}
document.addEventListener("input", liveScreen, true);

// Banners from Admin → Banners (for everyone or a chosen group) and one-off messages from Admin → Messages.
async function checkNotices() {
  const box = document.querySelector("[data-notices]") as HTMLElement;
  if (!box || !state.team) return;
  try {
    const r = await api("GET", "/dashboard/notices");
    box.innerHTML = (r.data || []).map((n) => `<div class="app-notice ${n.tone === "outage" ? "outage" : n.tone === "warning" ? "warning" : "info"}" role="status"><span class="ai-dot" aria-hidden="true"></span><span>${esc(n.text)}</span>${n.link ? `<a href="${esc(n.link)}" ${/^https?:/.test(n.link) ? 'target="_blank" rel="noopener"' : ""}>${esc(n.link_text || "Learn more")}</a>` : ""}</div>`).join("");
  } catch { /* leave as is */ }
}
let messagesShown = false;
async function showMessages() {
  if (messagesShown || (state as any).viewAs || !state.team) return;
  messagesShown = true;
  try {
    const r = await api("GET", "/dashboard/messages");
    for (const m of r.data || []) {
      const card = document.createElement("div");
      card.className = "app-message"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", m.title);
      card.innerHTML = `<div class="am-from">From Delivrie</div><h3>${esc(m.title)}</h3><p>${esc(m.body).replace(/\n/g, "<br>")}</p><div class="am-actions">${m.link ? `<a class="btn btn-sm btn-primary" href="${esc(m.link)}" ${/^https?:/.test(m.link) ? 'target="_blank" rel="noopener"' : ""}>${esc(m.link_text || "Open")}</a>` : ""}<button class="btn btn-sm btn-secondary" data-close>Got it</button></div>`;
      document.body.appendChild(card);
      await new Promise<void>((res) => card.querySelector("[data-close]").addEventListener("click", () => { card.remove(); api("POST", `/dashboard/messages/${m.id}/read`).catch(() => {}); res(); }));
    }
  } catch { /* ignore */ }
}

function bindShell(root) {
  root.querySelector("[data-exit-viewas]")?.addEventListener("click", async () => { try { await api("DELETE", "/admin/view-as"); } catch { /* ignore */ } exitViewAs(); location.href = "/admin/teams"; });
  root.querySelector("#ws-btn").addEventListener("click", (e) => accountMenu(e.currentTarget));
  root.querySelector("#nav-search").addEventListener("click", () => palette());
  root.querySelector("#who-btn")?.addEventListener("click", (e) => accountMenu(e.currentTarget));
  root.querySelector("#feedback-btn").addEventListener("click", (e) => feedback(e.currentTarget));
  root.querySelector("#side-chat")?.addEventListener("click", () => { setSide(false); import("./lib/chat.js").then((m) => m.toggleChat()); });
  // Phones: the sidebar slides in over the page; tap outside, pick a page or press Escape to close it.
  const side = root.querySelector("#side");
  let scrim = root.querySelector(".side-scrim");
  if (!scrim) { scrim = document.createElement("div"); scrim.className = "side-scrim"; side.after(scrim); }
  const setSide = (open) => { side.classList.toggle("open", open); scrim.classList.toggle("on", open); };
  root.querySelector("#side-toggle").addEventListener("click", () => setSide(!side.classList.contains("open")));
  scrim.addEventListener("click", () => setSide(false));
  side.addEventListener("click", (e) => { if ((e.target as Element).closest<HTMLElement>("a.nav-item")) setSide(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && side.classList.contains("open")) setSide(false); });
  on(root, "click", "[data-sec]", (_e, s) => {
    const name = s.dataset.sec; const closed = JSON.parse(localStorage.getItem("dlv_nav_closed") || "{}");
    closed[name] = !closed[name]; localStorage.setItem("dlv_nav_closed", JSON.stringify(closed));
    s.classList.toggle("closed", closed[name]); root.querySelector(`[data-group="${name}"]`).classList.toggle("closed", closed[name]);
  });
}
function markNav() {
  const p = location.pathname;
  const hit = (h: string) => p === h || p.startsWith(h + "/");
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", hit(a.dataset.nav) || (NAV_ALSO[a.dataset.nav] || []).some(hit)));
  $("#side")?.classList.remove("open");
}
export function crumbs(html) { const c = $("#crumbs"); if (c) c.innerHTML = html; }
export function crumb(ic, label, parent) {
  crumbs(parent ? `${icon(ic, 14)}<a href="${parent[1]}">${esc(parent[0])}</a><span class="sep">${icon("chevron-right", 12)}</span><span class="ellipsis">${esc(label)}</span>` : `${icon(ic, 14)}<span>${esc(label)}</span>`);
  document.title = `${label} · Delivrie`;
}

// Figma 3.1 · Workspace menu: who you are, your workspaces (⌘1–9 to switch), account links, help, theme, admin, log out.
const PLAN_NAME = (t) => { const p = t?.plan_transactional || t?.plan || "free"; return p.replace(/^\w/, (c) => c.toUpperCase()); };
function switchTeam(id) { if (id === state.team?.id) return; setTeam(id); navigate("/emails"); render(true); }
function accountMenu(anchor) {
  const u = state.user;
  const name = state.profile?.full_name || u.email.split("@")[0];
  const pill = (x) => `<span class="am-pill">${esc(x)}</span>`;
  menu(anchor, [
    { html: `<span class="am-me"><span class="avatar me">${esc(initials(name))}</span><span><b>${esc(name)}</b><small>${esc(u.email)}</small></span></span>`, disabled: false, onClick: () => navigate("/profile") },
    { sep: true },
    { header: "Workspaces" },
    ...state.teams.map((t, i) => ({ html: `<span class="am-ws">${teamAvatar(t)}<span class="ellipsis">${esc(t.name)}</span>${pill(PLAN_NAME(t))}</span>`, checked: t.id === state.team?.id, kbd: t.id !== state.team?.id && i < 9 ? `⌘ ${i + 1}` : undefined, onClick: () => switchTeam(t.id) })),
    { label: "New workspace", icon: "plus", onClick: () => createTeamModal() },
    { sep: true },
    { label: "Profile", icon: "users", kbd: "G P", onClick: () => navigate("/profile") },
    { label: "Workspace settings", icon: "gear", kbd: "G S", onClick: () => navigate("/settings") },
    { label: "Invite people", icon: "plus", onClick: () => navigate("/settings/team?invite=1") },
    { sep: true },
    { html: `<span class="am-row">Docs<span class="r">${icon("arrow-up-right", 13)}</span></span>`, icon: "book", onClick: () => window.open("/docs", "_blank", "noopener") },
    { html: `<span class="am-row">What’s new<span class="r">${pill("New")}</span></span>`, icon: "zap", onClick: () => window.open("/changelog", "_blank", "noopener") },
    { label: "Keyboard shortcuts", icon: "help", kbd: "?", onClick: () => shortcuts() },
    { custom: `<span class="am-row">Theme<span class="r">${themeSwitch()}</span></span>`, icon: "moon" },
    { sep: true },
    ...(state.platformAdmin ? [{ html: `<span class="am-row">Admin console<span class="r am-staff">Staff</span></span>`, icon: "lock", onClick: () => navigate("/admin") }] : []),
    { label: "Log out", icon: "logout", kbd: "⇧ ⌘ Q", onClick: logout },
  ], { width: 290 });
}
function shortcuts() {
  const rows = [["⌘ K", "Search and jump anywhere"], ["⌘ 1–9", "Switch workspace"], ["G then E", "Emails"], ["G then B", "Broadcasts"], ["G then T", "Templates"], ["G then C", "Contacts"], ["G then D", "Domains"], ["G then M", "Metrics"], ["G then K", "API keys"], ["G then P", "Profile"], ["G then S", "Workspace settings"], ["?", "Keyboard shortcuts"], ["⇧ ⌘ Q", "Log out"]];
  import("./lib/ui.js").then(({ modal }) => modal({ title: "Keyboard shortcuts", body: `<div class="kb-list">${rows.map(([k, l]) => `<div><span>${esc(l)}</span><span class="r">${k.split(" ").map((x) => x === "then" ? `<span class="dim">then</span>` : `<span class="kbd">${esc(x)}</span>`).join("")}</span></div>`).join("")}</div>`, foot: `<button class="btn btn-primary" data-cancel>Done</button>` }));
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
    ...NAV.flatMap((n) => n.items || [n]).map((i) => ({ label: i.label, icon: i.icon, href: i.href })),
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
  if (!state.team || (e.target as Element)?.closest?.("input,textarea,[contenteditable]")) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); return; }
  if (e.shiftKey && e.key.toLowerCase() === "q" && (e.metaKey || e.ctrlKey || !e.altKey)) { e.preventDefault(); logout(); return; }
  if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key) && state.teams[+e.key - 1]) { e.preventDefault(); switchTeam(state.teams[+e.key - 1].id); return; }
  if (e.key === "?" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); shortcuts(); return; }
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
    if (!shellMounted || forceShell || !$("#content")) { app().innerHTML = shellHtml(); bindShell(app()); shellMounted = true; checkIncident(); checkNotices(); showMessages(); if (!incidentTimer) incidentTimer = setInterval(() => { checkIncident(); checkNotices(); }, 60000); }
    import("./lib/chat.js").then((m) => m.mountChat()).catch(() => {});
    markNav();
    setupCard();
    teamPolicy(path);
    // A fresh element for every page: pages bind delegated click handlers to their root, and reusing the old element
    // kept the previous pages' handlers alive (a click could run the last page's action too, on the wrong item).
    const old = $("#content");
    const content = old.cloneNode(false) as HTMLElement;
    old.replaceWith(content);
    content.scrollTop = 0;
    ctx.root = content;
    await safeRun(fn, ctx, content);
    if (id === renderId) { sectionTabs(content); enter(content); }
  } else {
    shellMounted = false;
    app().innerHTML = "";
    ctx.root = app();
    await safeRun(fn, ctx, app());
    if (id === renderId) enter(app());
  }
}
/** Settings → Security, enforced in the browser: sign out after the team's session length, and send people without
 *  two-factor to set it up when the team requires it. Checked once per team per page load. */
let policyFor = "", need2fa = false;
async function teamPolicy(path: string) {
  if (need2fa && !path.startsWith("/profile")) { navigate("/profile?mfa=required#security"); return; }
  if (!state.team || policyFor === state.team.id) return;
  policyFor = state.team.id;
  let s: any = null; try { s = await api("GET", "/dashboard/security"); } catch { return; }
  const last = (() => { try { return +(localStorage.getItem("dlv_last_seen") || 0); } catch { return 0; } })();
  if (s.session_days > 0 && last && Date.now() - last > s.session_days * 86400e3) { try { localStorage.removeItem("dlv_last_seen"); } catch {} toast("You were signed out after a period of inactivity", "info"); return logout(); }
  const touch = () => { try { localStorage.setItem("dlv_last_seen", String(Date.now())); } catch {} };
  touch(); ["click", "keydown"].forEach((ev) => document.addEventListener(ev, touch, { passive: true }));
  if (s.require_2fa && !path.startsWith("/profile")) {
    const { data } = await sb.auth.mfa.listFactors();
    need2fa = !(data?.totp || []).some((f) => f.status === "verified");
    if (need2fa) { toast(`${state.team.name} requires two-factor sign-in. Set it up to continue.`, "info"); navigate("/profile?mfa=required#security"); }
  }
}
/** Grouped sections (Developers, Settings) show their pages as tabs under the header, as in Figma. */
function sectionTabs(root: HTMLElement) {
  const p = location.pathname;
  const g = SECTION_TABS.find((x) => x.match.includes(p));
  if (!g || root.querySelector(".sec-tabs")) return;
  const bar = document.createElement("nav");
  bar.className = "sec-tabs"; bar.setAttribute("aria-label", "Section");
  bar.innerHTML = g.tabs.map(([h, l]) => `<a href="${h}"${h === p ? ' class="on" aria-current="page"' : ""}>${esc(l)}</a>`).join("");
  const head = root.querySelector(".page > .page-head") || root.querySelector(".page-head");
  if (head) head.after(bar); else root.querySelector(".page")?.prepend(bar);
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
    root.innerHTML = `<div class="page narrow"><div class="empty"><div class="head-ico">${icon("alert", 16)}</div><h3>Something went wrong</h3><p>${esc(e?.message || e)}</p><button class="btn btn-secondary" data-reload>Reload</button></div></div>`;
  }
}

sb.auth.onAuthStateChange((event, session) => {
  state.session = session; state.user = session?.user || null;
  if (event === "PASSWORD_RECOVERY") navigate("/reset/new");
  if (event === "SIGNED_OUT") { state.teams = []; state.team = null; }
});

window.DLV = { MARK };
// Clickable rows ([data-href]) and the error page's Reload button: wired here because the
// Content-Security-Policy forbids inline onclick handlers.
document.addEventListener("click", (e) => {
  const t = e.target as Element;
  if (t.closest("[data-reload]")) { location.reload(); return; }
  const row = t.closest("[data-href]") as HTMLElement | null;
  if (row && !t.closest("a,button,input,select,textarea,label")) navigate(row.dataset.href!);
});
render();
