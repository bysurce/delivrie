import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, toast, errToast, menu, modal, formModal, confirmModal, emptyState, debounce, on, selectHtml, bindSelects } from "../lib/ui.js";
import { shrinkImage } from "../lib/images.js";
import { renderBlocks, renderVars, blocksToText, renderHeader, HEADER_LAYOUTS } from "../lib/blocks.js";
import { mountEditor, newBlock, headerDefaults } from "./editor.js";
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
  let rows = [], folders = [], tab = CATEGORIES.includes(ctx.query.tab) || /^f:/.test(ctx.query.tab || "") ? ctx.query.tab : "all", sort = localStorage.getItem("dlv_tpl_sort") || "recent", q = "";
  root.innerHTML = `<div class="page wide e-list tpl-list">
    <div class="page-head"><h1><span data-title>Templates</span> <span class="cnt" data-count></span></h1><div class="actions">
      <a class="btn btn-ghost btn-sm" href="/templates/headers">${icon("template", 13)} Header blocks</a>
      <button class="ibtn boxed" data-search-btn title="Search">${icon("search", 14)}</button>
      <div class="range-sel">${selectHtml("sort", [{ value: "recent", label: "Recent" }, { value: "name", label: "Name" }, { value: "status", label: "Published first" }], sort)}</div>
      <button class="ibtn boxed" data-folder-menu title="Folder actions" hidden>${icon("more", 14)}</button>
      <button class="btn btn-primary btn-sm" data-new>${icon("plus", 12)} Create template</button></div></div>
    <div class="etabs" role="tablist" data-tabs></div>
    <div class="esearch" data-search hidden><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search templates"></div></div>
    <div data-body class="tpl-body"></div></div>`;
  const body = root.querySelector("[data-body]");
  bindSelects(root, (name, v) => { if (name === "sort") { sort = v; try { localStorage.setItem("dlv_tpl_sort", v); } catch {} draw(); } });
  // Each tab holds the team's templates in that category, then the designed templates not used yet.
  const folderOf = (k) => folders.find((f) => `f:${f.id}` === k);
  const items = (cat) => {
    // A folder holds only the team's own templates.
    if (/^f:/.test(cat)) return rows.filter((t) => `f:${t.folder_id}` === cat).map((t) => ({ kind: "mine", t }));
    const mine = rows.filter((t) => cat === "all" || catOf(t) === cat).map((t) => ({ kind: "mine", t }));
    const used = new Set(rows.map((t) => libOf(t)?.id).filter(Boolean));
    const lib = LIBRARY.filter((l) => !used.has(l.id) && (cat === "all" || l.category === cat)).map((l) => ({ kind: "lib", t: l }));
    return [...mine, ...lib];
  };
  function draw() {
    if (/^f:/.test(tab) && !folderOf(tab)) tab = "all";
    const label = tab === "all" ? "Templates" : folderOf(tab)?.name || tab;
    root.querySelector("[data-tabs]").innerHTML = [["all", "All templates"], ...CATEGORIES.map((c) => [c, c]), ...folders.map((f) => [`f:${f.id}`, f.name, true])].map(([k, l, isF]) => `<button type="button" role="tab" class="${k === tab ? "on" : ""}" aria-selected="${k === tab}" data-tab="${esc(k)}">${isF ? icon("folder", 12) : ""}${esc(l)}<i>${items(k).length}</i></button>`).join("")
      + `<button type="button" class="tpl-newfolder" data-new-folder>${icon("plus", 12)}New folder</button>`;
    (root.querySelector("[data-folder-menu]") as HTMLElement).hidden = !/^f:/.test(tab);
    let list = items(tab).filter(({ t }) => !q || `${t.name} ${t.alias || t.id}`.toLowerCase().includes(q));
    const st = (x) => x.kind === "lib" ? 2 : x.t.status === "published" ? 0 : 1;
    if (sort === "name") list.sort((a, b) => a.t.name.localeCompare(b.t.name));
    else if (sort === "status") list.sort((a, b) => st(a) - st(b));
    root.querySelector("[data-title]").textContent = label;
    root.querySelector("[data-count]").textContent = `(${list.length})`;
    if (!list.length) { body.innerHTML = /^f:/.test(tab) && !q ? emptyState({ icon: "folder", title: "This folder is empty", desc: "Open a template’s menu (⋯) and choose Move to folder." }) : emptyState({ icon: "search", title: "No templates match", desc: "Try a different search." }); return; }
    body.innerHTML = `<div class="tc-grid">${list.map(({ kind, t }) => kind === "mine"
      ? `<a class="tc" href="/templates/${t.id}" data-id="${t.id}">${thumb(fillSample(t.subject, t.variables || []))}<div class="tc-meta"><div class="tc-row"><span class="tc-name ellipsis">${esc(t.name)}</span><button class="ibtn" aria-label="More actions" data-row="${t.id}" aria-label="More">${icon("more", 14)}</button></div><div class="tc-row"><span class="mono tc-alias ellipsis">${esc(t.alias || "no-alias")}</span>${t.status === "published" ? `<span class="badge green">Published</span>` : `<span class="badge outline">Draft</span>`}</div></div></a>`
      : `<button class="tc" data-lib="${t.id}">${thumb(fillSample(t.subject, t.variables))}<div class="tc-meta"><div class="tc-row"><span class="tc-name ellipsis">${esc(t.name)}</span></div><div class="tc-row"><span class="mono tc-alias ellipsis">${esc(t.id)}</span><span class="badge outline dim-b">Template</span></div></div></button>`).join("")}</div>`;
  }
  async function load() {
    const [{ data, error }, { data: fs }] = await Promise.all([
      sb.from("templates").select("id,name,alias,status,published_version,folder_id,subject,content,variables,updated_at,created_at").eq("team_id", state.team.id).order("updated_at", { ascending: false }),
      sb.from("template_folders").select("id,name").eq("team_id", state.team.id).order("name"),
    ]);
    if (error) throw error; rows = data || []; folders = fs || []; draw();
  }
  const setTab = (k) => { tab = k; history.replaceState({}, "", tab === "all" ? "/templates" : `/templates?tab=${encodeURIComponent(tab)}`); draw(); };
  /** Asks for a folder name and creates it. Returns the folder, or null. */
  async function newFolder(name = "") {
    let made = null;
    await formModal({ title: "New folder", fields: [{ name: "name", label: "Name", value: name, placeholder: "Onboarding" }], submit: "Create folder", validate: (v) => v.name.trim(),
      async onSubmit(v) { const { data, error } = await sb.from("template_folders").insert({ team_id: state.team.id, name: v.name.trim().slice(0, 60) }).select("id,name").single(); if (error) throw /duplicate|unique/.test(error.message) ? new Error("There’s already a folder with that name") : error; made = data; } });
    if (made) { folders = [...folders, made].sort((a, b) => a.name.localeCompare(b.name)); }
    return made;
  }
  async function moveTo(t, folderId) {
    const { error } = await sb.from("templates").update({ folder_id: folderId }).eq("id", t.id);
    if (error) return errToast(error);
    t.folder_id = folderId; draw();
    toast(folderId ? `Moved to ${folders.find((f) => f.id === folderId)?.name}` : "Taken out of its folder");
  }
  on(root, "click", "[data-tab]", (_e, b) => setTab(b.dataset.tab));
  on(root, "click", "[data-new-folder]", async () => { const f = await newFolder(); if (f) { toast(`Folder “${f.name}” created`); setTab(`f:${f.id}`); } });
  on(root, "click", "[data-folder-menu]", (_e, btn) => {
    const f = folderOf(tab); if (!f) return;
    menu(btn, [
      { label: "Rename folder", icon: "edit", onClick: () => formModal({ title: "Rename folder", fields: [{ name: "name", label: "Name", value: f.name }], submit: "Rename", validate: (v) => v.name.trim(), async onSubmit(v) { const { error } = await sb.from("template_folders").update({ name: v.name.trim().slice(0, 60) }).eq("id", f.id); if (error) throw /duplicate|unique/.test(error.message) ? new Error("There’s already a folder with that name") : error; f.name = v.name.trim().slice(0, 60); draw(); toast("Folder renamed"); } }) },
      { sep: true },
      { label: "Delete folder", icon: "trash", danger: true, onClick: async () => { const n = items(tab).length; if (!(await confirmModal({ title: `Delete ${esc(f.name)}`, desc: n ? `The ${n} template${n === 1 ? "" : "s"} in it ${n === 1 ? "isn’t" : "aren’t"} deleted: ${n === 1 ? "it moves" : "they move"} out of the folder.` : "The folder is empty.", confirm: "Delete folder" }))) return; const { error } = await sb.from("template_folders").delete().eq("id", f.id); if (error) return errToast(error); rows.forEach((t) => { if (t.folder_id === f.id) t.folder_id = null; }); folders = folders.filter((x) => x.id !== f.id); toast("Folder deleted"); setTab("all"); } },
    ], { align: "right" });
  });
  on(root, "click", "[data-search-btn]", () => { const s = root.querySelector("[data-search]"); s.hidden = !s.hidden; if (!s.hidden) s.querySelector("input").focus(); else { q = ""; s.querySelector("input").value = ""; draw(); } });
  root.querySelector("[data-q]").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
  on(root, "click", "[data-new]", () => pickModal(ctx.navigate, tab));
  on(root, "click", "[data-lib]", (_e, b) => useModal(ctx.navigate, LIBRARY.find((l) => l.id === b.dataset.lib)));
  on(root, "click", "[data-row]", (e, btn) => {
    e.preventDefault(); e.stopPropagation(); const t = rows.find((x) => x.id === btn.dataset.row);
    menu(btn, [
      { label: "Edit", icon: "edit", onClick: () => ctx.navigate(`/templates/${t.id}`) },
      { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename template", fields: [{ name: "name", label: "Name", value: t.name }], validate: (v) => v.name, async onSubmit(v) { const { error } = await sb.from("templates").update({ name: v.name }).eq("id", t.id); if (error) throw error; toast("Renamed"); load(); } }) },
      { label: "Duplicate", icon: "copy", onClick: async () => { const { data: full } = await sb.from("templates").select("*").eq("id", t.id).single(); const { error } = await sb.from("templates").insert({ team_id: full.team_id, name: full.name + " (copy)", from: full.from, reply_to: full.reply_to, subject: full.subject, content: full.content, variables: full.variables, folder_id: full.folder_id ?? null, status: "draft", created_by: state.user.id }); if (error) return errToast(error); toast("Template duplicated"); load(); } },
      { label: "Move to folder", icon: "folder", onClick: () => menu(btn, [
        ...folders.map((f) => ({ label: f.name, icon: "folder", checked: t.folder_id === f.id, onClick: () => moveTo(t, f.id) })),
        ...(t.folder_id ? [{ label: "No folder", icon: "x", onClick: () => moveTo(t, null) }] : []),
        ...(folders.length ? [{ sep: true }] : []),
        { label: "New folder…", icon: "plus", onClick: async () => { const f = await newFolder(); if (f) moveTo(t, f.id); } },
      ], { align: "right" }) },
      { label: "Change category", icon: "template", onClick: () => formModal({ title: "Change category", fields: [{ name: "cat", label: "Category", type: "select", value: catOf(t) || "", options: [{ value: "", label: "No category" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))] }], submit: "Move", async onSubmit(v) { const content = { ...(t.content || {}), category: v.cat || null }; const { error } = await sb.from("templates").update({ content }).eq("id", t.id); if (error) throw error; t.content = content; draw(); toast(v.cat ? `Moved to ${v.cat}` : "Category removed"); } }) },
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
  modal({ title: "Create template", size: "tpl-gallery", body: `<div class="tg-top"><div class="seg-tabs" style="margin:0">${["All", ...CATEGORIES].map((c) => `<button class="seg-tab ${c === cat ? "on" : ""}" data-cat="${c}">${c}</button>`).join("")}</div><span class="grow"></span><button class="btn btn-secondary btn-sm" data-import>${icon("code", 13)} Import HTML</button></div><div class="tg-grid" data-grid></div>`,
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
      on(m, "click", "[data-import]", () => { close(); importModal(navigate); });
    } });
}

const CAT_ICON = { Account: "users", Security: "lock", Billing: "card", Commerce: "tag", Marketing: "send", Start: "template" };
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
      n.addEventListener("input", () => { if (!touched) a.value = slug(n.value); });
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
  // HTML templates keep their document as written in content.raw (Figma 6.x).
  if (t.content?.html_mode && t.content.blocks?.[0]?.type === "html") t.content = { raw: renderBlocks(t.content, { subject: t.subject }), blocks: [], lib: t.content.lib, category: t.content.category };
  const isHtml = () => typeof t.content?.raw === "string";
  let mode: "visual" | "html" = isHtml() ? "html" : "visual";
  let pane: "template" | "vars" | "versions" | "rewrite" | "checks" | "dark" = "template";
  let look: "light" | "dark" = "light";
  // Figma 5.2 · Insert header: /templates/:id?header=<layout> adds one at the top and selects it.
  let insertedHeader = null;
  if (ctx.query.header && !isHtml()) {
    const hb = { ...newBlock("header"), ...headerDefaults(ctx.query.header) };
    // The header takes over from a logo above the card.
    t.content = { ...(t.content || {}), blocks: [hb, ...((t.content?.blocks || []).filter((b) => b.type !== "header" && !(b.type === "logo" && b.zone === "header")))] };
    insertedHeader = hb.id; history.replaceState({}, "", `/templates/${id}`);
  }
  let pickV = null;
  root.innerHTML = `<div class="page te">
    <div class="page-head te-head editor-top"><h1 class="te-title"><input class="te-name" data-name value="${esc(t.name)}" size="${Math.max(6, t.name.length)}" aria-label="Template name"></h1><span data-state></span><span class="mono te-alias" data-alias-label></span><span class="dim te-saved" data-saved></span>
      <div class="actions" data-acts></div></div>
    <div class="te-main"><div class="te-canvas" data-canvas><div class="te-live" data-live hidden></div><div class="editor-doc te-doc" data-docwrap><div data-editor></div></div><div class="te-html" data-htmlwrap hidden></div><div class="te-vprev" data-vprev hidden></div><div class="te-dark" data-dark hidden><iframe sandbox title="Dark mode preview"></iframe></div></div>
    <aside class="te-panel"><div class="inspector hidden" data-insp></div><div class="te-pane" data-pane></div></aside></div></div>`;
  const $ = (s) => root.querySelector(s);
  const latest = () => versions[0];
  const dirty = () => !latest() || new Date(t.updated_at) > new Date(latest().created_at);
  const drawState = () => {
    $("[data-state]").innerHTML = pane === "versions" ? (t.status === "published" ? `<span class="badge green">Published</span>` : `<span class="badge outline">Draft</span>`)
      : t.status === "published" && !dirty() ? `<span class="badge green">Published</span>` : t.status === "published" ? `<span class="badge yellow">Unpublished changes</span>` : `<span class="badge outline">Draft</span>`;
    $("[data-alias-label]").textContent = t.alias || "";
  };
  let ed: any = null; // set once the block editor mounts, below
  const selHeader = () => { const ids = ed?.selectedIds?.() || []; return ids.length === 1 && ed.getDoc().blocks.find((b) => b.id === ids[0])?.type === "header"; };
  const drawActs = () => {
    const lightDark = look === "dark" || selHeader();
    $("[data-acts]").innerHTML = lightDark
      ? `<div class="seg te-mode"><button class="${look === "light" ? "on" : ""}" data-look="light">Light</button><button class="${look === "dark" ? "on" : ""}" data-look="dark">Dark</button></div><button class="btn btn-secondary btn-sm" data-test>Send test</button><button class="btn btn-primary btn-sm" data-publish>Publish</button>`
      : pane === "versions"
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
  // Headers used across the team's templates, for "used in N templates".
  const { data: allT } = await sb.from("templates").select("id,content").eq("team_id", state.team.id);
  const headerUse = (layout) => (allT || []).filter((x) => x.id !== id && (x.content?.blocks || []).some((b) => b.type === "header" && b.layout === layout)).length + ((ed?.getDoc().blocks || []).some((b) => b.type === "header" && b.layout === layout) ? 1 : 0);
  // Figma 5.3: a header's settings save to the brand kit, so the next template starts from them.
  let savedOnce = false;
  const saveHeader = debounce(async (b) => {
    const { id: _i, type: _t, zone: _z, ...rest } = b;
    const keep = Object.fromEntries(Object.entries(rest).filter(([k]) => !["name"].includes(k)));
    const brand = { ...(state.team.brand || {}), headers: { ...(state.team.brand?.headers || {}), [b.layout]: keep } };
    const { error: e } = await sb.rpc("set_team_brand", { p_team: state.team.id, p_brand: brand });
    if (e) return;
    state.team.brand = brand;
    if (!savedOnce) { savedOnce = true; toast("Header saved to Brand kit", "ok"); }
  }, 1200);
  ed = mountEditor($("[data-editor]"), { doc: isHtml() ? { blocks: [] } : t.content, mode: "template", vars: () => t.variables.map((v) => ({ name: v.name, label: v.name, type: sourceOf(v.name) })), createVariable, inspectorHost: $("[data-insp]"),
    onChange: (doc) => set("content", { ...doc, lib: t.content?.lib, category: t.content?.category }), onAiRewrite: (ids) => openRewrite(ids),
    onHeader: (b) => saveHeader(b), headerNote: (b) => { const n = headerUse(b.layout); return `Saved to Brand kit · used in ${n} template${n === 1 ? "" : "s"}`; } });
  if (insertedHeader) { set("content", { ...ed.getDoc(), lib: t.content?.lib, category: t.content?.category }); setTimeout(() => { ed.select(insertedHeader); drawActs(); }, 0); }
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
  // Figma 3.3 · Undone: the agent's change is put back on the server too, so AI activity shows it as Undone.
  on(root, "click", "[data-live-undo]", async () => {
    $("[data-live]").hidden = true;
    try {
      await flush();
      await api("POST", "/dashboard/ai-activity/latest/undo", { id, force: true });
      const { data: fresh } = await sb.from("templates").select("*").eq("id", id).single();
      Object.assign(t, { content: fresh.content, subject: fresh.subject, variables: fresh.variables || [], updated_at: fresh.updated_at });
      if (isHtml()) drawHtml(); else ed.applyRemote(t.content);
      document.querySelector(".ai-undo")?.remove();
      drawPane(); toast("Agent change undone", "ok");
    } catch {
      // No record to undo on the server (an older edit): fall back to the editor's own undo.
      (document.querySelector(".ai-undo [data-undo]") as HTMLElement)?.click();
    }
  });

  // Several blocks selected → Figma 3.1 · Rewrite blocks in the panel.
  $("[data-canvas]").addEventListener("click", () => setTimeout(() => {
    const n = ed.selectedIds().length;
    if (n > 1 && pane !== "rewrite") openRewrite(ed.selectedIds());
    else if (n <= 1 && pane === "rewrite") { pane = "template"; drawPane(); }
    if (look === "light") drawActs();
  }, 0));
  let rewriteIds: string[] = [];
  function openRewrite(ids: string[]) { rewriteIds = ids?.length ? ids : ed.selectedIds(); pane = "rewrite"; $("[data-insp]").classList.add("hidden"); drawPane(); }

  // ------------------------------------------------------------ HTML mode (Figma 6.2 · Edit the HTML, 6.4)
  const htmlWrap = $("[data-htmlwrap]");
  const HEADER_SAMPLE = { order_id: "KR-20931", placed_at: "Nov 27", status: "Shipped", issue: "14", date: "November 2026" };
  const sampleVals = () => ({ ...HEADER_SAMPLE, ...Object.fromEntries(t.variables.map((v) => [v.name, v.sample || v.fallback || `{{${v.name}}}`])) });
  let paintHtml = () => {};
  const drawHtml = () => {
    htmlWrap.innerHTML = `<div class="te-code"><div class="te-ln" data-ln></div><div class="te-src"><div class="te-hl" data-hl aria-hidden="true"></div><textarea class="mono" data-src spellcheck="false" aria-label="HTML">${esc(t.content.raw || "")}</textarea></div></div>
      <div class="te-prev"><p class="dim">Preview · updates as you type</p><iframe sandbox data-hprev title="Preview"></iframe></div>`;
    const ta = htmlWrap.querySelector("[data-src]"), ln = htmlWrap.querySelector("[data-ln]"), fr = htmlWrap.querySelector("[data-hprev]"), hl = htmlWrap.querySelector("[data-hl]");
    const lines = () => { ln.textContent = ta.value.split("\n").map((_, i) => i + 1).join("\n"); };
    paintHtml = () => {
      lines(); fr.srcdoc = renderVars(t.content.raw || "", sampleVals(), t.variables);
      // The line a check points at (Figma 6.3: the external stylesheet) is highlighted.
      const bad = htmlChecks(t.content.raw || "", t).find((c) => c.line && c.level === "warn");
      hl.style.display = bad ? "" : "none";
      if (bad) hl.style.top = `${14 + (bad.line - 1) * 19.2 - ta.scrollTop}px`;
    };
    const save = debounce(() => { t.content = { ...t.content, raw: ta.value }; set("content", t.content); paintHtml(); if (pane === "checks" || pane === "template") drawPane(); }, 300);
    ta.addEventListener("input", () => { lines(); save(); });
    ta.addEventListener("scroll", () => { ln.scrollTop = ta.scrollTop; paintHtml(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input")); } });
    paintHtml();
  };
  const showMode = () => {
    const html = mode === "html";
    $("[data-docwrap]").hidden = html || look === "dark"; htmlWrap.hidden = !html;
    $("[data-canvas]").classList.toggle("html", html);
    if (html) drawHtml();
  };
  async function toHtml() {
    if (isHtml()) { mode = "html"; drawActs(); showMode(); return; }
    if (!(await confirmModal({ title: "Switch to HTML", desc: "You get the full HTML of this email to edit by hand. You can’t switch this template back to blocks, but earlier versions stay in Versions.", confirm: "Switch to HTML", danger: false }))) return;
    await flush();
    const pretty = renderBlocks(ed.getDoc(), { subject: t.subject }).replace(/>\s*<(\/?(?:html|head|body|meta|title|style|table|tbody|tr|td|div|p|h[1-6]|ul|ol|li)\b)/gi, ">\n<$1");
    t.content = { raw: pretty, blocks: [], lib: t.content?.lib, category: t.content?.category };
    set("content", t.content); mode = "html"; drawPane(); showMode();
  }
  // Figma 6.3 · Checks before publish: "Move styles inline".
  async function inlineStyles() {
    let html = t.content.raw || "";
    const links = [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi)];
    for (const m of links) {
      const href = (m[0].match(/href=["']([^"']+)["']/i) || [])[1];
      try {
        const r = await api("POST", "/dashboard/fetch-css", { url: href });
        html = html.replace(m[0], `<style>${r.css}</style>`);
      } catch (e) { return toast(`Couldn’t download ${href?.split("/").pop() || "the stylesheet"}: ${e.message}. Paste its rules into a <style> tag in the head, then try again.`, "err", 8000); }
    }
    const d = new DOMParser().parseFromString(html, "text/html");
    const keep: string[] = [];
    // Rules apply in sheet order (a later rule wins), and the element's own style attribute wins over all of them.
    const applied = new Map<Element, string[]>();
    d.querySelectorAll("style").forEach((st) => {
      const sheet = new CSSStyleSheet();
      try { sheet.replaceSync(st.textContent || ""); } catch { return; }
      for (const r of [...sheet.cssRules]) {
        if (r instanceof CSSStyleRule) { try { d.querySelectorAll(r.selectorText).forEach((n) => { const l = applied.get(n) || []; l.push(r.style.cssText); applied.set(n, l); }); } catch { keep.push(r.cssText); } }
        else keep.push(r.cssText); // media queries and fonts stay in a <style> tag
      }
      st.remove();
    });
    for (const [n, rules] of applied) n.setAttribute("style", [...rules, n.getAttribute("style") || ""].map((x) => x.trim().replace(/;$/, "")).filter(Boolean).join(";"));
    if (keep.length) { const st = d.createElement("style"); st.textContent = keep.join("\n"); d.head.appendChild(st); }
    t.content = { ...t.content, raw: "<!doctype html>\n" + d.documentElement.outerHTML };
    set("content", t.content); drawHtml(); drawPane(); toast("Styles moved inline");
  }

  // ------------------------------------------------------------ Dark mode check (Figma 5.4)
  const darkWrap = $("[data-dark]");
  const firstHeader = () => ed.getDoc().blocks.find((b) => b.type === "header");
  const showLook = () => {
    const dark = look === "dark";
    darkWrap.hidden = !dark; $("[data-docwrap]").hidden = dark || mode === "html";
    $("[data-canvas]").classList.toggle("dark", dark);
    if (dark) {
      const h = firstHeader();
      // How Outlook.com and the Gmail app repaint a light email: colours flipped, photos kept. A light logo swaps in.
      const swap = h?.logo_dark_url ? ".dlv-logo-l{display:none!important}.dlv-logo-d{display:inline-block!important}" : "";
      const css = `<style>html{filter:invert(1) hue-rotate(180deg);background:#fff}img{filter:invert(1) hue-rotate(180deg)}${swap}</style>`;
      darkWrap.querySelector("iframe").srcdoc = renderVars(renderBlocks(ed.getDoc(), { subject: t.subject }), sampleVals(), t.variables).replace("</head>", css + "</head>");
      pane = "dark"; ed.deselect();
    } else if (pane === "dark") pane = "template";
    drawPane();
  };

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
        <button class="te-link" data-pane-go="vars">${icon("code", 13)} Variables <span class="dim">${used.length} in use</span>${icon("chevron-right", 12)}</button>
        ${isHtml() ? (() => { const n = htmlChecks(t.content.raw || "", t).filter((c) => c.level === "warn").length; return `<button class="te-link" data-pane-go="checks">${icon(n ? "alert" : "check-circle", 13)} Checks <span class="dim">${n ? `${n} to fix` : "All good"}</span>${icon("chevron-right", 12)}</button>`; })() : ""}`;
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
    } else if (pane === "checks") {
      // Figma 6.3 · Checks before publish
      const cs = htmlChecks(t.content.raw || "", t), n = cs.filter((c) => c.level === "warn").length;
      p.innerHTML = `<div class="te-ph"><button class="ibtn" data-pane-go="template" aria-label="Back">${icon("arrow-left", 14)}</button><h3>Checks</h3><span class="dim te-cnt">${n ? `${n} to fix` : "All good"}</span></div>
        <div class="te-checks">${cs.map((c) => `<div class="te-chk ${c.level}"><span class="ic">${icon(c.level === "warn" ? "alert" : "check-circle", 14)}</span><div><b>${c.title}</b>${c.body ? `<p>${c.body}</p>` : ""}${c.fix ? `<button class="btn btn-secondary btn-sm" data-fix="${c.fix}">${c.fixLabel}</button>` : ""}</div></div>`).join("")}</div>
        ${publishAfterChecks ? `<button class="btn btn-primary btn-block" data-publish-anyway>${n ? "Publish anyway" : "Publish"}</button>` : ""}`;
    } else if (pane === "dark") {
      // Figma 5.4 · Dark mode check
      const h = firstHeader();
      const img = !!h?.logo_url, swap = !!h?.logo_dark_url, onDark = h && ["dark", "brand"].includes(h.bg || (h.layout === "dark" ? "dark" : h.layout === "hero" ? "brand" : ""));
      const rows = [
        ["Apple Mail", true],
        ["Gmail app (iOS)", !img || onDark],
        ["Outlook.com", !img || swap || onDark],
      ];
      p.innerHTML = `<h3>Dark mode</h3>${rows.map(([n, ok]) => `<div class="te-dm"><span>${n}</span><span class="badge ${ok ? "green" : "outline"}"><i class="dot"></i>${ok ? "OK" : "Fix"}</span></div>`).join("")}
        ${img && !swap ? `<p class="dim te-sub">Upload a light logo and we’ll swap it in automatically when the reader uses dark mode.</p><button class="btn btn-secondary btn-sm te-start" data-darklogo>${icon("upload", 13)} Upload light logo</button>`
          : img ? `<p class="dim te-sub">Your light logo shows when the reader uses dark mode.</p><button class="btn btn-ghost btn-sm te-start" data-darklogo>${icon("upload", 13)} Replace light logo</button>`
          : `<p class="dim te-sub">${h ? "Your header uses a text logo, which every mail app recolours cleanly." : "Add a header block to check how your logo looks in dark mode."}</p>`}`;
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
    if (!(await confirmModal({ title: `Restore version ${pickV.version}?`, desc: `It becomes a new draft (v${(latest()?.version || 0) + 1}). Nothing changes for your code until you publish.`, confirm: "Restore as draft", danger: false }))) return;
    const snap = pickV.snapshot || {};
    Object.assign(patch, { subject: snap.subject, from: snap.from, reply_to: snap.reply_to, content: snap.content, variables: snap.variables || [] });
    Object.assign(t, patch); await flush(); toast(`Restored v${pickV.version} as a draft`);
    ctx.navigate(`/templates/${id}`, { replace: true });
  });
  let publishAfterChecks = false;
  on(root, "click", "[data-fix]", async (_e, b) => {
    if (b.dataset.fix === "inline") return inlineStyles();
    if (b.dataset.fix === "plain") { t.content = { ...t.content, plain: blocksToText({ raw: t.content.raw }) }; set("content", t.content); drawPane(); toast("Plain-text version added"); }
  });
  on(root, "click", "[data-publish-anyway]", () => { publishAfterChecks = false; pane = "template"; drawPane(); publish(true); });
  on(root, "click", "[data-darklogo]", () => {
    const h = firstHeader(); if (!h) return;
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/png,image/svg+xml,image/jpeg,image/webp";
    f.onchange = async () => {
      if (!f.files[0]) return;
      const file = (await shrinkImage(f.files[0], { maxWidth: 600 })).file;
      const path = `${state.team.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
      const { error: e } = await sb.storage.from("email-assets").upload(path, file, { contentType: file.type });
      if (e) return errToast(e);
      ed.select(h.id); ed.applyHeader("logo_dark_url", `${location.origin}/media/${path}`); ed.deselect();
      toast("Light logo added"); showLook();
    };
    f.click();
  });
  on(root, "click", "[data-look]", (_e, b) => { look = b.dataset.look; showLook(); });
  on(root, "click", "[data-publish]", () => publish(false));
  async function publish(skipChecks) {
    await flush();
    if (isHtml() && !skipChecks && htmlChecks(t.content.raw || "", t).some((c) => c.level === "warn")) { publishAfterChecks = true; pane = "checks"; drawPane(); return; }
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
        toast(`Version ${r.version} published`, "ok"); t.status = "published"; t.published_version = r.version;
        const { data: vs } = await sb.from("template_versions").select("id,version,created_at,created_by_name,snapshot").eq("template_id", id).order("version", { ascending: false }); versions = vs || versions; drawPane();
      } catch (err) { errToast(err); b.disabled = false; } }; } });
  }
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
    { name: "type", label: "Type", type: "select", value: v.type || "string", options: [{ value: "string", label: "Text" }, { value: "number", label: "Number" }, { value: "url", label: "URL" }] },
    { name: "fallback", label: "Fallback", value: v.fallback, optional: true, placeholder: "Used when the value isn’t passed" },
    { name: "sample", label: "Preview value", value: v.sample, optional: true, placeholder: "Shown in previews and tests" },
  ], submit: v.type ? "Save" : "Create variable", validate: (x) => /^[a-zA-Z_][\w]*$/.test(x.name), onSubmit: async (x) => x });
}

