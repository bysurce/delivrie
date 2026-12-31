// Delivrie Mail (mail.delivrie.io): the staff web mail app. Signs in with a mailbox address and password, then uses
// the Inbox API with an inbox-limited session key (see supabase/functions/delivrie/staff_mail.ts).
type Any = any;

// Each organisation has its own sign-in page on mail.delivrie.io: Delivrie at /, Surce at /surce, and a customer's
// company (mailboxes beta) at /<its slug>, looked up from the API before anything is drawn.
type Org = { slug: string; name: string; domain: string; base: string; mark: string; admin: string; custom?: boolean };
const ORGS: Record<string, Org> = {
  delivrie: { slug: "delivrie", name: "Delivrie Mail", domain: "delivrie.io", base: "/", mark: "/assets/mark.svg", admin: "a Delivrie admin" },
  surce: { slug: "surce", name: "Surce Mail", domain: "surce.co", base: "/surce", mark: "/assets/brand/surce-mark.svg", admin: "a Surce mail admin" },
};
/** The app's own pages: a first path segment that isn't one of these is a company's sign-in page. */
const APP_PAGES = new Set(["", "inbox", "sent", "setup", "accounts", "settings", "spam", "drafts", "archive", "search", "compose"]);
const firstSeg = (location.pathname.split("/")[1] || "").toLowerCase();
let ORG: Org = firstSeg === "surce" ? ORGS.surce : ORGS.delivrie;
let HOST = "", PREFIX = "", TOKEN_KEY = "";
const setOrg = (o: Org) => {
  ORG = o;
  HOST = `mail.delivrie.io${ORG.base === "/" ? "" : ORG.base}`;
  // Pages are plain addresses under the organisation's sign-in page: /inbox, /surce/inbox/<id>, /surce/setup/<code>.
  PREFIX = ORG.base === "/" ? "" : ORG.base;
  TOKEN_KEY = ORG.slug === "delivrie" ? "dlv_mail_session" : `dlv_mail_session_${ORG.slug}`;
};
setOrg(ORG);
const at = (page: string) => `${PREFIX}/${page}`;
const here = () => location.pathname.slice(PREFIX.length).split("/").slice(1);
// Older links had the page after a #, including setup links already sent: turn them into the plain address.
if (/^#\/./.test(location.hash)) history.replaceState(null, "", at(location.hash.slice(2)));
const app = document.getElementById("app")!;
let token = "";
let me: Any = null;
const readToken = () => { try { token = localStorage.getItem(TOKEN_KEY) || ""; } catch { /* private mode: sign in each visit */ } };
readToken();

// ------------------------------------------------------------------ helpers
const markHtml = () => ORG.mark ? `<img class="mark" src="${ORG.mark}" alt="">` : `<span class="mark mark-letter">${esc(ORG.name[0])}</span>`;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const h = (html: string) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const addr = (s: string) => { const m = /<([^>]+)>/.exec(String(s || "")); return (m ? m[1] : String(s || "")).trim().toLowerCase(); };
const nameOf = (s: string) => { const m = /^\s*"?([^"<]+?)"?\s*</.exec(String(s || "")); return m ? m[1].trim() : addr(s); };
const initials = (s: string) => (nameOf(s).replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?").toUpperCase();
function when(iso: string, long = false) {
  const d = new Date(iso), now = new Date();
  if (long) return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
const ICON: Record<string, string> = {
  inbox: '<path d="M3 13h4l2 3h6l2-3h4M5 5h14l2 8v6H3v-6z"/>',
  sent: '<path d="M4 12 20 4l-6 16-3-7z"/>',
  archive: '<path d="M3 5h18v4H3zM5 9v10h14V9M10 13h4"/>',
  spam: '<path d="M12 3 2 20h20zM12 10v4M12 17h.01"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
};
const icon = (n: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

function toast(msg: string, action?: { label: string; run: () => void }) {
  document.querySelector(".toast")?.remove();
  const t = h(`<div class="toast" role="status">${esc(msg)}${action ? `<button type="button">${esc(action.label)}</button>` : ""}</div>`);
  if (action) t.querySelector("button")!.addEventListener("click", () => { t.remove(); action.run(); });
  document.body.append(t);
  setTimeout(() => t.remove(), action ? 6000 : 3500);
}

class ApiError extends Error { status: number; constructor(m: string, s: number) { super(m); this.status = s; } }
async function api(path: string, opts: { method?: string; body?: Any } = {}) {
  const res = await fetch(`/api${path}`, {
    method: opts.method || "GET",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && path !== "/staff-mail/login" && path !== "/staff-mail/password") { signOutLocal(); throw new ApiError("Your session ended. Sign in again.", 401); }
    throw new ApiError(j?.message || j?.error || `Something went wrong (${res.status})`, res.status);
  }
  return j;
}
function saveToken(t: string) { token = t; try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* fine */ } }
function signOutLocal() { saveToken(""); me = null; renderSignIn(); }

// ------------------------------------------------------------------ sign in
function renderSignIn(message = "") {
  document.title = `Sign in · ${ORG.name}`;
  app.className = "";
  app.innerHTML = "";
  const f = h(`<div class="signin"><form novalidate>
    ${markHtml()}
    <h1>${ORG.name}</h1>
    <p class="sub">Sign in with your @${ORG.domain} address.</p>
    <label class="f">Email address<input class="t" name="email" type="email" autocomplete="username" required></label>
    <label class="f">Password<input class="t" name="password" type="password" autocomplete="current-password" required></label>
    <p class="err" aria-live="polite">${esc(message)}</p>
    <button class="btn primary big" type="submit">Sign in</button>
    <p class="note">Forgotten your password? Ask ${ORG.admin} to reset it.</p>
  </form></div>`);
  app.append(f);
  const form = f.querySelector("form")!;
  ($("input[name=email]", form) as HTMLInputElement).focus();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form), btn = $("button[type=submit]", form) as HTMLButtonElement, err = $(".err", form);
    btn.disabled = true; btn.textContent = "Signing in…"; err.textContent = "";
    try {
      const r = await api("/staff-mail/login", { method: "POST", body: { email: fd.get("email"), password: fd.get("password"), org: ORG.slug } });
      saveToken(r.token); me = r.mailbox;
      if (me.must_change_password) renderSetPassword(String(fd.get("password") || ""));
      else start();
    } catch (e) { err.textContent = (e as Error).message; btn.disabled = false; btn.textContent = "Sign in"; }
  });
}
function renderSetPassword(current: string) {
  app.innerHTML = "";
  const f = h(`<div class="signin"><form novalidate>
    ${markHtml()}
    <h1>Choose your password</h1>
    <p class="sub">An admin set a temporary password for ${esc(me.address)}. Pick your own to continue.</p>
    <label class="f">New password<input class="t" name="p1" type="password" autocomplete="new-password" minlength="10" required></label>
    <label class="f">Type it again<input class="t" name="p2" type="password" autocomplete="new-password" required></label>
    <p class="note">At least 10 characters.</p>
    <p class="err" aria-live="polite"></p>
    <button class="btn primary big" type="submit">Save password</button>
  </form></div>`);
  app.append(f);
  const form = f.querySelector("form")!;
  ($("input[name=p1]", form) as HTMLInputElement).focus();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form), err = $(".err", form), btn = $("button", form) as HTMLButtonElement;
    if (fd.get("p1") !== fd.get("p2")) { err.textContent = "The two passwords don't match"; return; }
    btn.disabled = true;
    try { await api("/staff-mail/password", { method: "POST", body: { current, new: fd.get("p1") } }); me.must_change_password = false; toast("Password saved"); start(); }
    catch (e) { err.textContent = (e as Error).message; btn.disabled = false; }
  });
}

