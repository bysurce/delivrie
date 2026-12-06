// Shared document-style email editor used by Broadcasts and Templates.
import { esc, icon, menu, popover, modal, toast, errToast, selectHtml, bindSelects, el } from "../lib/ui.js";
import { shrinkImage, shrinkNote } from "../lib/images.js";
import { renderBlocks, sanitizeInline, blocksToText, DEFAULT_STYLE, FONTS, renderHeader, HEADER_LAYOUTS } from "../lib/blocks.js";
import { sb, state } from "../lib/sb.js";
import { applyBrand, canBrand } from "../lib/template-library.js";

const uid = () => Math.random().toString(36).slice(2, 9);
const TEXTY = ["text", "title", "heading", "eyebrow"];
const LISTY = ["bulleted", "numbered"];
export const BLOCK_MENU = [
  { header: "Text" },
  { type: "text", label: "Text", icon: "list" }, { type: "title", label: "Title", icon: "edit" }, { type: "heading", label: "Heading", icon: "edit" }, { type: "eyebrow", label: "Eyebrow", icon: "edit" },
  { type: "bulleted", label: "Bulleted list", icon: "list" }, { type: "numbered", label: "Numbered list", icon: "list" },
  { header: "Blocks" },
  { type: "header", label: "Header", icon: "template" }, { type: "logo", label: "Logo", icon: "sparkle" }, { type: "callout", label: "Callout", icon: "alert" }, { type: "rows", label: "Details table", icon: "list" }, { type: "otp", label: "Verification code", icon: "key" },
  { type: "image", label: "Image", icon: "image" }, { type: "button", label: "Button", icon: "arrow-up-right" }, { type: "divider", label: "Divider", icon: "chevron-right" },
  { type: "columns", label: "Columns", icon: "sidebar" }, { type: "social", label: "Social links", icon: "globe" }, { type: "footer", label: "Unsubscribe footer", icon: "mail" },
  { type: "spacer", label: "Spacer", icon: "plus" }, { type: "html", label: "HTML", icon: "code" }, { type: "code", label: "Code block", icon: "terminal" },
];
// A header block starts from what the team saved for that layout in its brand kit (Figma 5.3 · Brand it).
const HEADER_COPY = {
  hero: { title: "Black Friday is here", sub: "40% off everything until Monday.", cta_text: "Shop the sale", cta_href: "https://" },
  order: { status_text: "{{status|Shipped}}", order_text: "Order {{order_id}}", meta: "Placed {{placed_at}}" },
  preheader: { pre: "Your order is on its way, track it in one tap" },
  newsletter: { issue: "Issue {{issue}}", date: "{{date}}", title: "" },
  links: { links: [{ label: "Shop", href: "https://" }, { label: "Orders", href: "https://" }, { label: "Help", href: "https://" }] },
};
export function headerDefaults(layout: string) {
  const br = state.team?.brand || {};
  const saved = br.headers?.[layout] || {};
  return { layout, name: br.name || state.team?.name || "Your company", logo_url: br.logo_url || "", accent: br.primary && br.primary !== "#18181b" ? br.primary : "", bg: "", align: layout === "centered" ? "center" : "left", view: layout !== "order", status: true, brand_font: true, ...HEADER_COPY[layout], ...saved };
}
/** One block of an email in the editor: its type plus whatever settings that type has (html, items, src…). */
export interface Block { id: string; type: string; [setting: string]: any }

