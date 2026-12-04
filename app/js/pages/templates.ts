import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, toast, errToast, menu, modal, formModal, confirmModal, emptyState, debounce, on, selectHtml, bindSelects } from "../lib/ui.js";
import { renderBlocks, renderVars, blocksToText } from "../lib/blocks.js";
import { mountEditor } from "./editor.js";
import { QUICK, offerUndo, watchAgentEdits } from "../lib/ai-writer.js";
import { LIBRARY, BLANK, CATEGORIES, applyBrand, canBrand, samples } from "../lib/template-library.js";
import { testModal } from "./broadcast-edit.js";

// The team's brand kit when its plan includes one; otherwise templates use neutral styling with the team name.
export const teamBrand = () => (canBrand(state.team?.plan_transactional) ? state.team?.brand || {} : {});
const brandName = () => teamBrand().name || state.team?.name || "Your company";
const fillBrand = (str) => String(str || "").replace(/%BRAND%/g, brandName());
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
// Fill {{var}}, {{{var}}} and {{var|fallback}} with sample values, for the small card previews.
const fillSample = (s, vars: any[] = []) => fillBrand(s).replace(/\{\{\{?\s*([a-zA-Z_]\w*)(?:\s*\|\s*([^}]*))?\s*\}?\}\}/g, (_m, n, fb) => { const v = vars.find((x) => x.name === n); return v?.sample || v?.fallback || fb || n; });
const libOf = (t) => LIBRARY.find((l) => l.id === (t.content?.lib || t.alias));
const catOf = (t) => t.content?.category || libOf(t)?.category || null;

// Figma 1.1 · Gallery: a small drawn preview — brand, subject, a line of text and a button.
const thumb = (subject) => `<div class="tc-thumb"><div class="tc-mini"><span class="tc-b">${esc(brandName().toLowerCase())}</span><b class="ellipsis">${esc(subject || "Untitled")}</b><i></i><span class="tc-btn">Button</span></div></div>`;