// A one-time setup link from a mail admin: choose a password, then straight in.
async function renderSetup(code: string) {
  document.title = `Set up your login · ${ORG.name}`;
  app.className = ""; app.innerHTML = "";
  let address = "";
  try { address = (await api("/staff-mail/setup", { method: "POST", body: { token: code, check: true } })).address; }
  catch (e) { history.replaceState(null, "", ORG.base); renderSignIn((e as Error).message); return; }
  const f = h(`<div class="signin"><form novalidate>
    ${markHtml()}
    <h1>Welcome to ${ORG.name}</h1>
    <p class="sub">Choose a password for <b>${esc(address)}</b>. You'll use it to sign in at ${HOST}.</p>
    <input type="email" name="email" value="${esc(address)}" autocomplete="username" hidden>
    <label class="f">Password<input class="t" name="p1" type="password" autocomplete="new-password" required></label>
    <label class="f">Type it again<input class="t" name="p2" type="password" autocomplete="new-password" required></label>
    <p class="note">At least 10 characters.</p>
    <p class="err" aria-live="polite"></p>
    <button class="btn primary big" type="submit">Save and open my mail</button>
  </form></div>`);
  app.append(f);
  const form = f.querySelector("form")!;
  ($("input[name=p1]", form) as HTMLInputElement).focus();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form), err = $(".err", form), btn = $("button", form) as HTMLButtonElement;
    if (fd.get("p1") !== fd.get("p2")) { err.textContent = "The two passwords don't match"; return; }
    btn.disabled = true; err.textContent = "";
    try {
      const r = await api("/staff-mail/setup", { method: "POST", body: { token: code, password: fd.get("p1") } });
      saveToken(r.token); me = r.mailbox;
      history.replaceState(null, "", at("inbox"));
      start();
    } catch (e) { err.textContent = (e as Error).message; btn.disabled = false; }
  });
}

// ------------------------------------------------------------------ the app
const FOLDERS = [
  { id: "inbox", label: "Inbox", status: "open", icon: "inbox" },
  { id: "sent", label: "Sent", status: null, icon: "sent" },
  { id: "archive", label: "Archive", status: "archived", icon: "archive" },
  { id: "spam", label: "Spam", status: "spam", icon: "spam" },
  { id: "trash", label: "Trash", status: "trash", icon: "trash" },
];
const state = { folder: "inbox", q: "", rows: [] as Any[], open: "" as string, more: false };
let shell: HTMLElement;