// Figma 6.3 · Checks before publish, for HTML templates.
function htmlChecks(raw: string, t) {
  const out: { level: "warn" | "ok"; title: string; body?: string; fix?: string; fixLabel?: string; line?: number }[] = [];
  const lineOf = (i) => raw.slice(0, i).split("\n").length;
  const link = /<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/i.exec(raw);
  if (link) { const href = (link[0].match(/href=["']([^"']+)["']/i) || [])[1] || ""; const ln = lineOf(link.index); out.push({ level: "warn", title: "External stylesheet", body: `Line ${ln} links ${esc(href.split("/").pop() || "a stylesheet")}. Gmail and Outlook ignore it, so the email would show unstyled.`, fix: "inline", fixLabel: "Move styles inline", line: ln }); }
  else if (/<style[\s>]/i.test(raw) && /<style[^>]*>[^<]*[.#a-z][^{]*\{/i.test(raw) && !/@media/i.test(raw.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] || "")) out.push({ level: "warn", title: "Styles in a <style> tag", body: "Some mail apps drop the head’s styles. Moving them inline keeps the design everywhere.", fix: "inline", fixLabel: "Move styles inline" });
  // Figma 6.3: flag when no plain-text version is set; "Generate plain text" writes one from the HTML (data-fix "plain").
  // The send also auto-generates one, but the design surfaces it as something to add before publishing.
  out.push(t.content?.plain
    ? { level: "ok", title: "Plain-text version", body: "Your own, sent alongside the HTML." }
    : { level: "warn", title: "No plain-text version", body: "Some inboxes and spam filters look for one. We can write it from your HTML.", fix: "plain", fixLabel: "Generate plain text" });
  const vars = [...new Set([...(raw + " " + (t.subject || "")).matchAll(/\{\{\{?\s*([a-zA-Z_]\w*)/g)].map((m) => m[1]))];
  if (vars.length) out.push({ level: "ok", title: `${vars.length} variable${vars.length === 1 ? "" : "s"} found`, body: `<span class="te-vs">${vars.map((v) => `<span class="mono">{{${esc(v)}}}</span>`).join(" ")}</span>` });
  const imgs = [...raw.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const noAlt = imgs.filter((i) => !/\balt=["'][^"']+["']/i.test(i));
  if (imgs.length) out.push(noAlt.length ? { level: "warn", title: "Images without alt text", body: `${noAlt.length} of ${imgs.length} image${imgs.length === 1 ? " has" : "s have"} no alt text, so readers see nothing when images are blocked.`, line: lineOf(raw.indexOf(noAlt[0])) } : { level: "ok", title: "Images have alt text", body: "Readers still see something when images are blocked." });
  const kb = Math.max(1, Math.round(new Blob([raw]).size / 1024));
  out.push(kb > 102 ? { level: "warn", title: `${kb} KB`, body: "Over the 102 KB where Gmail cuts emails off. Trim unused styles or markup." } : { level: "ok", title: `${kb} KB`, body: "Well under the 102 KB where Gmail cuts emails off." });
  return out.sort((a, b) => (a.level === "warn" ? 0 : 1) - (b.level === "warn" ? 0 : 1));
}

// Figma 6.1 · Import HTML: a file or pasted code, kept exactly as written.
const varsIn = (html) => [...new Set([...String(html).matchAll(/\{\{\{?\s*([a-zA-Z_]\w*)/g)].map((m) => m[1]))];
export function importModal(navigate) {
  let html = "", file = "";
  modal({ title: "", size: "tpl-use", body: `<div class="tu-head"><span class="tu-ic">${icon("code", 14)}</span><div><b>Import HTML</b><p>Bring a template you already have. We keep your code as it is.</p></div><button class="ibtn" data-x aria-label="Close">${icon("x", 15)}</button></div>
    <div class="tu-body"><div class="ti-drop" data-drop tabindex="0"><div data-dz></div><textarea class="mono ti-paste" data-paste hidden placeholder="<!doctype html>…" aria-label="Paste HTML"></textarea></div>
    <form class="tu-form" novalidate><div class="field"><label for="ti-n">Name</label><input class="input" id="ti-n" placeholder="Order shipped"></div>
    <div class="field"><label for="ti-a">Alias</label><input class="input mono" id="ti-a" placeholder="order-shipped"></div>
    <div class="field"><label>Variables found</label><div class="tu-vars" data-vars><span class="dim" style="border:0;background:none;padding:0">None yet</span></div><div class="hint">We’ll check it for email apps before you publish.</div></div></form></div>`,
    foot: `<button class="btn btn-secondary" data-cancel>Cancel</button><button class="btn btn-primary" data-ok disabled>Import</button>`,
    onMount(m, close) {
      const dz = m.querySelector("[data-dz]"), drop = m.querySelector("[data-drop]"), paste = m.querySelector("[data-paste]") as HTMLTextAreaElement;
      const n = m.querySelector("#ti-n") as HTMLInputElement, a = m.querySelector("#ti-a") as HTMLInputElement;
      let aliasTouched = false;
      const paint = () => {
        const kb = Math.max(1, Math.round(new Blob([html]).size / 1024)), lines = html ? html.split("\n").length : 0;
        dz.innerHTML = html && file ? `${icon("upload", 16)}<b>${esc(file)}</b><span>${kb} KB · ${lines} lines · uploaded</span><span class="dim">Drop another file, or <a href="#" data-pastebtn>paste code instead</a></span>`
          : `${icon("upload", 16)}<b>Drop an .html file</b><span class="dim"><a href="#" data-pick>Choose a file</a>, or <a href="#" data-pastebtn>paste code instead</a></span>`;
        const vs = varsIn(html);
        m.querySelector("[data-vars]").innerHTML = vs.length ? vs.map((v) => `<span class="mono">{{${esc(v)}}}</span>`).join("") : `<span class="dim" style="border:0;background:none;padding:0">None yet</span>`;
        (m.querySelector("[data-ok]") as HTMLButtonElement).disabled = !html.trim();
      };
      const take = (text, name = "") => {
        html = text; file = name;
        if (!n.value) { const title = (text.match(/<title>([^<]+)<\/title>/i) || [])[1]; n.value = (title || name.replace(/\.html?$/i, "").replace(/[-_]+/g, " ")).trim().replace(/^./, (c) => c.toUpperCase()); }
        if (!aliasTouched) a.value = slug(name.replace(/\.html?$/i, "") || n.value);
        paint();
      };
      const readFile = async (f) => { if (!f) return; if (f.size > 500 * 1024) return toast("That file is over 500 KB. Emails that size get cut off in Gmail.", "err"); take(await f.text(), f.name); };
      drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
      drop.addEventListener("dragleave", () => drop.classList.remove("over"));
      drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); readFile(e.dataTransfer.files[0]); });
      drop.addEventListener("click", (e) => {
        const tgt = e.target as Element;
        if (tgt.closest("[data-pastebtn]")) { e.preventDefault(); paste.hidden = false; dz.hidden = true; paste.value = html; paste.focus(); return; }
        if (tgt.closest("[data-pick]") || (tgt.closest("[data-dz]") && !tgt.closest("a"))) { e.preventDefault(); const f = document.createElement("input"); f.type = "file"; f.accept = ".html,.htm,text/html"; f.onchange = () => readFile(f.files[0]); f.click(); }
      });
      paste.addEventListener("input", () => { html = paste.value; file = ""; if (!aliasTouched && n.value) a.value = slug(n.value); paint(); });
      n.addEventListener("input", () => { if (!aliasTouched) a.value = slug(n.value); });
      a.addEventListener("input", () => { aliasTouched = true; a.value = a.value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"); });
      (m.querySelector("[data-x]") as HTMLElement).onclick = () => close();
      (m.querySelector("[data-ok]") as HTMLButtonElement).onclick = async (e) => {
        const ok = e.currentTarget as HTMLButtonElement; ok.disabled = true;
        const subject = (html.match(/<title>([^<]+)<\/title>/i) || [])[1]?.trim() || null;
        const row = { team_id: state.team.id, name: n.value.trim() || "Imported template", alias: a.value.trim() || null, subject, content: { raw: html, blocks: [] }, variables: varsIn(html).map((name) => ({ name, type: "string" })), status: "draft", created_by: state.user.id };
        let { data, error } = await sb.from("templates").insert(row).select("id").single();
        if (error && /duplicate|unique/i.test(error.message) && row.alias) ({ data, error } = await sb.from("templates").insert({ ...row, alias: `${row.alias}-${Math.random().toString(36).slice(2, 6)}` }).select("id").single());
        if (error) { ok.disabled = false; return errToast(error); }
        close(true); toast("Imported. Run the checks before you publish."); navigate(`/templates/${data.id}`);
      };
      paint();
    } });
}

// Figma 5.1 · Header blocks: the eight layouts in your brand, and where they're used.
export async function headers(ctx) {
  ctx.crumb("template", "Header blocks");
  const root = ctx.root;
  let look = "light";
  const { data: rows } = await sb.from("templates").select("id,name,content,updated_at").eq("team_id", state.team.id).order("updated_at", { ascending: false });
  const use = (l) => (rows || []).filter((t) => (t.content?.blocks || []).some((b) => b.type === "header" && b.layout === l)).length;
  root.innerHTML = `<div class="page wide e-list"><div class="page-head"><a class="ibtn" href="/templates" aria-label="Templates">${icon("arrow-left", 14)}</a><h1>Header blocks <span class="cnt">(${HEADER_LAYOUTS.length})</span></h1><div class="actions">
    <div class="seg"><button class="on" data-look="light">Light</button><button data-look="dark">Dark</button></div><button class="btn btn-primary btn-sm" data-new>${icon("plus", 12)} New header</button></div></div>
    <div class="hb-grid" data-grid></div></div>`;
  const page = applyBrand({ blocks: [] }, teamBrand(), state.team?.name).page;
  const draw = () => {
    root.querySelector("[data-grid]").innerHTML = HEADER_LAYOUTS.map((l) => {
      const n = use(l.id);
      return `<button class="hb" data-layout="${l.id}"><div class="hb-prev ${look}"><iframe sandbox="allow-same-origin" tabindex="-1" data-h="${l.id}" title="${esc(l.name)}"></iframe></div><div class="hb-meta"><span>${esc(l.name)}</span><span class="dim">${n ? `Used in ${n} template${n === 1 ? "" : "s"}` : "Not used yet"}</span></div></button>`;
    }).join("");
    for (const l of HEADER_LAYOUTS) {
      const b: any = { ...headerDefaults(l.id) };
      const dark = look === "dark" ? `<style>html{filter:invert(1) hue-rotate(180deg)}img{filter:invert(1) hue-rotate(180deg)}${b.logo_dark_url ? ".dlv-logo-l{display:none!important}.dlv-logo-d{display:inline-block!important}" : ""}</style>` : "";
      const fr = root.querySelector(`[data-h="${l.id}"]`) as HTMLIFrameElement;
      const sample = { status: "Shipped", order_id: "KR-20931", placed_at: "Nov 27", issue: "14", date: "November 2026" };
      fr.srcdoc = `<!doctype html><html><head><meta charset="utf-8">${dark}<style>body{margin:0;padding:12px;background:#ececf0;font-family:${page.font}}table{border-radius:6px;overflow:hidden}</style></head><body>${renderVars(renderHeader(b, page), sample)}</body></html>`;
      fr.onload = () => { try { fr.style.height = fr.contentDocument.body.scrollHeight + "px"; } catch {} };
    }
  };
  // Pick a template to put the header in; the editor opens with it selected (Figma 5.2).
  const addTo = (layout) => {
    const name = HEADER_LAYOUTS.find((l) => l.id === layout)?.name;
    modal({ title: `Add the ${name} header to…`, body: (rows || []).length ? `<div class="hb-pick">${rows.filter((t) => typeof t.content?.raw !== "string").map((t) => `<button class="hb-row" data-tid="${t.id}"><span>${esc(t.name)}</span>${(t.content?.blocks || []).some((b) => b.type === "header") ? `<span class="dim">Replaces its header</span>` : ""}</button>`).join("")}</div>` : `<p class="dim">Create a template first.</p>`,
      onMount(m, close) { on(m, "click", "[data-tid]", (_e, b) => { close(); ctx.navigate(`/templates/${b.dataset.tid}?header=${layout}`); }); } });
  };
  on(root, "click", "[data-layout]", (_e, b) => addTo(b.dataset.layout));
  on(root, "click", "[data-new]", (_e, b) => menu(b, HEADER_LAYOUTS.map((l) => ({ label: l.name, onClick: () => addTo(l.id) })), { align: "right", width: 200 }));
  on(root, "click", "[data-look]", (_e, b) => { look = b.dataset.look; root.querySelectorAll("[data-look]").forEach((x) => x.classList.toggle("on", x === b)); draw(); });
  draw();
}