export async function gallery(ctx) {
  ctx.crumb("template", "Templates");
  const root = ctx.root;
  let rows = [], tab = CATEGORIES.includes(ctx.query.tab) ? ctx.query.tab : "all", sort = localStorage.getItem("dlv_tpl_sort") || "recent", q = "";
  root.innerHTML = `<div class="page wide e-list tpl-list">
    <div class="page-head"><h1><span data-title>Templates</span> <span class="cnt" data-count></span></h1><div class="actions">
      <button class="ibtn boxed" data-search-btn title="Search">${icon("search", 14)}</button>
      <div class="range-sel">${selectHtml("sort", [{ value: "recent", label: "Recent" }, { value: "name", label: "Name" }, { value: "status", label: "Published first" }], sort)}</div>
      <button class="btn btn-primary btn-sm" data-new>${icon("plus", 12)} Create template</button></div></div>
    <div class="etabs" role="tablist" data-tabs></div>
    <div class="esearch" data-search hidden><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search templates"></div></div>
    <div data-body class="tpl-body"></div></div>`;
  const body = root.querySelector("[data-body]");
  bindSelects(root, (name, v) => { if (name === "sort") { sort = v; try { localStorage.setItem("dlv_tpl_sort", v); } catch {} draw(); } });
  // Each tab holds the team's templates in that category, then the designed templates not used yet.
  const items = (cat) => {
    const mine = rows.filter((t) => cat === "all" || catOf(t) === cat).map((t) => ({ kind: "mine", t }));
    const used = new Set(rows.map((t) => libOf(t)?.id).filter(Boolean));
    const lib = LIBRARY.filter((l) => !used.has(l.id) && (cat === "all" || l.category === cat)).map((l) => ({ kind: "lib", t: l }));
    return [...mine, ...lib];
  };
  function draw() {
    const label = tab === "all" ? "Templates" : tab;
    root.querySelector("[data-tabs]").innerHTML = [["all", "All templates"], ...CATEGORIES.map((c) => [c, c])].map(([k, l]) => `<button type="button" role="tab" class="${k === tab ? "on" : ""}" aria-selected="${k === tab}" data-tab="${k}">${l}<i>${items(k).length}</i></button>`).join("");
    let list = items(tab).filter(({ t }) => !q || `${t.name} ${t.alias || t.id}`.toLowerCase().includes(q));
    const st = (x) => x.kind === "lib" ? 2 : x.t.status === "published" ? 0 : 1;
    if (sort === "name") list.sort((a, b) => a.t.name.localeCompare(b.t.name));
    else if (sort === "status") list.sort((a, b) => st(a) - st(b));
    root.querySelector("[data-title]").textContent = label;
    root.querySelector("[data-count]").textContent = `(${list.length})`;
    if (!list.length) { body.innerHTML = emptyState({ icon: "search", title: "No templates match", desc: "Try a different search." }); return; }
    body.innerHTML = `<div class="tc-grid">${list.map(({ kind, t }) => kind === "mine"
      ? `<a class="tc" href="/templates/${t.id}" data-id="${t.id}">${thumb(fillSample(t.subject, t.variables || []))}<div class="tc-meta"><div class="tc-row"><span class="tc-name ellipsis">${esc(t.name)}</span><button class="ibtn" data-row="${t.id}" aria-label="More">${icon("more", 14)}</button></div><div class="tc-row"><span class="mono tc-alias ellipsis">${esc(t.alias || "no-alias")}</span>${t.status === "published" ? `<span class="badge green">Published</span>` : `<span class="badge outline">Draft</span>`}</div></div></a>`
      : `<button class="tc" data-lib="${t.id}">${thumb(fillSample(t.subject, t.variables))}<div class="tc-meta"><div class="tc-row"><span class="tc-name ellipsis">${esc(t.name)}</span></div><div class="tc-row"><span class="mono tc-alias ellipsis">${esc(t.id)}</span><span class="badge outline dim-b">Template</span></div></div></button>`).join("")}</div>`;
  }
  async function load() {
    const { data, error } = await sb.from("templates").select("id,name,alias,status,published_version,subject,content,variables,updated_at,created_at").eq("team_id", state.team.id).order("updated_at", { ascending: false });
    if (error) throw error; rows = data || []; draw();
  }
  on(root, "click", "[data-tab]", (_e, b) => { tab = b.dataset.tab; history.replaceState({}, "", tab === "all" ? "/templates" : `/templates?tab=${tab}`); draw(); });
  on(root, "click", "[data-search-btn]", () => { const s = root.querySelector("[data-search]"); s.hidden = !s.hidden; if (!s.hidden) s.querySelector("input").focus(); else { q = ""; s.querySelector("input").value = ""; draw(); } });
  root.querySelector("[data-q]").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
  on(root, "click", "[data-new]", () => pickModal(ctx.navigate, tab));
  on(root, "click", "[data-lib]", (_e, b) => useModal(ctx.navigate, LIBRARY.find((l) => l.id === b.dataset.lib)));
  on(root, "click", "[data-row]", (e, btn) => {
    e.preventDefault(); e.stopPropagation(); const t = rows.find((x) => x.id === btn.dataset.row);
    menu(btn, [
      { label: "Edit", icon: "edit", onClick: () => ctx.navigate(`/templates/${t.id}`) },
      { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename template", fields: [{ name: "name", label: "Name", value: t.name }], validate: (v) => v.name, async onSubmit(v) { const { error } = await sb.from("templates").update({ name: v.name }).eq("id", t.id); if (error) throw error; toast("Renamed"); load(); } }) },
      { label: "Duplicate", icon: "copy", onClick: async () => { const { data: full } = await sb.from("templates").select("*").eq("id", t.id).single(); const { error } = await sb.from("templates").insert({ team_id: full.team_id, name: full.name + " (copy)", from: full.from, reply_to: full.reply_to, subject: full.subject, content: full.content, variables: full.variables, status: "draft", created_by: state.user.id }); if (error) return errToast(error); toast("Template duplicated"); load(); } },
      { label: "Move to", icon: "folder", sub: true, onClick: () => formModal({ title: "Move template", fields: [{ name: "cat", label: "Category", type: "select", value: catOf(t) || "", options: [{ value: "", label: "No category" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))] }], submit: "Move", async onSubmit(v) { const content = { ...(t.content || {}), category: v.cat || null }; const { error } = await sb.from("templates").update({ content }).eq("id", t.id); if (error) throw error; t.content = content; draw(); toast(v.cat ? `Moved to ${v.cat}` : "Category removed"); } }) },
      { label: "Copy ID", icon: "copy", onClick: () => navigator.clipboard.writeText(t.id).then(() => toast("ID copied")) },
      { sep: true },
      { label: "Delete", icon: "trash", danger: true, onClick: async () => { if (!(await confirmModal({ title: "Delete template", desc: `Emails sent with “${esc(t.name)}” stay in your logs, but API calls that reference it will fail.`, confirm: "Delete", typed: t.name }))) return; const { error } = await sb.from("templates").delete().eq("id", t.id); if (error) return errToast(error); toast("Template deleted"); load(); } },
    ], { align: "right" });
  });
  if (ctx.query.new) { history.replaceState({}, "", "/templates"); pickModal(ctx.navigate, tab); }
  await load();
}