async function start() {
  try { me = { ...me, ...(await api("/staff-mail/me")) }; }
  catch (e) { if ((e as ApiError).status !== 401) renderSignIn((e as Error).message); return; }
  if (me.must_change_password) { renderSignIn("Sign in again to choose your own password."); saveToken(""); return; }
  app.className = "";
  app.innerHTML = "";
  shell = h(`<div class="shell">
    <nav class="side" aria-label="Folders">
      <div class="brand">${ORG.mark ? `<img src="${ORG.mark}" alt="">` : `<span class="mark-letter sm">${esc(ORG.name[0])}</span>`}${ORG.name}</div>
      <button class="btn primary compose" type="button" data-compose>Compose</button>
      <div class="folders">${FOLDERS.map((f) => `<a class="folder" href="${at(f.id)}" data-folder="${f.id}">${icon(f.icon)}<span>${f.label}</span><span class="n"></span></a>`).join("")}</div>
      ${me.is_admin ? `<div class="side-sec">Admin</div><a class="folder" href="${at("accounts")}" data-folder="accounts">${icon("users")}<span>Accounts</span></a>` : ""}
      <div class="who"><b class="nm"></b><span class="ad"></span><div class="row"><button class="btn" type="button" data-settings>Settings</button><button class="btn" type="button" data-signout>Sign out</button></div></div>
    </nav>
    <section class="list" aria-label="Messages">
      <header>
        <div class="top"><button class="btn ghost mtop" type="button" data-menu aria-label="Folders">${icon("menu")}</button><h2></h2><button class="btn ghost" type="button" data-refresh>Refresh</button></div>
        <form class="search" role="search">${icon("search")}<input class="t" type="search" name="q" placeholder="Search mail" aria-label="Search mail"></form>
      </header>
      <div class="rows"></div>
    </section>
    <section class="read" aria-label="Message"><div class="placeholder">Select a conversation to read it</div></section>
    <section class="accounts" aria-label="Accounts" hidden></section>
    <button class="btn primary fab" type="button" data-compose>Compose</button>
  </div>`);
  app.append(shell);
  $(".nm", shell).textContent = me.name; $(".ad", shell).textContent = me.address;
  shell.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest("[data-compose]")) { openCompose({}); }
    else if (t.closest("[data-signout]")) { api("/staff-mail/logout", { method: "POST" }).catch(() => {}).finally(signOutLocal); }
    else if (t.closest("[data-settings]")) { settings(); }
    else if (t.closest("[data-refresh]")) { load(); counts(); }
    else if (t.closest("[data-menu]")) { shell.classList.toggle("menu"); }
    else if (t.closest(".folder")) { shell.classList.remove("menu"); }
    else if (shell.classList.contains("menu") && !t.closest(".side")) { shell.classList.remove("menu"); }
  });
  $("form.search", shell).addEventListener("submit", (ev) => { ev.preventDefault(); state.q = ($("input", ev.target as HTMLElement) as HTMLInputElement).value.trim(); load(); });
  shell.addEventListener("click", (ev) => {
    const a = (ev.target as HTMLElement).closest("a.folder, a.row-i") as HTMLAnchorElement | null;
    if (!a || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return; // new tab or window: let the browser do it
    ev.preventDefault();
    go(a.pathname);
  });
  window.addEventListener("popstate", route);
  route();
  counts();
  setInterval(() => { if (document.visibilityState === "visible") { counts(); if (!state.q && state.folder === "inbox") load(true); } }, 60_000);
}

async function counts() {
  try {
    const m = await api("/staff-mail/me");
    const set = (id: string, n: number) => { const el = $(`.folder[data-folder=${id}] .n`, shell); if (el) el.textContent = n ? String(n) : ""; };
    set("inbox", m.unread?.open || 0); set("spam", m.unread?.spam || 0);
    document.title = `${m.unread?.open ? `(${m.unread.open}) ` : ""}Inbox · ${ORG.name}`;
  } catch { /* offline: try again next minute */ }
}

function go(path: string) {
  if (path === location.pathname) return;
  history.pushState(null, "", path);
  route();
}
function route() {
  const [f, id] = here();
  const acct = f === "accounts" && me.is_admin;
  shell.classList.toggle("acct", acct);
  ($(".accounts", shell) as HTMLElement).hidden = !acct;
  if (acct) {
    shell.querySelectorAll(".folder").forEach((a) => a.classList.toggle("on", (a as HTMLElement).dataset.folder === "accounts"));
    document.title = `Accounts · ${ORG.name}`;
    accounts();
    return;
  }
  const folder = FOLDERS.some((x) => x.id === f) ? f : "inbox";
  const changed = folder !== state.folder || !state.rows.length;
  state.folder = folder;
  shell.querySelectorAll(".folder").forEach((a) => a.classList.toggle("on", (a as HTMLElement).dataset.folder === folder));
  $(".list h2", shell).textContent = FOLDERS.find((x) => x.id === folder)!.label;
  if (changed) { state.q = ""; ($("form.search input", shell) as HTMLInputElement).value = ""; load(); }
  if (id) openItem(decodeURIComponent(id)); else closeReader();
}

/** The address of one email in the open folder. */
const mailAt = (key: string) => at(`${state.folder}/${encodeURIComponent(key).replace("%3A", ":")}`);