export function newBlock(type: string): Block {
  const b: Block = { id: uid(), type };
  if (TEXTY.includes(type)) b.html = "";
  if (LISTY.includes(type)) b.items = [""];
  if (type === "button") Object.assign(b, { text: "Click here", href: "https://", fill: "#FAD600", color: "#211F20", radius: 6, width: "Auto" });
  if (type === "image") Object.assign(b, { src: "", alt: "", width: 600 });
  if (type === "columns") b.columns = [{ html: "Left column" }, { html: "Right column" }];
  if (type === "social") b.links = [{ network: "X", label: "X", url: "" }, { network: "LinkedIn", label: "LinkedIn", url: "" }, { network: "Instagram", label: "Instagram", url: "" }];
  if (type === "footer") Object.assign(b, { reason: "You’re receiving this because you subscribed.", address: "" });
  if (type === "html") b.html = '<table role="presentation" width="100%"><tr><td style="padding:16px">Your HTML</td></tr></table>';
  if (type === "code") Object.assign(b, { code: "", language: "JavaScript", style: { padding: 16, radius: 8 } });
  if (type === "spacer") b.height = 24;
  if (type === "header") Object.assign(b, headerDefaults("minimal"));
  if (type === "logo") Object.assign(b, { src: "", text: state.team?.brand?.name || state.team?.name || "Your company", height: 32, align: "left", zone: "header" });
  if (type === "callout") Object.assign(b, { html: "Something worth highlighting." });
  if (type === "otp") Object.assign(b, { code: "{{code}}", size: 32, align: "left" });
  if (type === "rows") Object.assign(b, { rows: [{ label: "Item", value: "$10.00" }, { label: "Tax", value: "$0.00" }], total: { label: "Total", value: "$10.00" } });
  return b;
}
const chipVars = (html) => String(html || "").replace(/(\{\{\{?\s*[a-zA-Z_][\w|"' ]*\}\}\}?)/g, '<span class="var-chip" contenteditable="false">$1</span>');
const unchip = (html) => sanitizeInline(String(html || "").replace(/<span class="var-chip"[^>]*>(.*?)<\/span>/g, "$1").replace(/&nbsp;/g, " "));

/**
 * mountEditor(container, { doc, mode, vars, onChange, inspectorHost })
 * vars(): [{name, label}] available for {{ insertion
 */
export function mountEditor(container, opts) {
  let doc = structuredClone(opts.doc && opts.doc.blocks ? opts.doc : { blocks: [] });
  if (!doc.blocks.length) doc.blocks.push(newBlock("text"));
  let selected = null;
  // Shift- or Cmd-click adds blocks to the selection (for AI rewrites of several blocks at once).
  const multi = new Set<string>();
  const triple = opts.mode === "template";
  const changed = () => opts.onChange?.(getDoc());

  container.innerHTML = `<div class="blocks" data-blocks></div><button class="btn btn-ghost btn-sm" data-add style="margin-top:10px">${icon("plus", 13)} Add block</button>`;
  const host = container.querySelector("[data-blocks]");

  function blockInner(b) {
    switch (b.type) {
      case "title": return `<h1 contenteditable="true" data-f="html" data-ph="Title">${chipVars(b.html)}</h1>`;
      case "heading": return `<h2 contenteditable="true" data-f="html" data-ph="Heading">${chipVars(b.html)}</h2>`;
      case "eyebrow": return `<div class="eyebrow-blk" contenteditable="true" data-f="html" data-ph="EYEBROW">${chipVars(b.html)}</div>`;
      case "logo": return `<div style="text-align:${b.align || "left"}">${b.src ? `<img src="${esc(b.src)}" alt="${esc(b.alt || b.text || "")}" style="height:${+b.height || 32}px;width:auto;max-width:220px">` : `<span class="logo-blk">${esc(b.text || "Logo")}</span>`}</div>`;
      case "callout": return `<div class="callout-blk" style="${b.accent ? `border-left:3px solid ${esc(b.accent)};` : ""}">${b.title ? `<div style="font-weight:600;margin-bottom:4px">${esc(b.title)}</div>` : ""}<div contenteditable="true" data-f="html" data-ph="Callout text">${chipVars(b.html)}</div></div>`;
      case "otp": return `<div style="text-align:${b.align || "left"}"><span class="otp-blk">${chipVars(esc(b.code || ""))}</span></div>`;
      case "rows": return `<div class="rows-blk">${(b.rows || []).map((r) => `<div><span class="${r.strong ? "" : "dim"}">${chipVars(r.label)}</span><span style="${r.strong ? "font-weight:600" : ""}">${chipVars(r.value)}</span></div>`).join("")}${b.total ? `<div class="tot"><span>${chipVars(b.total.label)}</span><span>${chipVars(b.total.value)}</span></div>` : ""}</div>`;
      case "text": return `<div contenteditable="true" data-f="html" data-ph="Press / for blocks, or start writing">${chipVars(b.html)}</div>`;
      case "bulleted": return `<ul contenteditable="true" data-f="items">${(b.items || [""]).map((i) => `<li>${chipVars(i) || "<br>"}</li>`).join("")}</ul>`;
      case "numbered": return `<ol contenteditable="true" data-f="items">${(b.items || [""]).map((i) => `<li>${chipVars(i) || "<br>"}</li>`).join("")}</ol>`;
      case "button": return `<div style="text-align:${b.align || "left"}"><span class="btn-blk" style="background:${esc(b.fill)};color:${esc(b.color)};border-radius:${+b.radius}px;${b.width === "Full" ? "display:block;text-align:center" : ""}">${esc(b.text)}</span></div>`;
      case "divider": return `<div class="div-blk" style="background:${esc(b.style?.color || "#2a2c31")}"></div>`;
      case "spacer": return `<div style="height:${+b.height || 24}px;border:1px dashed #23252a;border-radius:4px"></div>`;
      case "image": return `<div class="img-blk" style="text-align:${b.align || "left"}">${b.src ? `<img src="${esc(b.src)}" alt="${esc(b.alt)}" style="width:${Math.min(+b.width || 600, 600)}px">` : `<div class="ph-img">${icon("image", 16)}&nbsp; Select to add an image</div>`}</div>`;
      case "columns": return `<div style="display:grid;grid-template-columns:repeat(${b.columns.length},1fr);gap:14px">${b.columns.map((c, i) => `<div contenteditable="true" data-f="col" data-col="${i}" style="font-size:max(14px, var(--fs-min, 0px))">${chipVars(c.html)}</div>`).join("")}</div>`;
      case "social": return `<div class="row-flex" style="gap:14px;font-size:13px;color:var(--fg-2)">${(b.links || []).map((l) => `<span style="${l.url ? "" : "opacity:.45"}">${esc(l.label || l.network)}</span>`).join("")}</div>`;
      case "footer": return `<div class="footer-blk">${b.reason ? `<div>${esc(b.reason)}</div>` : ""}${b.unsubscribe === false ? "" : "<div><a>Unsubscribe</a> or <a>manage preferences</a></div>"}${b.address ? `<div style="margin-top:6px">${esc(b.address)}</div>` : b.unsubscribe === false ? "" : '<div style="margin-top:6px;color:var(--orange)">Add your postal address (required for bulk email)</div>'}</div>`;
      case "html": return `<div class="html-blk">${esc(b.html)}</div>`;
      case "header": return `<div class="hdr-blk">${renderHeader(b, { ...(doc.page || {}), font: b.brand_font === false ? FONTS.System : doc.page?.font })}</div>`;
      case "code": return `<pre class="code-blk" contenteditable="true" data-f="code" data-ph="Write code">${esc(b.code)}</pre>`;
      default: return "";
    }
  }
  function styleFor(b) {
    const s = b.style || {};
    const css = [];
    if (s.color && (TEXTY.includes(b.type) || LISTY.includes(b.type))) css.push(`color:${s.color}`);
    if (s.fontSize && (b.type === "text" || LISTY.includes(b.type))) css.push(`font-size:${parseInt(s.fontSize)}px`);
    if (s.lineHeight) css.push(`line-height:${s.lineHeight}`);
    if (s.align) css.push(`text-align:${s.align}`);
    if (s.background && s.background !== "None") css.push(`background:${s.background}`);
    return css.join(";");
  }
  // In the card layout, blocks placed above or below the card are marked in the canvas.
  const zoneOf = (b) => doc.page?.layout === "card" ? (b.zone || "body") : "body";
  function blkHtml(b) { const z = zoneOf(b); return `<div class="blk ${b.id === selected || multi.has(b.id) ? "sel" : ""} ${z !== "body" ? "zone-out" : ""}" data-id="${b.id}" ${z !== "body" ? `data-zone="${z === "header" ? "Above card" : "Below card"}"` : ""} style="${styleFor(b)}">${blockInner(b)}</div>`; }
  function renderAll(focusId?: string | null, atEnd?: boolean) {
    host.innerHTML = doc.blocks.map(blkHtml).join("");
    if (focusId) focusBlock(focusId, atEnd);
  }
  function focusBlock(id, atEnd = true) {
    const ce = host.querySelector(`[data-id="${id}"] [contenteditable="true"]`);
    if (!ce) return;
    ce.focus();
    const r = document.createRange(); r.selectNodeContents(ce); r.collapse(!atEnd);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  const find = (id) => doc.blocks.find((b) => b.id === id);
  const idx = (id) => doc.blocks.findIndex((b) => b.id === id);
  function readBlock(node) {
    const b = find(node.dataset.id); if (!b) return;
    const ce = node.querySelector("[data-f]");
    if (!ce) return;
    if (ce.dataset.f === "html") b.html = unchip(ce.innerHTML);
    if (ce.dataset.f === "items") b.items = [...ce.querySelectorAll("li")].map((li) => unchip(li.innerHTML.replace(/<br>$/, "")));
    if (ce.dataset.f === "code") b.code = ce.innerText;
    if (b.type === "columns") node.querySelectorAll("[data-col]").forEach((c) => { b.columns[+c.dataset.col].html = unchip(c.innerHTML); });
  }
  host.addEventListener("input", (e) => { const n = (e.target as Element).closest<HTMLElement>(".blk"); if (n) { readBlock(n); checkTriggers(e.target, n); changed(); } });

  function insertAfter(id, b) { const i = id ? idx(id) : doc.blocks.length - 1; doc.blocks.splice(i + 1, 0, b); renderAll(TEXTY.includes(b.type) || LISTY.includes(b.type) || b.type === "code" ? b.id : null); if (!TEXTY.includes(b.type) && !LISTY.includes(b.type)) select(b.id); changed(); }
  function replaceBlock(id, type) {
    const i = idx(id); const old = doc.blocks[i];
    const b = newBlock(type);
    if (TEXTY.includes(type) && TEXTY.includes(old.type)) b.html = (old.html || "").replace(/^\/\S*/, "");
    doc.blocks[i] = b; renderAll(TEXTY.includes(type) || LISTY.includes(type) || type === "code" ? b.id : null);
    if (!TEXTY.includes(type) && !LISTY.includes(type)) select(b.id);
    changed();
  }

  // slash and {{ triggers
  function caretRect() { const s = getSelection(); if (!s.rangeCount) return null; const r = s.getRangeAt(0).cloneRange(); const rects = r.getClientRects(); return rects[0] || r.startContainer.parentElement?.getBoundingClientRect(); }
  function anchorAtCaret() { const rc = caretRect(); const a = el('<span style="position:fixed;width:1px;height:1px"></span>'); document.body.appendChild(a); if (rc) { a.style.left = rc.left + "px"; a.style.top = rc.bottom + "px"; } setTimeout(() => a.remove(), 50); return a; }
  function checkTriggers(ce, node) {
    const b = find(node.dataset.id);
    const s = getSelection(); if (!s.rangeCount) return;
    const r = s.getRangeAt(0); const t = r.startContainer.textContent?.slice(0, r.startOffset) || "";
    if (TEXTY.includes(b.type) && ce.textContent.trim() === "/") {
      const a = anchorAtCaret();
      menu(a, BLOCK_MENU.map((m) => m.header ? m : { label: m.label, icon: m.icon, onClick: () => replaceBlock(b.id, m.type) }), { search: false, width: 220 });
    } else if (t.endsWith("{{")) {
      const vars = opts.vars?.() || [];
      const a = anchorAtCaret();
      const insert = (name) => {
        const s2 = getSelection(); if (!s2.rangeCount) return; const rr = s2.getRangeAt(0);
        // remove the typed "{{"
        rr.setStart(rr.startContainer, Math.max(0, rr.startOffset - 2)); rr.deleteContents();
        const chip = el(`<span class="var-chip" contenteditable="false">${triple ? `{{{${name}}}}` : `{{${name}}}`}</span>`);
        rr.insertNode(chip); rr.setStartAfter(chip); rr.insertNode(document.createTextNode(" ")); rr.collapse(false); s2.removeAllRanges(); s2.addRange(rr);
        readBlock(node); changed();
      };
      menu(a, [{ header: "Variables" }, ...(vars.length ? vars.map((v) => ({ label: v.label || v.name, icon: "code", right: v.type, onClick: () => insert(v.name) })) : [{ label: "No variables yet", disabled: true }]), ...(opts.createVariable ? [{ sep: true }, { label: "Create variable", icon: "plus", onClick: async () => { const v = await opts.createVariable(); if (v) insert(v.name); } }] : [])], { width: 240 });
    }
  }

  // keyboard: Enter splits, Backspace merges
  host.addEventListener("keydown", (e) => {
    const node = (e.target as Element).closest<HTMLElement>(".blk"); if (!node) return;
    const b = find(node.dataset.id);
    const ce = (e.target as Element).closest<HTMLElement>("[contenteditable=true]");
    if (e.key === "Enter" && !e.shiftKey && TEXTY.includes(b.type) && !document.querySelector(".menu")) {
      e.preventDefault();
      const s = getSelection(); const r = s.getRangeAt(0);
      const tail = document.createRange(); tail.setStart(r.endContainer, r.endOffset); tail.setEndAfter(ce.lastChild || ce);
      const frag = tail.extractContents(); const tmp = document.createElement("div"); tmp.appendChild(frag);
      readBlock(node);
      const nb = newBlock("text"); nb.html = unchip(tmp.innerHTML);
      doc.blocks.splice(idx(b.id) + 1, 0, nb); renderAll(nb.id, false); changed();
    }
    if (e.key === "Enter" && !e.shiftKey && LISTY.includes(b.type)) {
      const li = getSelection().anchorNode?.parentElement?.closest("li") || (getSelection().anchorNode as Element | null)?.closest?.("li");
      if (li && !li.textContent.trim() && li === ce.lastElementChild) { e.preventDefault(); li.remove(); readBlock(node); insertAfter(b.id, newBlock("text")); }
    }
    if (e.key === "Backspace" && ce && !ce.textContent.length && TEXTY.concat(LISTY).includes(b.type) && doc.blocks.length > 1) {
      e.preventDefault(); const i = idx(b.id); doc.blocks.splice(i, 1); const prev = doc.blocks[Math.max(0, i - 1)]; renderAll(prev.id, true); changed();
    }
  });
  host.addEventListener("paste", (e) => {
    if (!(e.target as Element).closest<HTMLElement>("[contenteditable]")) return;
    if ((e.target as Element).closest<HTMLElement>(".code-blk")) return;
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, text);
  });

  // selection toolbar
  let bar = null;
  document.addEventListener("selectionchange", onSel);
  function onSel() {
    const s = getSelection();
    const inside = s.rangeCount && !s.isCollapsed && host.contains(s.anchorNode) && s.anchorNode.parentElement?.closest("[contenteditable=true]:not(.code-blk)");
    if (!inside) { bar?.remove(); bar = null; return; }
    const rect = s.getRangeAt(0).getBoundingClientRect();
    if (!bar) {
      bar = el(`<div class="fmt-bar"><button data-c="bold"><b>B</b></button><button data-c="italic"><i>I</i></button><button data-c="underline"><u>U</u></button><button data-c="strikeThrough"><s>S</s></button><button data-c="link">${icon("link", 13)}</button></div>`);
      bar.addEventListener("mousedown", (e) => e.preventDefault());
      bar.addEventListener("click", (e) => {
        const c = (e.target as Element).closest<HTMLElement>("[data-c]")?.dataset.c; if (!c) return;
        if (c === "link") {
          const range = getSelection().getRangeAt(0).cloneRange();
          popover(bar, `<div class="row-flex" style="padding:6px;gap:4px">${icon("link", 13, "dim")}<input class="input" placeholder="https://" style="height:28px;border:0;background:transparent"><button class="ibtn" data-ok>${icon("check")}</button></div>`, { width: 320, onMount(p, close) {
            const inp = p.querySelector("input"); inp.focus();
            const ok = () => { let u = inp.value.trim(); if (u && !/^(https?:|mailto:|\{\{)/.test(u)) u = "https://" + u; const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(range); if (u) document.execCommand("createLink", false, u); else document.execCommand("unlink"); const n = range.startContainer.parentElement.closest(".blk"); if (n) { readBlock(n); changed(); } close(); };
            p.querySelector("[data-ok]").onclick = ok; inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") ok(); });
          } });
          return;
        }
        document.execCommand(c);
        const n = getSelection().anchorNode?.parentElement?.closest(".blk"); if (n) { readBlock(n); changed(); }
      });
      document.body.appendChild(bar);
    }
    bar.style.left = Math.max(8, rect.left + rect.width / 2 - 70) + "px";
    bar.style.top = Math.max(8, rect.top - 40) + "px";
  }

  // block selection & inspector
  host.addEventListener("mousedown", (e) => {
    const n = (e.target as Element).closest<HTMLElement>(".blk"); if (!n) return;
    if ((e.shiftKey || e.metaKey || e.ctrlKey) && selected && n.dataset.id !== selected) {
      if (e.shiftKey) { // a range from the current block
        const a = idx(selected), z = idx(n.dataset.id);
        for (const b of doc.blocks.slice(Math.min(a, z), Math.max(a, z) + 1)) multi.add(b.id);
      } else if (multi.has(n.dataset.id)) multi.delete(n.dataset.id); else multi.add(n.dataset.id);
      host.querySelectorAll(".blk").forEach((x) => x.classList.toggle("sel", x.dataset.id === selected || multi.has(x.dataset.id)));
      opts.inspectorHost && renderInspector();
      return;
    }
    if (n.dataset.id !== selected || multi.size) select(n.dataset.id);
  });
  function select(id) {
    selected = id; multi.clear();
    host.querySelectorAll(".blk").forEach((n) => n.classList.toggle("sel", n.dataset.id === id));
    opts.inspectorHost && renderInspector();
  }
  /** Selected block ids in document order: the multi-selection, else the selected block. */
  function selectedIds() { const set = new Set([...(selected ? [selected] : []), ...multi]); return doc.blocks.filter((b) => set.has(b.id)).map((b) => b.id); }
  function deselect() { selected = null; multi.clear(); host.querySelectorAll(".blk.sel").forEach((n) => n.classList.remove("sel")); opts.inspectorHost && renderInspector(); }
  container.addEventListener("click", (e) => {
    if ((e.target as Element).closest<HTMLElement>("[data-add]")) menu((e.target as Element).closest<HTMLElement>("[data-add]"), BLOCK_MENU.map((m) => m.header ? m : { label: m.label, icon: m.icon, onClick: () => insertAfter(selected || doc.blocks.at(-1)?.id, newBlock(m.type)) }), { width: 220 });
    if ((e.target as Element).closest<HTMLElement>(".html-blk")) editHtml(find((e.target as Element).closest<HTMLElement>(".blk").dataset.id));
  });

  function row(label, inner) { return `<div class="insp-row"><span>${label}</span><div>${inner}</div></div>`; }
  function inp(key, val, ph = "", extra = "") { return `<input class="input" data-k="${key}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" ${extra}>`; }
  function color(key, val) { return `<div class="input-wrap"><input class="input mono" data-k="${key}" value="${esc(val || "")}" placeholder="#211F20" style="padding-right:30px"><span class="trail" style="right:9px"><span class="swatch" style="background:${esc(val || "transparent")}"></span></span></div>`; }
  function sel(key, val, options) { return selectHtml(key, options.map((o) => typeof o === "string" ? { value: o, label: o } : o), val); }
  const TYPE_LABEL = Object.fromEntries(BLOCK_MENU.filter((m) => m.type).map((m) => [m.type, m.label]));
  function renderInspector() {
    const h = opts.inspectorHost;
    if (!selected) { h.classList.add("hidden"); return; }
    const b = find(selected); if (!b) { h.classList.add("hidden"); return; }
    h.classList.remove("hidden");
    const st = b.style || {};
    const many = selectedIds().length;
    let s = `<div class="insp-head">Section ${icon("chevron-right", 11)} <b>${many > 1 ? `${many} blocks` : TYPE_LABEL[b.type] || b.type}</b><span class="acts">${opts.onAiRewrite ? `<button class="ibtn" data-act="ai" title="Rewrite with AI">${icon("sparkle", 13)}</button>` : ""}<button class="ibtn" data-act="up" title="Move up">${icon("arrow-up", 13)}</button><button class="ibtn" data-act="down" title="Move down" style="transform:rotate(180deg)">${icon("arrow-up", 13)}</button><button class="ibtn" data-act="dup" title="Duplicate">${icon("copy", 13)}</button><button class="ibtn" data-act="del" title="Delete">${icon("trash", 13)}</button></span></div>`;
    if (TEXTY.includes(b.type) || LISTY.includes(b.type) || b.type === "columns") {
      s += `<div class="insp-sec"><h4>Typography</h4>${row("Color", color("style.color", st.color))}${b.type !== "title" && b.type !== "heading" ? row("Font size", inp("style.fontSize", st.fontSize ?? 16, "16")) : ""}${row("Line height", inp("style.lineHeight", st.lineHeight ?? 1.6))}${row("Weight", sel("style.weight", st.weight || "Regular", ["Regular", "Medium", "Semibold", "Bold"]))}${row("Align", sel("style.align", st.align || "left", ["left", "center", "right"]))}</div>`;
    }
    if (b.type === "button") s += `<div class="insp-sec"><h4>Button</h4>${row("Text", inp("text", b.text))}${row("Fill", color("fill", b.fill))}${row("Text", color("color", b.color))}${row("Radius", inp("radius", b.radius, "6"))}${row("Width", sel("width", b.width || "Auto", ["Auto", "Full"]))}${row("Align", sel("align", b.align || "left", ["left", "center", "right"]))}</div><div class="insp-sec"><h4>Link</h4>${row("URL", inp("href", b.href, "https://"))}</div>`;
    if (b.type === "image") s += `<div class="insp-sec"><h4>Image</h4><button class="btn btn-secondary btn-sm" data-act="upload">${icon("upload", 12)} Upload image</button>${row("URL", inp("src", b.src, "https://"))}${row("Alt text", inp("alt", b.alt))}${row("Width", inp("width", b.width, "600"))}${row("Link", inp("href", b.href, "https://"))}${row("Align", sel("align", b.align || "left", ["left", "center", "right"]))}${row("Radius", inp("style.radius", st.radius ?? 0, "0"))}</div>`;
    if (doc.page?.layout === "card") s += `<div class="insp-sec"><h4>Position</h4>${row("Place", sel("zone", b.zone || "body", [{ value: "header", label: "Above the card" }, { value: "body", label: "In the card" }, { value: "footer", label: "Below the card" }]))}</div>`;
    if (b.type === "header") { h.innerHTML = headerInspector(b); bindSelects(h, (key, value) => applyHeader(key, value)); return; }
    if (b.type === "logo") s += `<div class="insp-sec"><h4>Logo</h4><button class="btn btn-secondary btn-sm" data-act="upload">${icon("upload", 12)} Upload logo</button>${row("Image URL", inp("src", b.src, "https://"))}${row("Brand name", inp("text", b.text))}${row("Height", inp("height", b.height, "32"))}${row("Link", inp("href", b.href, "https://"))}${row("Align", sel("align", b.align || "left", ["left", "center", "right"]))}<p class="hint">Without an image, the brand name is shown as text.</p></div>`;
    if (b.type === "callout") s += `<div class="insp-sec"><h4>Callout</h4>${row("Title", inp("title", b.title, "Optional"))}${row("Fill", color("background", b.background))}${row("Accent", color("accent", b.accent))}${row("Radius", inp("radius", b.radius ?? 10, "10"))}</div>`;
    if (b.type === "otp") s += `<div class="insp-sec"><h4>Verification code</h4>${row("Code", inp("code", b.code, "{{code}}"))}${row("Size", inp("size", b.size ?? 32, "32"))}${row("Fill", color("background", b.background))}${row("Align", sel("align", b.align || "left", ["left", "center"]))}<p class="hint">Use a variable like {{code}} and pass the code when you send.</p></div>`;
    if (b.type === "rows") s += `<div class="insp-sec"><h4>Rows</h4>${(b.rows || []).map((r, i) => `<div class="rows-edit">${inp(`rows.${i}.label`, r.label, "Label")}${inp(`rows.${i}.value`, r.value, "Value")}${sel(`rows.${i}.strong`, r.strong ? "Bold" : "Normal", ["Normal", "Bold"])}<button class="ibtn" data-act="rowdel" data-i="${i}" title="Remove row">${icon("x", 12)}</button></div>`).join("")}<button class="btn btn-ghost btn-sm" data-act="rowadd">${icon("plus", 12)} Add row</button></div>
      <div class="insp-sec"><h4>Total</h4>${b.total ? `${row("Label", inp("total.label", b.total.label, "Total"))}${row("Value", inp("total.value", b.total.value))}<button class="btn btn-ghost btn-sm" data-act="totaldel">Remove total</button>` : `<button class="btn btn-ghost btn-sm" data-act="totaladd">${icon("plus", 12)} Add a total</button>`}</div>`;
    if (b.type === "divider") s += `<div class="insp-sec"><h4>Divider</h4>${row("Color", color("style.color", st.color || "#E6E6E6"))}</div>`;
    if (b.type === "spacer") s += `<div class="insp-sec"><h4>Spacer</h4>${row("Height", inp("height", b.height, "24"))}</div>`;
    if (b.type === "columns") s += `<div class="insp-sec"><h4>Columns</h4>${row("Count", sel("columnsCount", String(b.columns.length), ["2", "3"]))}</div>`;
    if (b.type === "social") s += `<div class="insp-sec"><h4>Social links</h4>${(b.links || []).map((l, i) => row(esc(l.network), inp(`links.${i}.url`, l.url, "https://"))).join("")}<button class="btn btn-ghost btn-sm" data-act="addsocial">${icon("plus", 12)} Add link</button></div>`;
    if (b.type === "footer") s += `<div class="insp-sec"><h4>Unsubscribe footer</h4>${row("Content", inp("reason", b.reason))}${row("Links", sel("unsubscribe", b.unsubscribe === false ? "Off" : "On", [{ value: "On", label: "Unsubscribe, Preferences" }, { value: "Off", label: "None (transactional)" }]))}${row("Address", inp("address", b.address, "Company · Street, City"))}<p class="hint">Bulk email must include a postal address and an unsubscribe link.</p></div>`;
    if (b.type === "html") s += `<div class="insp-sec"><h4>HTML block</h4><p class="hint">Write or paste raw HTML. It’s inserted as-is, so test it in the clients you care about.</p><button class="btn btn-secondary btn-sm" data-act="html">${icon("code", 12)} Edit HTML</button></div>`;
    if (b.type === "code") s += `<div class="insp-sec"><h4>Attributes</h4>${row("Language", sel("language", b.language || "JavaScript", ["JavaScript", "TypeScript", "Python", "Go", "Ruby", "PHP", "JSON", "HTML", "Shell"]))}${row("Theme", `<span class="dim" style="font-size:calc(12px + var(--fs-up, 0px))">Delivrie Dark</span>`)}</div>`;
    s += `<div class="insp-sec"><h4>Spacing</h4>${row("Padding", inp("style.padding", st.padding ?? "", "0 0 12 0"))}${row("Margin", inp("style.margin", st.margin ?? "", "0"))}</div>`;
    if (!["divider", "spacer", "html", "logo", "otp", "callout"].includes(b.type)) s += `<div class="insp-sec"><h4>Background</h4>${row("Color", color("style.background", st.background && st.background !== "None" ? st.background : ""))}</div><div class="insp-sec"><h4>Border</h4>${row("Radius", inp("style.radius", st.radius ?? 0, "0"))}</div>`;
    h.innerHTML = s;
    bindSelects(h, (key, value) => apply(key, value));
  }
  // Figma 5.2 · Insert header and 5.3 · Brand it.
  function headerInspector(b) {
    const sw = (k, c, label) => `<button class="hi-sw${(b.bg || (b.layout === "dark" ? "dark" : b.layout === "hero" ? "brand" : "white")) === k ? " on" : ""}" data-hk="bg" data-hv="${k}" title="${label}" style="background:${c}"></button>`;
    const tog = (k, label, on) => `<label class="hi-tog"><span>${label}</span><span class="switch"><input type="checkbox" data-hk="${k}" ${on ? "checked" : ""}><i></i></span></label>`;
    const f = (k, label, ph = "") => `<div class="field"><label>${label}</label><input class="input" data-hk="${k}" value="${esc(b[k] ?? "")}" placeholder="${esc(ph)}"></div>`;
    const accent = b.accent || doc.page?.accent || "#3e63dd";
    const logoName = b.logo_url ? (() => { const f = b.logo_url.split("/").pop().replace(/^\d+-/, ""); try { return decodeURIComponent(f); } catch { return f; } })() : "Text logo";
    return `<div class="hi"><div class="hi-head"><h3>Header</h3><span class="acts"><button class="ibtn" data-act="up" title="Move up">${icon("arrow-up", 13)}</button><button class="ibtn" data-act="del" title="Remove header">${icon("trash", 13)}</button></span></div>
      <div class="field"><label>Layout</label>${selectHtml("layout", HEADER_LAYOUTS.map((l) => ({ value: l.id, label: l.name })), b.layout)}</div>
      <div class="field"><label>Pick a layout</label><div class="hi-grid">${HEADER_LAYOUTS.map((l) => `<button class="hi-l${l.id === b.layout ? " on" : ""}" data-hk="layout" data-hv="${l.id}"><i class="${l.id}" style="${l.id === "hero" ? `background:${accent}` : ""}"></i><span>${l.name}</span></button>`).join("")}</div></div>
      <div class="field"><label>Logo</label><div class="hi-logo"><button class="input hi-file" data-act="hlogo">${icon("image", 13)}<span class="ellipsis">${esc(logoName)}</span>${icon("chevron-down", 12)}</button></div></div>
      <div class="field"><label>Background</label><div class="hi-sws">${sw("white", "#ffffff", "White")}${sw("light", "#f4f4f6", "Light grey")}${sw("brand", accent, "Brand colour")}${sw("dark", "#111113", "Dark")}</div></div>
      <div class="field"><label>Alignment</label><div class="seg">${["left", "center"].map((a) => `<button class="${(b.align || "left") === a ? "on" : ""}" data-hk="align" data-hv="${a}">${a === "left" ? "Left" : "Center"}</button>`).join("")}</div></div>
      ${b.layout === "hero" ? f("title", "Title") + f("sub", "Subtitle") + f("cta_text", "Button") + f("cta_href", "Button link", "https://") : ""}
      ${b.layout === "order" ? f("order_text", "Order line", "Order {{order_id}}") + f("meta", "Detail", "Placed {{placed_at}}") + (b.status !== false ? f("status_text", "Status", "{{status|Shipped}}") : "") : ""}
      ${b.layout === "preheader" ? f("pre", "Preheader text") : ""}
      ${b.layout === "newsletter" ? f("issue", "Issue") + f("date", "Date") + f("title", "Title", b.name) : ""}
      ${b.layout === "links" ? `<div class="field"><label>Links</label>${(b.links || []).map((l, i) => `<div class="hi-link"><input class="input" data-hk="links.${i}.label" value="${esc(l.label)}" placeholder="Label"><input class="input" data-hk="links.${i}.href" value="${esc(l.href)}" placeholder="https://"><button class="ibtn" data-hk="linkdel" data-hv="${i}" title="Remove">${icon("x", 12)}</button></div>`).join("")}<button class="btn btn-ghost btn-sm" data-hk="linkadd" data-hv="1">${icon("plus", 12)} Add link</button></div>` : ""}
      <div class="hi-togs">${b.layout === "order" ? tog("status", "Show order status", b.status !== false) : ""}${tog("view", "Show “View in browser”", !!b.view)}${tog("brand_font", "Use brand kit fonts", b.brand_font !== false)}</div>
      ${opts.headerNote ? `<div class="hi-note">${icon("layers", 13)}<span>${opts.headerNote(b)}</span></div>` : ""}</div>`;
  }
  function applyHeader(key, value) {
    const b = find(selected); if (!b) return;
    if (key === "layout" && value !== b.layout) { const keep = { logo_url: b.logo_url, logo_dark_url: b.logo_dark_url, name: b.name, accent: b.accent }; Object.keys(b).forEach((k) => { if (!["id", "type", "zone"].includes(k)) delete b[k]; }); Object.assign(b, headerDefaults(value), keep); }
    else if (key.startsWith("links.")) { const [, i, f] = key.split("."); b.links[+i][f] = value; }
    else if (key === "linkadd") b.links = [...(b.links || []), { label: "", href: "https://" }];
    else if (key === "linkdel") b.links.splice(+value, 1);
    else b[key] = value;
    const node = host.querySelector(`[data-id="${b.id}"]`);
    if (node) node.outerHTML = blkHtml(b);
    host.querySelector(`[data-id="${b.id}"]`)?.classList.add("sel");
    if (["layout", "bg", "align", "linkadd", "linkdel", "status"].includes(key)) renderInspector();
    changed(); opts.onHeader?.(b);
  }
  function apply(key, value) {
    const b = find(selected); if (!b) return;
    if (key === "columnsCount") { const n = +value; while (b.columns.length < n) b.columns.push({ html: "Column" }); b.columns.length = n; }
    else if (key.startsWith("style.")) { b.style = { ...(b.style || {}), [key.slice(6)]: value }; }
    else if (key.startsWith("links.")) { const [, i, f] = key.split("."); b.links[+i][f] = value; }
    else if (key === "unsubscribe") { b.unsubscribe = value !== "Off"; }
    else if (key.startsWith("rows.")) { const [, i, f] = key.split("."); b.rows[+i][f] = f === "strong" ? value === "Bold" : value; }
    else if (key.startsWith("total.")) { b.total = { ...(b.total || {}), [key.slice(6)]: value }; }
    else b[key] = ["radius", "width", "height", "size"].includes(key) ? (value === "" ? "" : Number(value) || 0) : value;
    const node = host.querySelector(`[data-id="${b.id}"]`);
    if (node && !node.contains(document.activeElement)) { node.outerHTML = blkHtml(b); }
    else if (node) node.setAttribute("style", styleFor(b));
    changed();
  }
  if (opts.inspectorHost) {
    opts.inspectorHost.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.dataset.hk && t.type !== "checkbox") applyHeader(t.dataset.hk, t.value); });
    opts.inspectorHost.addEventListener("change", (e) => { const t = e.target as HTMLInputElement; if (t.dataset.hk && t.type === "checkbox") applyHeader(t.dataset.hk, t.checked); });
    opts.inspectorHost.addEventListener("click", (e) => { const t = (e.target as Element).closest<HTMLElement>("button[data-hk]"); if (t) applyHeader(t.dataset.hk, t.dataset.hv); });
    opts.inspectorHost.addEventListener("input", (e) => { const k = e.target.dataset.k; if (k) { apply(k, e.target.value); const sw = e.target.parentElement.querySelector(".swatch"); if (sw) sw.style.background = e.target.value; } });
    opts.inspectorHost.addEventListener("click", async (e) => {
      const a = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act; if (!a) return;
      const b = find(selected); const i = idx(selected);
      if (a === "ai") { opts.onAiRewrite?.(selectedIds(), (e.target as Element).closest("[data-act]")); return; }
      if (a === "del") { doc.blocks.splice(i, 1); if (!doc.blocks.length) doc.blocks.push(newBlock("text")); selected = null; renderAll(); renderInspector(); changed(); }
      if (a === "dup") { const c = structuredClone(b); c.id = uid(); doc.blocks.splice(i + 1, 0, c); selected = c.id; renderAll(); renderInspector(); changed(); }
      if (a === "up" && i > 0) { [doc.blocks[i - 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i - 1]]; renderAll(); changed(); }
      if (a === "down" && i < doc.blocks.length - 1) { [doc.blocks[i + 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i + 1]]; renderAll(); changed(); }
      if (a === "html") editHtml(b);
      if (a === "addsocial") { const net = prompt("Network name (e.g. YouTube, Website)"); if (net) { b.links.push({ network: net, label: net, url: "" }); renderInspector(); changed(); } }
      if (a === "upload") uploadImage(b);
      if (a === "hlogo") {
        const br = state.team?.brand || {};
        menu((e.target as Element).closest("[data-act]"), [
          ...(br.logo_url ? [{ label: "Brand kit logo", icon: "image", onClick: () => { b.logo_url = br.logo_url; applyHeader("logo_url", br.logo_url); } }] : []),
          { label: "Upload logo", icon: "upload", onClick: () => uploadImage(b, "logo_url") },
          { label: "Text logo", icon: "edit", onClick: () => applyHeader("logo_url", "") },
          ...(b.logo_url ? [{ sep: true }, { label: b.logo_dark_url ? "Replace light logo for dark mode" : "Upload light logo for dark mode", icon: "upload", onClick: () => uploadImage(b, "logo_dark_url") }] : []),
        ], { width: 260 });
      }
      if (a === "rowadd") { b.rows.push({ label: "", value: "" }); renderInspector(); apply("rows", b.rows); }
      if (a === "rowdel") { b.rows.splice(+(e.target as Element).closest<HTMLElement>("[data-i]").dataset.i, 1); renderInspector(); apply("rows", b.rows); }
      if (a === "totaladd") { b.total = { label: "Total", value: "" }; renderInspector(); apply("total", b.total); }
      if (a === "totaldel") { delete b.total; renderInspector(); apply("rows", b.rows); }
    });
  }
  async function uploadImage(b, field = "src") {
    const f = el('<input type="file" accept="image/png,image/jpeg,image/gif,image/webp">');
    f.onchange = async () => {
      const picked = f.files[0]; if (!picked) return;
      if (picked.size > 25 * 1024 * 1024) return toast("Images must be under 25 MB", "err");
      try {
        // Resized and compressed for email first (logos need less width than photos).
        const shrunk = await shrinkImage(picked, { maxWidth: b.type === "header" || b.type === "logo" ? 600 : 1200 });
        const file = shrunk.file, saved = shrinkNote(shrunk);
        if (file.size > 5 * 1024 * 1024) return toast("This image is still over 5 MB after compressing. Try a smaller one.", "err");
        const path = `${state.team.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
        const { error } = await sb.storage.from("email-assets").upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        const url = `${location.origin}/media/${path}`;
        const tail = saved ? ` · compressed ${saved}` : "";
        if (b.type === "header") { applyHeader(field, url); renderInspector(); toast((field === "logo_dark_url" ? "Light logo added. It shows when the reader uses dark mode." : "Logo uploaded") + tail); return; }
        b.src = url;
        if (b.type !== "logo") b.alt ||= picked.name.replace(/\.\w+$/, "");
        apply("src", b.src); renderInspector(); toast("Image uploaded" + tail);
      } catch (e) { errToast(e); }
    };
    f.click();
  }
  async function editHtml(b) {
    await modal({ title: "Edit HTML", size: "xl", body: `<p class="desc">Write or paste raw HTML. It’s inserted as-is, so test it in the clients you care about.</p><textarea class="textarea mono" rows="16" style="font-size:calc(12.5px + var(--fs-up, 0px))">${esc(b.html)}</textarea>`, foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Save</button>`, onMount(m, close) { m.querySelector("[data-ok]").onclick = () => { b.html = m.querySelector("textarea").value; renderAll(); select(b.id); changed(); close(true); }; } });
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector(".overlay,.menu")) deselect(); });

  function getDoc() { return { ...doc, blocks: doc.blocks.map((b) => ({ ...b })) }; }
  renderAll();
  /** Replaces the blocks with these ids (they may be spread out) with new blocks, placed where the first one was. */
  function replaceBlocks(ids: string[], blocks: Block[]) {
    const set = new Set(ids);
    const first = doc.blocks.findIndex((b) => set.has(b.id));
    if (first < 0) return;
    doc.blocks = doc.blocks.filter((b, i) => i < first || !set.has(b.id));
    doc.blocks.splice(first, 1, ...blocks);
    selected = blocks[0]?.id || null; multi.clear(); for (const b of blocks.slice(1)) multi.add(b.id);
    renderAll(); opts.inspectorHost && renderInspector(); changed();
  }
  return {
    getDoc, select, deselect, selectedIds, replaceBlocks, applyHeader, refreshInspector: () => opts.inspectorHost && renderInspector(),
    /** Saves after a programmatic change (setDoc doesn't fire onChange). */
    changedNow: changed,
    /** Applies a document from elsewhere (an agent's edit) without firing onChange. */
    applyRemote(d) { doc = structuredClone(d); if (!doc.blocks?.length) doc.blocks = [newBlock("text")]; const keep = doc.blocks.some((b) => b.id === selected); if (!keep) { selected = null; multi.clear(); } renderAll(); opts.inspectorHost && renderInspector(); for (const id of (d.changed || [])) host.querySelector(`[data-id="${id}"]`)?.classList.add("blk-flash"); },
    setDoc(d) { doc = structuredClone(d); if (!doc.blocks?.length) doc.blocks = [newBlock("text")]; selected = null; renderAll(); opts.inspectorHost && renderInspector(); },
    setPage(p) { doc.page = { ...(doc.page || {}), ...p }; if ("layout" in p) { renderAll(); opts.inspectorHost && renderInspector(); } changed(); },
    addBlock(type) { insertAfter(selected || doc.blocks.at(-1)?.id, newBlock(type)); },
    destroy() { document.removeEventListener("selectionchange", onSel); bar?.remove(); },
  };
}

export function previewModal(doc, opts: { subject?: string; previewText?: string; transform?: (html: string) => string } = {}) {
  const raw = renderBlocks(doc, { subject: opts.subject, previewText: opts.previewText });
  const html = opts.transform ? opts.transform(raw) : raw;
  return modal({ title: "Preview", size: "xl", body: `<div class="row-flex"><div class="seg-tabs" style="margin:0"><button class="seg-tab on" data-w="680">Desktop</button><button class="seg-tab" data-w="375">Mobile</button></div><span class="grow"></span><button class="btn btn-ghost btn-sm" data-copy="${esc(html)}" data-copy-msg="HTML copied">${icon("copy", 12)} Copy HTML</button></div><div style="background:#0a0b0c;padding:16px;border-radius:10px;display:flex;justify-content:center"><iframe class="preview-frame" style="width:680px;height:60vh" sandbox></iframe></div>`, onMount(m) {
    const fr = m.querySelector("iframe"); fr.srcdoc = html;
    m.querySelectorAll("[data-w]").forEach((b) => b.onclick = () => { m.querySelectorAll("[data-w]").forEach((x) => x.classList.toggle("on", x === b)); fr.style.width = b.dataset.w + "px"; });
  } });
}

export function pageStylePopover(anchor, doc, onChange, extra: { brandButton?: string; onApplyBrand?: () => void } = {}) {
  const p = { ...DEFAULT_STYLE.page, ...(doc.page || {}) };
  const card = p.layout === "card";
  const fontName = Object.keys(FONTS).find((k) => FONTS[k] === p.font) || "System";
  const field = (k, label, v) => `<div class="insp-row"><span>${label}</span><input class="input mono" data-p="${k}" value="${esc(v ?? "")}"></div>`;
  const opt = (v, cur, label = v) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  popover(anchor, `<div class="insp-sec" style="border:0"><h4>Email styles</h4>
    ${extra.brandButton || ""}
    <div class="insp-row"><span>Layout</span><select class="input" data-p="layout">${opt("card", card ? "card" : "plain", "Card")}${opt("plain", card ? "card" : "plain", "Plain")}</select></div>
    <div class="insp-row"><span>Font</span><select class="input" data-p="font">${Object.keys(FONTS).map((f) => opt(f, fontName)).join("")}</select></div>
    ${field("background", "Background", p.background)}${card ? field("cardBackground", "Card", p.cardBackground || "#ffffff") + field("radius", "Card radius", p.radius ?? 12) : ""}
    ${field("heading", "Headings", p.heading || p.text)}${field("text", "Text", p.text)}${field("muted", "Muted", p.muted)}${field("accent", "Accent", p.accent)}${field("width", "Width", p.width)}</div>`, { width: 300, onMount(el2, close) {
      const set = (e) => { const k = e.target.dataset.p; if (!k) return; const v = e.target.value; onChange({ [k]: k === "width" ? Number(v) || 600 : k === "radius" ? Number(v) || 0 : k === "font" ? FONTS[v] : k === "layout" ? (v === "card" ? "card" : undefined) : v }); if (k === "layout") close?.(); };
      el2.addEventListener("input", set); el2.addEventListener("change", (e) => { if (e.target.tagName === "SELECT") set(e); });
      el2.querySelector("[data-apply-brand]")?.addEventListener("click", () => { close?.(); extra.onApplyBrand?.(); });
    } });
}

/** The Styles popover with the brand kit button, for the template and broadcast editors. save(doc) stores the new content. */
export function stylesPopover(anchor, ed, save, navigate) {
  const brandable = canBrand(state.team?.plan_transactional);
  const brandButton = brandable
    ? `<button class="btn btn-secondary btn-sm" data-apply-brand style="width:100%;margin-bottom:12px">${icon("sparkle", 12)} Apply brand kit</button>`
    : `<p class="hint" style="margin:0 0 12px">Put your logo and colours on every email with a <a href="/billing">brand kit</a>, on Starter and above.</p>`;
  pageStylePopover(anchor, ed.getDoc(), (p) => ed.setPage(p), { brandButton, onApplyBrand: () => {
    if (!Object.keys(state.team?.brand || {}).length) { toast("Set up your brand kit first"); return navigate("/settings/brand"); }
    const d = applyBrand(ed.getDoc(), state.team.brand, state.team?.name); ed.setDoc(d); save(d); toast("Brand kit applied");
  } });
}

export { renderBlocks, blocksToText };