// Create template: pick a starting point (blank or a designed one), then Figma 1.3 · Use template.
function pickModal(navigate, startCat = "all") {
  const all = [BLANK, ...LIBRARY];
  let cat = CATEGORIES.includes(startCat) ? startCat : "All";
  modal({ title: "Create template", size: "tpl-gallery", body: `<div class="tg-top"><div class="seg-tabs" style="margin:0">${["All", ...CATEGORIES].map((c) => `<button class="seg-tab ${c === cat ? "on" : ""}" data-cat="${c}">${c}</button>`).join("")}</div></div><div class="tg-grid" data-grid></div>`,
    onMount(m, close) {
      const grid = m.querySelector("[data-grid]");
      const draw = () => {
        const list = all.filter((t) => cat === "All" || t.category === cat || t.id === "blank");
        grid.innerHTML = list.map((t) => `<button class="tg-card" data-pick="${t.id}"><div class="tg-thumb"><iframe sandbox tabindex="-1" data-thumb="${t.id}"></iframe></div><div class="tg-meta"><div class="tg-name">${esc(t.name)}</div><div class="tg-desc">${esc(t.desc)}</div></div></button>`).join("");
        list.forEach((t) => { grid.querySelector(`[data-thumb="${t.id}"]`).srcdoc = renderVars(renderBlocks(applyBrand(t.content, teamBrand(), state.team?.name), {}), samples(t), t.variables); });
      };
      draw();
      on(m, "click", "[data-cat]", (_e, b) => { cat = b.dataset.cat; m.querySelectorAll("[data-cat]").forEach((x) => x.classList.toggle("on", x === b)); draw(); });
      on(m, "click", "[data-pick]", (_e, b) => { close(); useModal(navigate, all.find((x) => x.id === b.dataset.pick)); });
    } });
}

const CAT_ICON = { Account: "user", Security: "lock", Billing: "credit-card", Commerce: "package", Marketing: "send", Start: "template" };
function useModal(navigate, t) {
  if (!t) return;
  const blank = t.id === "blank";
  const content = applyBrand(t.content, teamBrand(), state.team?.name);
  modal({ title: "", size: "tpl-use", body: `<div class="tu-head"><span class="tu-ic">${icon(CAT_ICON[t.category] || "template", 14)}</span><div><b>${esc(t.name)}</b><p>${esc(t.desc)}</p></div><button class="ibtn" data-x aria-label="Close">${icon("x", 15)}</button></div>
    <div class="tu-body"><div class="tu-prev"><iframe sandbox tabindex="-1" data-prev></iframe></div>
    <form class="tu-form" novalidate><div class="field"><label for="tu-n">Name</label><input class="input" id="tu-n" value="${esc(blank ? "Untitled template" : t.name)}"></div>
    <div class="field"><label for="tu-a">Alias</label><input class="input mono" id="tu-a" value="${esc(blank ? "" : t.id)}" placeholder="order-confirmation"></div>
    ${t.variables?.length ? `<div class="field"><label>Variables</label><div class="tu-vars">${t.variables.map((v) => `<span class="mono">{{${esc(v.name)}}}</span>`).join("")}</div></div>` : ""}</form></div>`,
    foot: `<button class="btn btn-secondary" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Use template</button>`,
    onMount(m, close) {
      m.querySelector("[data-prev]").srcdoc = renderVars(renderBlocks(content, {}), samples(t), t.variables);
      const n = m.querySelector("#tu-n"), a = m.querySelector("#tu-a");
      let touched = !blank;
      n.addEventListener("input", () => { if (!touched || blank) a.value = slug(n.value); });
      a.addEventListener("input", () => { touched = true; a.value = a.value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"); });
      m.querySelector("[data-x]").onclick = () => close();
      const go = async () => {
        const ok = m.querySelector("[data-ok]"); ok.disabled = true;
        const row = { team_id: state.team.id, name: n.value.trim() || t.name, alias: a.value.trim() || null, subject: fillBrand(t.subject) || null,
          content: { ...content, ...(blank ? {} : { lib: t.id, category: t.category }) }, variables: (t.variables || []).map(({ name, type, fallback, sample }) => ({ name, type, fallback, sample })), status: "draft", created_by: state.user.id };
        let { data, error } = await sb.from("templates").insert(row).select("id").single();
        if (error && /duplicate|unique/i.test(error.message) && row.alias) { ({ data, error } = await sb.from("templates").insert({ ...row, alias: `${row.alias}-${Math.random().toString(36).slice(2, 6)}` }).select("id").single()); }
        if (error) { ok.disabled = false; return errToast(error); }
        close(true); navigate(`/templates/${data.id}`);
      };
      m.querySelector("[data-ok]").onclick = go;
      m.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); go(); });
      n.focus(); n.select();
    } });
}