async function load(quiet = false, before?: string) {
  const rowsEl = $(".rows", shell);
  if (!quiet && !before) rowsEl.innerHTML = `<div class="empty">Loading…</div>`;
  try {
    const f = FOLDERS.find((x) => x.id === state.folder)!;
    const limit = 50;
    let data: Any[];
    if (f.status) {
      const qs = new URLSearchParams({ status: f.status, limit: String(limit) });
      if (state.q) qs.set("q", state.q);
      if (before) qs.set("q", `${state.q} before:${before}`.trim());
      data = (await api(`/inbox/threads?${qs}`)).data;
    } else {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (state.q) qs.set("q", state.q);
      if (before) qs.set("before", before);
      data = (await api(`/staff-mail/sent?${qs}`)).data;
    }
    state.rows = before ? [...state.rows, ...data] : data;
    state.more = data.length === limit;
    drawRows();
  } catch (e) { if (!quiet) rowsEl.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`; }
}
function drawRows() {
  const rowsEl = $(".rows", shell);
  if (!state.rows.length) { rowsEl.innerHTML = `<div class="empty">${state.q ? "Nothing matches that search." : state.folder === "inbox" ? "No mail yet. New mail shows up here." : "Nothing here."}</div>`; return; }
  const sent = state.folder === "sent";
  rowsEl.innerHTML = state.rows.map((r) => {
    const key = sent ? (r.thread_id ? `t:${r.thread_id}` : `e:${r.id}`) : `t:${r.id}`;
    const who = sent ? `To: ${(r.to || []).map(nameOf).join(", ")}` : (r.contact_name || r.contact);
    const last = sent ? r.created_at : r.last_at;
    return `<a class="row-i${!sent && r.unread ? " unread" : ""}${state.open === key ? " on" : ""}" href="${mailAt(key)}">
      <span class="from">${esc(who)}${!sent && r.message_count > 1 ? ` <span class="note">${r.message_count}</span>` : ""}</span><span class="when">${esc(when(last))}</span>
      <span class="subj">${esc(r.subject || "(no subject)")}</span><span class="snip">${esc(r.snippet || "")}</span></a>`;
  }).join("") + (state.more ? `<div class="more"><button class="btn" type="button" data-more>Load older</button></div>` : "");
  const m = rowsEl.querySelector("[data-more]");
  if (m) m.addEventListener("click", () => { const last = state.rows[state.rows.length - 1]; load(true, (state.folder === "sent" ? last.created_at : last.last_at)); });
}

function closeReader() {
  state.open = "";
  shell.classList.remove("reading");
  $(".read", shell).innerHTML = `<div class="placeholder">Select a conversation to read it</div>`;
  shell.querySelectorAll(".row-i.on").forEach((r) => r.classList.remove("on"));
}

// ------------------------------------------------------------------ reading
async function openItem(key: string) {
  state.open = key;
  shell.classList.add("reading");
  shell.querySelectorAll(".row-i").forEach((r) => r.classList.toggle("on", (r as HTMLAnchorElement).getAttribute("href") === mailAt(key)));
  const read = $(".read", shell);
  read.innerHTML = `<div class="placeholder">Loading…</div>`;
  const [kind, id] = key.split(":");
  try {
    if (kind === "t") {
      const t = await api(`/inbox/threads/${id}`);
      if (state.open !== key) return;
      drawThread(t);
      if (t.unread) { api(`/inbox/threads/${id}`, { method: "PATCH", body: { unread: false } }).then(() => { const r = state.rows.find((x) => x.id === id); if (r) { r.unread = false; drawRows(); } counts(); }).catch(() => {}); }
    } else {
      const e = await api(`/staff-mail/emails/${id}`);
      if (state.open !== key) return;
      drawThread({ id: null, subject: e.subject, status: null, messages: [{ ...e, direction: "outbound" }] }, e);
    }
  } catch (e) { read.innerHTML = `<div class="placeholder">${esc((e as Error).message)}</div>`; }
}

function drawThread(t: Any, single?: Any) {
  const read = $(".read", shell);
  const msgs: Any[] = t.messages || [];
  const actions = t.id ? [
    t.status !== "open" ? ["open", "Move to Inbox"] : null,
    t.status === "open" ? ["archived", "Archive"] : null,
    t.status !== "spam" ? ["spam", "Spam"] : null,
    t.status !== "trash" ? ["trash", "Delete"] : null,
    ["unread", "Mark unread"],
  ].filter(Boolean) as string[][] : [];
  read.innerHTML = `<div class="bar">
      <button class="btn ghost back" type="button" data-back aria-label="Back">${icon("back")}</button>
      ${actions.map(([v, l]) => `<button class="btn ghost" type="button" data-act="${v}">${l}</button>`).join("")}
      <span class="sp"></span>
    </div>
    <div class="body"><h1>${esc(t.subject || "(no subject)")}</h1><div class="msgs"></div>
      <div class="quick"><button class="btn" type="button" data-reply="one">Reply</button><button class="btn" type="button" data-reply="all">Reply all</button><button class="btn" type="button" data-reply="fwd">Forward</button></div>
    </div>`;
  const list = $(".msgs", read);
  msgs.forEach((m, i) => {
    const out = m.direction === "outbound";
    const el = h(`<article class="msg${out ? " out" : ""}" data-id="${esc(m.id)}">
      <div class="mh" role="button" tabindex="0" aria-expanded="false"><div class="av">${esc(initials(m.from))}</div>
        <div class="meta"><b>${esc(out ? (addr(m.from) === me.address ? "You" : nameOf(m.from)) : nameOf(m.from))}</b> <span class="addr">&lt;${esc(addr(m.from))}&gt;</span>
          <div class="addr">to ${esc((m.to || []).map((x: string) => addr(x) === me.address ? "me" : nameOf(x)).join(", "))}${(m.cc || []).length ? `, cc ${esc(m.cc.map(nameOf).join(", "))}` : ""}</div>
          <div class="peek">${esc(String(m.text || "").replace(/\s+/g, " ").slice(0, 140))}</div></div>
        <span class="when">${esc(when(m.created_at, true))}</span></div>
      <div class="mb" hidden></div></article>`);
    list.append(el);
    const head = $(".mh", el), body = $(".mb", el);
    let loaded = false;
    const toggle = async (show?: boolean) => {
      const open = show ?? body.hidden;
      body.hidden = !open; head.setAttribute("aria-expanded", String(open)); $(".peek", el).hidden = open;
      if (open && !loaded) { loaded = true; await fillBody(body, single && single.id === m.id ? single : null, m); }
    };
    head.addEventListener("click", () => toggle());
    head.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
    if (i === msgs.length - 1 || msgs.length <= 2) toggle(true);
  });
  read.onclick = async (ev) => {
    const b = (ev.target as HTMLElement).closest("button") as HTMLButtonElement | null;
    if (!b) return;
    if (b.dataset.back !== undefined) { go(at(state.folder)); return; }
    if (b.dataset.reply) { replyTo(t, msgs, b.dataset.reply as "one" | "all" | "fwd"); return; }
    const act = b.dataset.act;
    if (!act || !t.id) return;
    const prev = t.status;
    try {
      if (act === "unread") { await api(`/inbox/threads/${t.id}`, { method: "PATCH", body: { unread: true } }); toast("Marked unread"); }
      else {
        await api(`/inbox/threads/${t.id}`, { method: "PATCH", body: { status: act } });
        const label = act === "open" ? "Moved to Inbox" : act === "archived" ? "Archived" : act === "spam" ? "Marked as spam" : "Moved to Trash";
        toast(label, { label: "Undo", run: async () => { await api(`/inbox/threads/${t.id}`, { method: "PATCH", body: { status: prev } }); load(true); counts(); } });
      }
      state.rows = state.rows.filter((r) => r.id !== t.id);
      drawRows(); counts();
      go(at(state.folder));
    } catch (e) { toast((e as Error).message); }
  };
}

async function fillBody(body: HTMLElement, full: Any, m: Any) {
  body.innerHTML = `<p class="note">Loading…</p>`;
  try {
    const e = full || await api(`/staff-mail/emails/${m.id}`);
    m.full = e;
    body.innerHTML = "";
    if (e.screening) body.append(h(`<div class="warn">Be careful with this email: ${esc((e.screening.reasons || []).join("; ") || "it looks suspicious")}.</div>`));
    if (e.html) {
      const frame = document.createElement("iframe");
      // No scripts, forms or top navigation; links open in a new tab.
      frame.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.title = "Email content";
      frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:4px 2px;font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1f1d1e;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 8px;padding-left:10px;border-left:2px solid #ddd;color:#555}</style></head><body>${e.html}</body></html>`;
      const fit = () => { try { const d = frame.contentDocument; if (d?.body) frame.style.height = `${Math.min(d.documentElement.scrollHeight + 8, 20000)}px`; } catch { frame.style.height = "600px"; } };
      frame.addEventListener("load", () => { fit(); setTimeout(fit, 400); setTimeout(fit, 1500); });
      body.append(frame);
    } else body.append(h(`<pre class="txt">${esc(e.text || "")}</pre>`));
    if ((e.attachments || []).length) {
      const atts = h(`<div class="atts"></div>`);
      for (const a of e.attachments) {
        atts.append(a.download_url
          ? h(`<a class="att" href="${esc(a.download_url)}" target="_blank" rel="noopener">${icon("clip")}<span>${esc(a.filename)}</span>${a.size ? `<span class="note">${esc(size(a.size))}</span>` : ""}</a>`)
          : h(`<span class="att" title="${esc(a.note || "")}">${icon("clip")}<span>${esc(a.filename)}</span><span class="note">not stored</span></span>`));
      }
      body.append(atts);
    }
  } catch (err) { body.innerHTML = `<p class="err">${esc((err as Error).message)}</p>`; }
}
const size = (n: number) => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`;

function replyTo(t: Any, msgs: Any[], kind: "one" | "all" | "fwd") {
  // Answer the newest message someone else sent (or the newest one, in Sent).
  const target = [...msgs].reverse().find((m) => m.direction === "inbound") || msgs[msgs.length - 1];
  if (!target) return;
  const subj = String(t.subject || target.subject || "");
  const base = subj.replace(/^((re|fwd?):\s*)+/i, "");
  const quoteText = String(target.full?.text || target.text || "").split("\n").map((l: string) => `> ${l}`).join("\n");
  const header = `On ${when(target.created_at, true)}, ${nameOf(target.from)} <${addr(target.from)}> wrote:`;
  if (kind === "fwd") {
    openCompose({ subject: `Fwd: ${base}`, text: `\n\n---------- Forwarded message ----------\nFrom: ${target.from}\nDate: ${when(target.created_at, true)}\nSubject: ${subj}\nTo: ${(target.to || []).join(", ")}\n\n${target.full?.text || target.text || ""}` });
    return;
  }
  const fromMe = addr(target.from) === me.address;
  const to = fromMe ? (target.to || []).map(addr) : [addr(target.from)];
  const cc = kind === "all" ? [...(fromMe ? [] : (target.to || [])), ...(target.cc || [])].map(addr).filter((a) => a && a !== me.address && !to.includes(a)) : [];
  openCompose({ to, cc, subject: /^re:/i.test(subj) ? subj : `Re: ${base}`, text: `\n\n${header}\n${quoteText}`, replyTo: target.id });
}

// ------------------------------------------------------------------ compose
let composing: HTMLElement | null = null;
function openCompose(init: { to?: string[]; cc?: string[]; subject?: string; text?: string; replyTo?: string }) {
  if (composing && !confirmDiscard()) return;
  composing?.remove();
  const files: { filename: string; content: string; size: number; content_type: string }[] = [];
  const w = h(`<form class="compose-w" novalidate aria-label="New message">
    <div class="ch"><span>${init.replyTo ? "Reply" : init.subject?.startsWith("Fwd:") ? "Forward" : "New message"}</span><button class="btn ghost" type="button" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="cf"><label for="c-to">To</label><input id="c-to" name="to" autocomplete="email" multiple><button class="tg" type="button" data-cc>Cc Bcc</button></div>
    <div class="cf" data-ccrow hidden><label for="c-cc">Cc</label><input id="c-cc" name="cc"></div>
    <div class="cf" data-ccrow hidden><label for="c-bcc">Bcc</label><input id="c-bcc" name="bcc"></div>
    <div class="cf"><label for="c-sub">Subject</label><input id="c-sub" name="subject"></div>
    <textarea name="text" aria-label="Message"></textarea>
    <div class="chips"></div>
    <div class="cfoot"><button class="btn primary" type="submit">Send</button><label class="btn ghost">${icon("clip")}Attach<input type="file" multiple hidden></label><span class="sp"></span><span class="err" aria-live="polite"></span><button class="btn ghost" type="button" data-close>Discard</button></div>
  </form>`);
  const f = (n: string) => w.querySelector(`[name=${n}]`) as HTMLInputElement;
  f("to").value = (init.to || []).join(", ");
  f("cc").value = (init.cc || []).join(", ");
  f("subject").value = init.subject || "";
  // The signature (Settings) is added when the email is sent.
  (w.querySelector("textarea") as HTMLTextAreaElement).value = init.text || "";
  if ((init.cc || []).length) w.querySelectorAll("[data-ccrow]").forEach((r) => (r as HTMLElement).hidden = false);
  document.body.append(w);
  composing = w;
  const ta = w.querySelector("textarea") as HTMLTextAreaElement;
  (f("to").value ? ta : f("to")).focus();
  if (f("to").value) { ta.setSelectionRange(0, 0); ta.scrollTop = 0; }
  const chips = $(".chips", w);
  const drawChips = () => { chips.innerHTML = files.map((x, i) => `<span class="chip">${esc(x.filename)} <span class="note">${esc(size(x.size))}</span><button type="button" data-rm="${i}" aria-label="Remove ${esc(x.filename)}">${icon("x").replace("<svg", '<svg width="12" height="12"')}</button></span>`).join(""); };
  chips.addEventListener("click", (ev) => { const b = (ev.target as HTMLElement).closest("[data-rm]") as HTMLElement | null; if (b) { files.splice(Number(b.dataset.rm), 1); drawChips(); } });
  (w.querySelector("input[type=file]") as HTMLInputElement).addEventListener("change", async (ev) => {
    const input = ev.target as HTMLInputElement;
    for (const file of Array.from(input.files || [])) {
      if (files.reduce((s, x) => s + x.size, 0) + file.size > 20e6) { toast("Attachments can be up to 20 MB in total"); break; }
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      files.push({ filename: file.name, content: btoa(bin), size: file.size, content_type: file.type || "application/octet-stream" });
    }
    input.value = ""; drawChips();
  });
  w.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest("[data-cc]")) w.querySelectorAll("[data-ccrow]").forEach((r) => (r as HTMLElement).hidden = false);
    if (t.closest("[data-close]") && confirmDiscard()) { w.remove(); composing = null; }
  });
  w.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("button[type=submit]", w) as HTMLButtonElement, err = $(".err", w);
    const split = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const to = split(f("to").value);
    if (!to.length) { err.textContent = "Add a recipient"; f("to").focus(); return; }
    if (!f("subject").value.trim() && !confirm("Send without a subject?")) return;
    btn.disabled = true; btn.textContent = "Sending…"; err.textContent = "";
    try {
      const r = await api("/staff-mail/send", { method: "POST", body: { to, cc: split(f("cc").value), bcc: split(f("bcc").value), subject: f("subject").value, text: ta.value, attachments: files.map(({ filename, content, content_type }) => ({ filename, content, content_type })), ...(init.replyTo ? { reply_to_email_id: init.replyTo } : {}) } });
      w.remove(); composing = null;
      toast(r.status === "held" ? "Held for approval before sending" : "Sent");
      if (state.folder === "sent") load(true);
      if (state.open.startsWith("t:")) openItem(state.open);
    } catch (e) { err.textContent = (e as Error).message; btn.disabled = false; btn.textContent = "Send"; }
  });
  w.addEventListener("keydown", (ev) => { if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter") { ev.preventDefault(); (w as HTMLFormElement).requestSubmit(); } });
}
function confirmDiscard() {
  if (!composing) return true;
  const ta = composing.querySelector("textarea") as HTMLTextAreaElement;
  const typed = ta.value.trim();
  return !typed || confirm("Discard this message?");
}

// ------------------------------------------------------------------ accounts (mail admins only)
const DOMAIN = () => ORG.domain;
function genPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint32Array(12));
  const chars = Array.from(r, (n) => abc[n % abc.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}
function badgeHtml(text: string, tone = "") { return `<span class="tag${tone ? ` ${tone}` : ""}">${esc(text)}</span>`; }

async function accounts() {
  const box = $(".accounts", shell);
  box.innerHTML = `<div class="acc-head"><button class="btn ghost mtop" type="button" data-menu aria-label="Folders">${icon("menu")}</button><h2>Accounts</h2><span class="sp"></span><button class="btn primary" type="button" data-new>New account</button></div><div class="acc-body"><div class="empty">Loading…</div></div>`;
  let rows: Any[] = [];
  const draw = () => {
    const body = $(".acc-body", box);
    if (!rows.length) { body.innerHTML = `<div class="empty">No accounts yet. Create one for each person or shared address.</div>`; return; }
    body.innerHTML = `<p class="note acc-intro">Everyone signs in at <b>${HOST}</b> with their address and password. The password you set is theirs until you reset it (for example if they forget it). Send them their login details privately.</p>
      <div class="acc-list">${rows.map((m) => `<div class="acc-row" data-id="${esc(m.id)}">
        <div class="acc-who"><b>${esc(m.name)}</b>${m.id === me.id ? ' <span class="note">(you)</span>' : ""}<span>${esc(m.address)}</span></div>
        <div class="acc-tags">${m.disabled ? badgeHtml("Turned off", "red") : !m.has_password ? badgeHtml("No login yet") : m.must_change_password ? badgeHtml("Active", "green") : badgeHtml("Active", "green")}${m.is_admin ? badgeHtml("Mail admin", "blue") : ""}${m.forward_to.length ? `<span class="note">Copies to ${esc(m.forward_to.join(", "))}</span>` : ""}</div>
        <div class="acc-when note">${m.last_login_at ? `Signed in ${esc(when(m.last_login_at))}` : "Never signed in"}</div>
        <div class="acc-acts"><button class="btn" type="button" data-pw>${m.has_password ? "Reset password" : "Give login"}</button><button class="btn ghost" type="button" data-edit>Edit</button></div>
      </div>`).join("")}</div>`;
  };
  const load = async () => { try { rows = (await api("/staff-mail/accounts")).data; draw(); } catch (e) { $(".acc-body", box).innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`; } };
  box.onclick = (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest("[data-new]")) return newAccount(load);
    const row = t.closest(".acc-row") as HTMLElement | null;
    const m = row && rows.find((x) => x.id === row.dataset.id);
    if (!m) return;
    if (t.closest("[data-pw]")) resetPassword(m, load);
    else if (t.closest("[data-edit]")) editAccount(m, load);
  };
  await load();
}

function dialog(html: string, onSubmit: (fd: FormData, form: HTMLFormElement) => Promise<boolean | void>) {
  const bg = h(`<div class="dlg-bg"><form class="dlg" novalidate>${html}<p class="err" aria-live="polite"></p><div class="acts"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="submit" data-ok></button></div></form></div>`);
  const form = bg.querySelector("form") as HTMLFormElement;
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener("click", (ev) => { if (ev.target === bg || (ev.target as HTMLElement).closest("[data-x]")) close(); });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("[data-ok]", form) as HTMLButtonElement, err = $(".err", form);
    btn.disabled = true; err.textContent = "";
    try { if ((await onSubmit(new FormData(form), form)) !== false) close(); } catch (e) { err.textContent = (e as Error).message; }
    btn.disabled = false;
  });
  (form.querySelector("input,textarea") as HTMLInputElement | null)?.focus();
  return form;
}

function loginDetails(address: string, password: string, name: string) {
  const text = `Your ${ORG.name} login\n\nSign in at: https://${HOST}\nEmail: ${address}\nPassword: ${password}\n\nIf you forget it, ask a mail admin to reset it.`;
  const bg = h(`<div class="dlg-bg"><div class="dlg" role="dialog" aria-label="Login details">
    <h3>Login details for ${esc(name)}</h3>
    <p class="note">Send these to them privately (in person, a call or a direct message). This password isn't shown again.</p>
    <div class="creds"><div><span>Sign in at</span><b>${HOST}</b></div><div><span>Email</span><b>${esc(address)}</b></div><div><span>Password</span><b class="pw">${esc(password)}</b></div></div>
    <div class="acts"><button class="btn" type="button" data-copy>Copy details</button><button class="btn primary" type="button" data-x>Done</button></div>
  </div></div>`);
  document.body.append(bg);
  bg.addEventListener("click", async (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest("[data-copy]")) { try { await navigator.clipboard.writeText(text); toast("Copied"); } catch { toast("Couldn't copy: select the details and copy them"); } }
    if (t.closest("[data-x]")) bg.remove();
  });
}