// Where a variable's value comes from, as Figma labels it.
const CONTACT_VARS = ["first_name", "last_name", "email", "name", "company"];
const sourceOf = (n) => CONTACT_VARS.includes(n) ? "Contact" : ["unsubscribe_url", "preferences_url"].includes(n) ? "Delivrie" : "Event data";
const usedVars = (t) => [...new Set([...(JSON.stringify(t.content || {}) + " " + (t.subject || "")).matchAll(/\{\{\{?\s*([a-zA-Z_]\w*)/g)].map((m) => m[1]))];
const fmtDay = (d) => new Date(d).toLocaleDateString([], { month: "short", day: "numeric" });

// Figma 1.4 · Editor, 2.x variables, 3.x AI, 4.x publish and versions, 6.x HTML.
export async function editor(ctx) {
  const id = ctx.params.id;
  const [{ data: t, error }, { data: domains }, { data: vers }] = await Promise.all([
    sb.from("templates").select("*").eq("id", id).maybeSingle(),
    sb.from("domains").select("name,status").eq("team_id", state.team.id).eq("status", "verified"),
    sb.from("template_versions").select("id,version,created_at,created_by_name,snapshot").eq("template_id", id).order("version", { ascending: false }),
  ]);
  if (error) throw error;
  if (!t) { toast("Template not found", "err"); return ctx.navigate("/templates", { replace: true }); }
  let versions = vers || [];
  ctx.crumb("template", t.name);
  document.title = `${t.name} · Delivrie`;
  t.variables ||= [];
  const root = ctx.root;
  const isHtml = () => t.content?.blocks?.length === 1 && t.content.blocks[0].type === "html" && t.content.html_mode;
  let mode: "visual" | "html" = isHtml() ? "html" : "visual";
  let pane: "template" | "vars" | "versions" | "rewrite" = "template";
  let pickV = null;
  root.innerHTML = `<div class="page te">
    <div class="page-head te-head editor-top"><h1 class="te-title"><input class="te-name" data-name value="${esc(t.name)}" size="${Math.max(6, t.name.length)}" aria-label="Template name"></h1><span data-state></span><span class="mono te-alias" data-alias-label></span><span class="dim te-saved" data-saved></span>
      <div class="actions" data-acts></div></div>
    <div class="te-main"><div class="te-canvas" data-canvas><div class="te-live" data-live hidden></div><div class="editor-doc te-doc" data-docwrap><div data-editor></div></div><div class="te-html" data-htmlwrap hidden></div><div class="te-vprev" data-vprev hidden></div></div>
    <aside class="te-panel"><div class="inspector hidden" data-insp></div><div class="te-pane" data-pane></div></aside></div></div>`;
  const $ = (s) => root.querySelector(s);
  const latest = () => versions[0];
  const dirty = () => !latest() || new Date(t.updated_at) > new Date(latest().created_at);
  const drawState = () => {
    $("[data-state]").innerHTML = pane === "versions" ? (t.status === "published" ? `<span class="badge green">Published</span>` : `<span class="badge outline">Draft</span>`)
      : t.status === "published" && !dirty() ? `<span class="badge green">Published</span>` : t.status === "published" ? `<span class="badge yellow">Unpublished changes</span>` : `<span class="badge outline">Draft</span>`;
    $("[data-alias-label]").textContent = t.alias || "";
  };
  const drawActs = () => {
    $("[data-acts]").innerHTML = pane === "versions"
      ? `<button class="btn btn-secondary btn-sm" data-compare ${pickV ? "" : "disabled"}>Compare</button><button class="btn btn-primary btn-sm" data-restore ${pickV && !(pickV.version === latest()?.version && !dirty()) ? "" : "disabled"}>Restore${pickV ? ` v${pickV.version}` : ""}</button>`
      : `<div class="seg te-mode"><button class="${mode === "visual" ? "on" : ""}" data-mode="visual">Visual</button><button class="${mode === "html" ? "on" : ""}" data-mode="html">HTML</button></div>
         <button class="btn btn-ghost btn-sm" data-versions>${icon("clock", 13)} Versions</button><button class="btn btn-secondary btn-sm" data-test>Send test</button><button class="btn btn-primary btn-sm" data-publish>Publish</button>`;
  };

  // ------------------------------------------------------------ saving
  let patch = {};
  const saved = $("[data-saved]");
  const flush = async () => {
    const p = patch; patch = {}; if (!Object.keys(p).length) return;
    saved.textContent = "Saving…";
    const now = new Date().toISOString();
    const { error: e } = await sb.from("templates").update({ ...p, updated_at: now }).eq("id", id);
    if (e) { saved.textContent = "Not saved"; errToast(e.message.includes("duplicate") ? new Error("That alias is already used by another template") : e); return; }
    t.updated_at = now; saved.textContent = "Saved"; drawState(); setTimeout(() => { if (saved.textContent === "Saved") saved.textContent = ""; }, 2000);
  };
  const saveSoon = debounce(flush, 700);
  const set = (k, v) => { t[k] = v; patch[k] = v; saved.textContent = "Editing…"; saveSoon(); };
  const createVariable = (seed?) => variableModal(seed).then((v) => { if (!v || v === true) return null; t.variables = [...t.variables.filter((x) => x.name !== v.name), v]; set("variables", t.variables); if (pane === "vars") drawPane(); return v; });

  // ------------------------------------------------------------ visual editor
  const ed = mountEditor($("[data-editor]"), { doc: t.content, mode: "template", vars: () => t.variables.map((v) => ({ name: v.name, label: v.name, type: sourceOf(v.name) })), createVariable, inspectorHost: $("[data-insp]"),
    onChange: (doc) => set("content", { ...doc, lib: t.content?.lib, category: t.content?.category }), onAiRewrite: (ids) => openRewrite(ids) });
  const setMeta = (m, persist = true) => { if (m.subject === undefined) return; t.subject = m.subject; if (persist) set("subject", m.subject || null); if (pane === "template") drawPane(); };
  const ai = { ed, kind: "template" as const, id, getMeta: () => ({ subject: t.subject }), setMeta, vars: () => t.variables.map((v) => v.name) };
  // Figma 3.2 · Agent editing live: the agent's change and an Undo, above the card.
  watchAgentEdits(root, { ...ai, table: "templates", initial: t.agent_edit, hasPending: () => Object.keys(patch).length > 0, onApplied: (row) => {
    t.content = row.content; t.subject = row.subject; t.updated_at = row.updated_at; drawState();
    const live = $("[data-live]");
    live.innerHTML = `<span class="te-av">${esc((row.agent_edit?.by || "A")[0])}</span><span>${esc(row.agent_edit?.by || "An agent")} is editing via MCP${row.agent_edit?.summary ? ` · ${esc(row.agent_edit.summary)}` : ""}</span><button class="btn btn-ghost btn-sm" data-live-undo>Undo</button>`;
    live.hidden = false; clearTimeout((live as any)._t); (live as any)._t = setTimeout(() => (live.hidden = true), 30_000);
    // The pill above the card carries the Undo, so the shared bottom bar stays out of sight.
    setTimeout(() => document.querySelector(".ai-undo")?.classList.add("te-hide"), 0);
  } });
  $(".ai-live")?.remove();
  on(root, "click", "[data-live-undo]", () => { (document.querySelector(".ai-undo [data-undo]") as HTMLElement)?.click(); $("[data-live]").hidden = true; });

  // Several blocks selected → Figma 3.1 · Rewrite blocks in the panel.
  $("[data-canvas]").addEventListener("click", () => setTimeout(() => {
    const n = ed.selectedIds().length;
    if (n > 1 && pane !== "rewrite") openRewrite(ed.selectedIds());
    else if (n <= 1 && pane === "rewrite") { pane = "template"; drawPane(); }
  }, 0));
  let rewriteIds: string[] = [];
  function openRewrite(ids: string[]) { rewriteIds = ids?.length ? ids : ed.selectedIds(); pane = "rewrite"; $("[data-insp]").classList.add("hidden"); drawPane(); }

  // ------------------------------------------------------------ HTML mode (Figma 6.2)
  const htmlWrap = $("[data-htmlwrap]");
  const drawHtml = () => {
    const src = t.content?.blocks?.[0]?.html || "";
    htmlWrap.innerHTML = `<div class="te-code"><div class="te-ln" data-ln></div><textarea class="mono" data-src spellcheck="false">${esc(src)}</textarea></div>
      <div class="te-prev"><p class="dim">Preview · updates as you type</p><iframe sandbox data-hprev></iframe></div>`;
    const ta = htmlWrap.querySelector("[data-src]"), ln = htmlWrap.querySelector("[data-ln]"), fr = htmlWrap.querySelector("[data-hprev]");
    const sample = () => Object.fromEntries(t.variables.map((v) => [v.name, v.sample || v.fallback || `{{${v.name}}}`]));
    const paint = () => { ln.textContent = ta.value.split("\n").map((_, i) => i + 1).join("\n"); fr.srcdoc = renderVars(renderBlocks(t.content, { subject: t.subject }), sample(), t.variables); };
    const save = debounce(() => { t.content = { ...t.content, blocks: [{ ...t.content.blocks[0], html: ta.value }] }; set("content", t.content); paint(); }, 300);
    ta.addEventListener("input", () => { ln.textContent = ta.value.split("\n").map((_, i) => i + 1).join("\n"); save(); });
    ta.addEventListener("scroll", () => { ln.scrollTop = ta.scrollTop; });
    ta.addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input")); } });
    paint();
  };
  const showMode = () => {
    const html = mode === "html";
    $("[data-docwrap]").hidden = html; htmlWrap.hidden = !html;
    $("[data-canvas]").classList.toggle("html", html);
    if (html) drawHtml();
  };
  async function toHtml() {
    if (isHtml()) { mode = "html"; drawActs(); showMode(); return; }
    if (!(await confirmModal({ title: "Switch to HTML", desc: "The blocks become one HTML block you edit by hand. You can’t switch this template back to blocks, but earlier versions stay in Versions.", confirm: "Switch to HTML", danger: false }))) return;
    await flush();
    const full = renderBlocks(ed.getDoc(), { subject: t.subject });
    const inner = new DOMParser().parseFromString(full, "text/html").body.innerHTML.trim();
    t.content = { page: { ...(ed.getDoc().page || {}), layout: "plain", width: 600 }, blocks: [{ id: "html1", type: "html", html: inner }], html_mode: true, lib: t.content?.lib, category: t.content?.category };
    set("content", t.content); mode = "html"; drawActs(); showMode();
  }

  // ------------------------------------------------------------ right panel
  function drawPane() {
    const p = $("[data-pane]");
    $("[data-vprev]").hidden = pane !== "versions" || !pickV;
    $("[data-docwrap]").style.display = pane === "versions" && pickV ? "none" : "";
    if (pane === "versions" && pickV) htmlWrap.hidden = true; else if (mode === "html") htmlWrap.hidden = false;
    drawState(); drawActs();
    if (pane === "template") {
      const used = usedVars(t);
      p.innerHTML = `<h3>Template</h3>
        <div class="field"><label for="te-s">Subject</label><textarea class="input te-ta" id="te-s" data-f="subject" rows="2" placeholder="Type {{ to insert a variable">${esc(t.subject || "")}</textarea></div>
        <div class="field"><label for="te-f">From</label><input class="input" id="te-f" data-f="from" placeholder="${esc(brandName())} <hello@${esc(domains?.[0]?.name || "yourdomain.com")}>" value="${esc(t.from || "")}"></div>
        <div class="field"><label for="te-a">Alias</label><input class="input" id="te-a" data-f="alias" placeholder="order-confirmation" value="${esc(t.alias || "")}"><div class="hint">Your code sends with this name.</div></div>
        <div class="field"><label for="te-r">Reply-to</label><input class="input" id="te-r" data-f="reply_to" placeholder="Optional" value="${esc(t.reply_to || "")}"></div>
        <button class="te-link" data-pane-go="vars">${icon("code", 13)} Variables <span class="dim">${used.length} in use</span>${icon("chevron-right", 12)}</button>`;
      p.querySelectorAll("[data-f]").forEach((inp) => inp.addEventListener("input", () => {
        let v = inp.value;
        if (inp.dataset.f === "alias") { v = v.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"); inp.value = v; }
        set(inp.dataset.f, v.trim() || null); if (inp.dataset.f === "alias") drawState();
      }));
      const subj = p.querySelector("#te-s");
      subj.addEventListener("input", () => {
        if (!subj.value.slice(0, subj.selectionStart).endsWith("{{")) return;
        varMenu(subj, (name) => { const at = subj.selectionStart; subj.value = subj.value.slice(0, at - 2) + `{{{${name}}}}` + subj.value.slice(at); set("subject", subj.value); subj.focus(); });
      });
    } else if (pane === "vars") {
      // Figma 2.3 · Variables in use
      const used = usedVars(t).filter((n) => !["unsubscribe_url", "preferences_url"].includes(n));
      const def = (n) => t.variables.find((v) => v.name === n);
      p.innerHTML = `<div class="te-ph"><button class="ibtn" data-pane-go="template" aria-label="Back">${icon("arrow-left", 14)}</button><h3>Variables in use</h3></div>
        ${used.length ? used.map((n) => `<button class="te-var" data-var="${esc(n)}"><span class="row"><span class="mono">{{${esc(n)}}}</span><span class="dim">${sourceOf(n)}</span></span><span class="fb">Fallback: ${esc(def(n)?.fallback || "—")}${def(n) ? "" : ` · <span class="warn">not defined</span>`}</span></button>`).join("") : `<p class="dim te-empty">No variables yet. Type <span class="mono">{{</span> in the email or subject to insert one.</p>`}
        <button class="btn btn-secondary btn-sm" data-newvar>${icon("plus", 13)} Create variable</button>
        ${t.variables.filter((v) => !used.includes(v.name)).length ? `<p class="dim te-sub">Defined but not used: ${t.variables.filter((v) => !used.includes(v.name)).map((v) => `<span class="mono">${esc(v.name)}</span>`).join(", ")}</p>` : ""}`;
    } else if (pane === "versions") {
      // Figma 4.3 · Version history
      p.innerHTML = `<div class="te-ph"><button class="ibtn" data-pane-go="template" aria-label="Back">${icon("arrow-left", 14)}</button><h3>Version history</h3></div>
        ${dirty() ? `<button class="te-ver ${!pickV ? "on" : ""}" data-ver="draft"><span class="vn">Draft</span><span><b>Current draft</b><small>${esc(ago(t.updated_at))}</small></span></button>` : ""}
        ${versions.length ? versions.map((v, i) => `<button class="te-ver ${pickV?.version === v.version ? "on" : ""}" data-ver="${v.version}"><span class="vn">v${v.version}</span><span><b>${i === 0 && t.status === "published" ? `Published · ${esc(ago(v.created_at))}` : fmtDay(v.created_at)}</b><small>${esc(v.created_by_name || "Someone on your team")}</small></span></button>`).join("") : `<p class="dim te-empty">Nothing published yet. Each publish saves a version you can come back to.</p>`}`;
    } else if (pane === "rewrite") {
      // Figma 3.1 · Rewrite blocks
      const n = rewriteIds.length;
      p.innerHTML = `<div class="te-ph"><span class="te-spark">${icon("sparkle", 14)}</span><h3>Rewrite ${n ? `${n} block${n === 1 ? "" : "s"}` : "the email"}</h3></div>
        <div class="te-pills">${QUICK.map(([l], i) => `<button class="pill" data-q="${i}">${esc(l)}</button>`).join("")}</div>
        <div class="field"><label for="te-ins">Or tell it what to change</label><input class="input" id="te-ins" data-ins placeholder="Add a line about free returns"></div>
        <button class="btn btn-primary btn-block" data-rewrite>${icon("sparkle", 13)} Rewrite</button><p class="dim te-sub">Shift-click blocks to add them.</p>`;
      let pick = -1;
      on(p, "click", "[data-q]", (_e, b) => { pick = pick === +b.dataset.q ? -1 : +b.dataset.q; p.querySelectorAll("[data-q]").forEach((x) => x.classList.toggle("on", +x.dataset.q === pick)); });
      const go = async (btn) => {
        const ins = p.querySelector("[data-ins]").value.trim();
        const instruction = [pick >= 0 ? QUICK[pick][1] : "", ins].filter(Boolean).join(" ");
        if (!instruction) return toast("Pick a style or say what to change", "err");
        const doc = ed.getDoc();
        const blocks = rewriteIds.length ? doc.blocks.filter((b) => rewriteIds.includes(b.id)) : doc.blocks.filter((b) => !["footer", "logo", "spacer", "divider", "html"].includes(b.type));
        btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Rewriting`;
        try {
          const rest = blocksToText({ ...doc, blocks: doc.blocks.filter((b) => !blocks.includes(b)) });
          const r = await api("POST", "/ai/rewrite", { blocks, instruction, kind: "template", subject: t.subject, context: rest.slice(0, 5000) });
          ed.replaceBlocks(blocks.map((b) => b.id), r.blocks);
          offerUndo(`Rewrote ${blocks.length === 1 ? "1 block" : `${blocks.length} blocks`}`, () => { ed.setDoc(doc); (ed as any).changedNow?.(); });
          ed.deselect(); pane = "template"; drawPane();
        } catch (e) { errToast(e); btn.disabled = false; btn.innerHTML = `${icon("sparkle", 13)} Rewrite`; }
      };
      p.querySelector("[data-rewrite]").addEventListener("click", (e) => go(e.currentTarget));
      p.querySelector("[data-ins]").addEventListener("keydown", (e) => { if (e.key === "Enter") go(p.querySelector("[data-rewrite]")); });
    }
  }
  const varMenu = (anchor, ins) => menu(anchor, [{ header: "Insert variable" }, ...t.variables.map((v) => ({ label: `{{${v.name}}}`, right: sourceOf(v.name), onClick: () => ins(v.name) })), { sep: true }, { label: "Create variable", icon: "plus", onClick: async () => { const v = await createVariable(); if (v) ins(v.name); } }], { width: 260 });
  const showVersion = (v) => {
    pickV = v;
    if (v) { const sample = Object.fromEntries(t.variables.map((x) => [x.name, x.sample || x.fallback || `{{${x.name}}}`])); $("[data-vprev]").innerHTML = `<iframe sandbox></iframe>`; $("[data-vprev] iframe").srcdoc = renderVars(renderBlocks(v.snapshot?.content || { blocks: [] }, { subject: v.snapshot?.subject }), sample, v.snapshot?.variables || t.variables); }
    drawPane();
  };

  on(root, "click", "[data-pane-go]", (_e, b) => { pane = b.dataset.paneGo; if (pane !== "versions") pickV = null; drawPane(); });
  on(root, "click", "[data-versions]", () => { pane = "versions"; ed.deselect(); showVersion(dirty() ? null : versions[0] || null); });
  on(root, "click", "[data-ver]", (_e, b) => showVersion(b.dataset.ver === "draft" ? null : versions.find((v) => v.version === +b.dataset.ver)));
  on(root, "click", "[data-var]", async (_e, b) => {
    const n = b.dataset.var, i = t.variables.findIndex((v) => v.name === n);
    const v = await variableModal(i >= 0 ? t.variables[i] : { name: n }); if (!v || v === true) return;
    if (i >= 0) t.variables[i] = v; else t.variables.push(v);
    set("variables", [...t.variables]); drawPane();
  });
  on(root, "click", "[data-newvar]", () => createVariable());
  on(root, "click", "[data-mode]", (_e, b) => { if (b.dataset.mode === mode) return; if (b.dataset.mode === "html") toHtml(); else if (isHtml()) toast("This template is HTML now. Restore an earlier version in Versions to get its blocks back.", "info", 5000); else { mode = "visual"; drawActs(); showMode(); } });
  on(root, "click", "[data-test]", async () => { await flush(); testModal(id, "template"); });
  on(root, "click", "[data-compare]", () => {
    if (!pickV) return;
    const sample = Object.fromEntries(t.variables.map((x) => [x.name, x.sample || x.fallback || `{{${x.name}}}`]));
    modal({ title: `Compare v${pickV.version} with the current draft`, size: "wide", body: `<div class="te-cmp"><div><p class="dim">v${pickV.version} · ${esc(pickV.snapshot?.subject || "")}</p><iframe sandbox data-a></iframe></div><div><p class="dim">Current draft · ${esc(t.subject || "")}</p><iframe sandbox data-b></iframe></div></div>`,
      onMount(m) { m.querySelector("[data-a]").srcdoc = renderVars(renderBlocks(pickV.snapshot?.content || { blocks: [] }, {}), sample, t.variables); m.querySelector("[data-b]").srcdoc = renderVars(renderBlocks(t.content, {}), sample, t.variables); } });
  });
  on(root, "click", "[data-restore]", async () => {
    if (!pickV) return;
    // Figma 4.4 · Restore v6
    if (!(await confirmModal({ title: `Restore v${pickV.version}?`, desc: "It replaces the current draft. Code keeps sending the published version until you publish again.", confirm: `Restore v${pickV.version}`, danger: false }))) return;
    const snap = pickV.snapshot || {};
    Object.assign(patch, { subject: snap.subject, from: snap.from, reply_to: snap.reply_to, content: snap.content, variables: snap.variables || [] });
    Object.assign(t, patch); await flush(); toast(`Restored v${pickV.version} as a draft`);
    ctx.navigate(`/templates/${id}`, { replace: true });
  });
  on(root, "click", "[data-publish]", async () => {
    await flush();
    // Figma 4.1 · Publish
    const next = (latest()?.version || 0) + 1;
    const used = usedVars(t).filter((n) => !["unsubscribe_url", "preferences_url"].includes(n));
    const warns = [];
    if (!t.subject) warns.push("Add a subject before publishing.");
    const noFb = used.filter((n) => !t.variables.find((x) => x.name === n)?.fallback);
    const vlist = (ns) => ns.slice(0, 4).map((n) => `<span class="mono">{{{${esc(n)}}}}</span>`).join(", ") + (ns.length > 4 ? ` and ${ns.length - 4} more` : "");
    if (noFb.length) warns.push(`${vlist(noFb)} ${noFb.length === 1 ? "has" : "have"} no fallback. Missing values become empty.`);
    modal({ title: "", size: "te-pub", body: `<div class="tu-head"><span class="tu-ic">${icon("send", 14)}</span><div><b>Publish “${esc(t.name)}”?</b><p>Code sending with ${t.alias ? `<span class="mono">${esc(t.alias)}</span>` : "this template’s ID"} uses this version right away.</p></div></div>${warns.map((w) => `<div class="te-warn">${icon("alert", 13)}<span>${w}</span></div>`).join("")}`,
      foot: `<button class="btn btn-secondary" data-cancel>Cancel</button><button class="btn btn-primary" data-ok ${t.subject ? "" : "disabled"}>Publish v${next}</button>`,
      onMount(m, close) { m.querySelector("[data-ok]").onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `/templates/${id}/publish`); close(true);
        // Figma 4.2 · Published
        toast(`Published v${r.version}. Code using ${t.alias || "this template"} sends it now.`, "ok"); t.status = "published"; t.published_version = r.version;
        const { data: vs } = await sb.from("template_versions").select("id,version,created_at,created_by_name,snapshot").eq("template_id", id).order("version", { ascending: false }); versions = vs || versions; drawPane();
      } catch (err) { errToast(err); b.disabled = false; } }; } });
  });
  root.querySelector("[data-name]").addEventListener("input", (e) => { e.target.size = Math.max(6, e.target.value.length); set("name", e.target.value || "Untitled"); });
  // Keep the panel in step with the block inspector: a selected block shows its settings, otherwise the template.
  new MutationObserver(() => { const shown = !$("[data-insp]").classList.contains("hidden"); $("[data-pane]").hidden = shown && pane !== "rewrite"; if (shown && pane === "rewrite") $("[data-insp]").classList.add("hidden"); }).observe($("[data-insp]"), { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("keydown", function k(e) {
    if (!document.body.contains($("[data-editor]"))) { document.removeEventListener("keydown", k); ed.destroy(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); flush(); }
  });
  drawPane(); showMode();
}

function variableModal(v: { name?: string; type?: string; fallback?: string; [k: string]: any } = {}) {
  // Figma 2.2 · Create variable
  return formModal({ title: v.type ? "Edit variable" : "Create variable", fields: [
    { name: "name", label: "Name", value: v.name, placeholder: "first_name", mono: true, hint: "Letters, numbers and underscores. Used as {{{name}}}." },
    { name: "type", label: "Type", type: "select", value: v.type || "string", options: [{ value: "string", label: "Text" }, { value: "number", label: "Number" }] },
    { name: "fallback", label: "Fallback", value: v.fallback, optional: true, placeholder: "Used when the value isn’t passed" },
    { name: "sample", label: "Preview value", value: v.sample, optional: true, placeholder: "Shown in previews and tests" },
  ], submit: v.type ? "Save" : "Create variable", validate: (x) => /^[a-zA-Z_][\w]*$/.test(x.name), onSubmit: async (x) => x });
}