function newAccount(reload: () => void) {
  const pw = genPassword();
  const form = dialog(`<h3>New account</h3>
    <label class="f">Name<input class="t" name="name" maxlength="80" placeholder="Ada Obi, or Support" required></label>
    <label class="f">Email address<span class="addr-in"><input class="t" name="local" placeholder="ada" autocomplete="off" autocapitalize="off" spellcheck="false" required><span>@${DOMAIN()}</span></span></label>
    ${accessFields(pw)}
    <label class="f">Also send a copy of their mail to (optional)<input class="t" name="forward_to" placeholder="someone@gmail.com"></label>
    <label class="chk"><input type="checkbox" name="is_admin"> Mail admin (can manage accounts)</label>`,
    async (fd) => {
      const how = fd.get("how"), password = how === "password" ? String(fd.get("password") || "").trim() : "";
      if (how === "link" && !String(fd.get("send_to") || "").trim()) throw new Error("Enter the email address to send the setup link to");
      const r = await api("/staff-mail/accounts", { method: "POST", body: { name: fd.get("name"), local: fd.get("local"), password: password || null, forward_to: String(fd.get("forward_to") || "").split(/[,\s]+/).filter(Boolean), is_admin: fd.get("is_admin") === "on" } });
      reload();
      if (how === "link") { const x = await api(`/staff-mail/accounts/${r.id}/setup-link`, { method: "POST", body: { send_to: fd.get("send_to") } }); toast(`Setup link sent to ${x.sent_to}`); }
      else if (password) loginDetails(r.address, password, r.name);
      else toast(`${r.address} created. It keeps and forwards mail until you give it a login.`);
    });
  wireAccess(form);
  $("[data-ok]", form).textContent = "Create account";
  // A name fills in the address: "Ada Obi" → ada.obi
  const nm = form.elements.namedItem("name") as HTMLInputElement, lc = form.elements.namedItem("local") as HTMLInputElement;
  let touched = false;
  lc.addEventListener("input", () => { touched = true; });
  nm.addEventListener("input", () => { if (!touched) lc.value = nm.value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 .-]/g, "").trim().replace(/\s+/g, "."); });
}

// How a person gets in: a one-time setup link emailed to an address they can read, or a temporary password to pass on.
function accessFields(pw: string, sendTo = "") {
  return `<fieldset class="how"><legend class="note">How will they get in?</legend>
    <label class="chk"><input type="radio" name="how" value="password" checked> Set their password</label>
    <label class="chk"><input type="radio" name="how" value="link"> Email them a setup link (they choose their own password)</label>
    <label class="chk"><input type="radio" name="how" value="none"> Not yet (the address just keeps and forwards mail)</label>
  </fieldset>
  <label class="f" data-how="link" hidden>Send the link to (their personal or work email)<input class="t" name="send_to" type="email" value="${esc(sendTo)}" placeholder="ada@gmail.com"></label>
  <label class="f" data-how="password">Password (at least 10 characters)<span class="addr-in"><input class="t" name="password" value="${pw}" autocomplete="off" spellcheck="false"><button class="btn" type="button" data-gen>New</button></span></label>`;
}
function wireAccess(form: HTMLFormElement) {
  const sync = () => { const v = (form.querySelector("input[name=how]:checked") as HTMLInputElement)?.value; form.querySelectorAll("[data-how]").forEach((el) => (el as HTMLElement).hidden = (el as HTMLElement).dataset.how !== v); };
  form.addEventListener("change", (ev) => { if ((ev.target as HTMLInputElement).name === "how") sync(); });
  form.addEventListener("click", (ev) => { if ((ev.target as HTMLElement).closest("[data-gen]")) (form.elements.namedItem("password") as HTMLInputElement).value = genPassword(); });
  sync();
}

function resetPassword(m: Any, reload: () => void) {
  const pw = genPassword();
  const form = dialog(`<h3>${m.has_password ? "Reset password" : "Give login"} for ${esc(m.address)}</h3>
    <p class="note">${m.has_password ? "Their old password stops working and they're signed out everywhere." : `This becomes their password for ${HOST}.`}</p>
    ${accessFields(pw, m.forward_to[0] || "")}`,
    async (fd) => {
      if (fd.get("how") === "none") return;
      if (fd.get("how") === "link") {
        const x = await api(`/staff-mail/accounts/${m.id}/setup-link`, { method: "POST", body: { send_to: fd.get("send_to") } });
        toast(`Setup link sent to ${x.sent_to}`); reload(); return;
      }
      const password = String(fd.get("password") || "").trim();
      await api(`/staff-mail/accounts/${m.id}`, { method: "PATCH", body: { password } });
      reload();
      if (m.id === me.id) { toast("Password changed. Sign in again."); setTimeout(signOutLocal, 1200); return; }
      loginDetails(m.address, password, m.name);
    });
  $("[data-ok]", form).textContent = m.has_password ? "Reset password" : "Give login";
  wireAccess(form);
}

function editAccount(m: Any, reload: () => void) {
  const self = m.id === me.id;
  const form = dialog(`<h3>Edit ${esc(m.address)}</h3>
    <label class="f">Name<input class="t" name="name" maxlength="80" value="${esc(m.name)}"></label>
    <label class="f">Also send a copy of their mail to (optional)<input class="t" name="forward_to" value="${esc(m.forward_to.join(", "))}" placeholder="someone@gmail.com"></label>
    <label class="chk"><input type="checkbox" name="is_admin" ${m.is_admin ? "checked" : ""} ${self ? "disabled" : ""}> Mail admin (can manage accounts)</label>
    <label class="chk"><input type="checkbox" name="disabled" ${m.disabled ? "checked" : ""} ${self ? "disabled" : ""}> Turned off (can't sign in; mail to the address is still kept)</label>`,
    async (fd) => {
      const body: Any = { name: fd.get("name"), forward_to: String(fd.get("forward_to") || "").split(/[,\s]+/).filter(Boolean) };
      if (!self) { body.is_admin = fd.get("is_admin") === "on"; body.disabled = fd.get("disabled") === "on"; }
      await api(`/staff-mail/accounts/${m.id}`, { method: "PATCH", body });
      toast("Saved"); reload();
    });
  $("[data-ok]", form).textContent = "Save";
}

// ------------------------------------------------------------------ settings
function settings() {
  const bg = h(`<div class="dlg-bg"><form class="dlg" novalidate aria-label="Settings">
    <h3>Settings</h3>
    <label class="f">Your name (shown to people you email)<input class="t" name="name" maxlength="80"></label>
    <label class="f">Signature (added to every email you send)<textarea class="t" name="signature" rows="4" maxlength="1000"></textarea></label>
    <details><summary>Change password</summary><div style="display:grid;gap:10px;margin-top:10px">
      <label class="f">Current password<input class="t" name="cur" type="password" autocomplete="current-password"></label>
      <label class="f">New password<input class="t" name="p1" type="password" autocomplete="new-password"></label>
      <label class="f">Type it again<input class="t" name="p2" type="password" autocomplete="new-password"></label></div></details>
    <p class="err" aria-live="polite"></p>
    <div class="acts"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="submit">Save</button></div>
  </form></div>`);
  const form = bg.querySelector("form")!;
  (form.elements.namedItem("name") as HTMLInputElement).value = me.name || "";
  (form.elements.namedItem("signature") as HTMLTextAreaElement).value = me.signature || "";
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener("click", (ev) => { if (ev.target === bg || (ev.target as HTMLElement).closest("[data-x]")) close(); });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form), err = $(".err", form);
    err.textContent = "";
    try {
      if (fd.get("p1") || fd.get("cur")) {
        if (fd.get("p1") !== fd.get("p2")) { err.textContent = "The two new passwords don't match"; return; }
        await api("/staff-mail/password", { method: "POST", body: { current: fd.get("cur"), new: fd.get("p1") } });
      }
      const r = await api("/staff-mail/me", { method: "PATCH", body: { name: fd.get("name"), signature: fd.get("signature") } });
      me = { ...me, ...r };
      $(".nm", shell).textContent = me.name;
      close(); toast("Saved");
    } catch (e) { err.textContent = (e as Error).message; }
  });
}

// ------------------------------------------------------------------ go
// A company's page (mail.delivrie.io/acme): find out whose it is first, with its name and domain.
async function boot() {
  if (!APP_PAGES.has(firstSeg) && firstSeg !== "surce" && /^[a-z0-9-]{3,40}$/.test(firstSeg)) {
    try {
      const o = await api(`/staff-mail/org?slug=${encodeURIComponent(firstSeg)}`);
      setOrg({ slug: o.slug, name: o.name, domain: o.domain, base: `/${o.slug}`, mark: "", admin: `a ${o.name.replace(/ Mail$/, "")} mail admin`, custom: true });
      readToken();
    } catch {
      document.title = "Delivrie Mail";
      app.innerHTML = `<div class="signin"><form><img class="mark" src="/assets/mark.svg" alt=""><h1>No sign-in page here</h1><p class="sub">There's no sign-in page at mail.delivrie.io/${esc(firstSeg)}. Check the address with whoever set up your mailbox.</p></form></div>`;
      return;
    }
  }
  const [page, code] = here();
  if (page === "setup" && /^[A-Za-z0-9_-]{20,}$/.test(code || "")) renderSetup(code);
  else if (token) start(); else renderSignIn();
}
boot();
