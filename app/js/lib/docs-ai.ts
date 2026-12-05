// "Ask AI" on delivrie.io/docs: a panel where anyone can ask about Delivrie and get an answer from the docs, streamed,
// with numbered sources that link to the exact section. The server side is supabase/functions/delivrie/docs-ai.ts.
// The conversation survives moving between docs pages (kept in memory and in sessionStorage for this tab).
import { esc, icon, copyText, toast } from "./ui.js";
import { renderMarkdown } from "./md.js";

interface Source { n: number; title: string; url: string; kind: string }
interface Msg { role: "user" | "assistant"; content: string; sources?: Source[]; error?: string; done?: boolean }

const STORE = "dlv_docs_ai";
let msgs: Msg[] = [];
let open = false, busy = false, ctrl: AbortController | null = null;
let host: HTMLElement | null = null;
try { const s = JSON.parse(sessionStorage.getItem(STORE) || "null"); if (Array.isArray(s?.msgs)) { msgs = s.msgs.filter((m: Msg) => m.done !== false); open = !!s.open; } } catch { /* private mode */ }
const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify({ msgs: msgs.slice(-20), open })); } catch { /* full or blocked */ } };

const GENERAL = ["How do I give my AI agent its own email address?", "How do I send my first email from Node?", "Why would my emails go to spam?", "What do the plans cost?"];
const BY_PAGE: [RegExp, string[]][] = [
  [/inbox|imap|live-events/, ["How do pods work?", "How do I read an inbox with IMAP?", "How do I get new mail without a webhook?"]],
  [/domain|dmarc/, ["What DNS records do I need?", "My domain won't verify. What should I check?"]],
  [/webhook/, ["How do I verify a webhook signature?", "Which events can I subscribe to?"]],
  [/broadcast|contact/, ["How do I schedule a broadcast?", "What happens when I reach my contact limit?"]],
  [/skills|agent-plugins|mcp/, ["Which skill should my agent use to add password resets?", "How do I connect Claude Code to Delivrie?"]],
  [/send-email|sdks|idempotency/, ["How do idempotency keys work?", "How do I send with attachments?"]],
  [/api\//, ["Show me this endpoint with curl", "What errors can this return?"]],
];
const suggestions = () => [...(BY_PAGE.find(([re]) => re.test(location.pathname))?.[1] || []), ...GENERAL].slice(0, 4);

/** Answer Markdown → HTML: [n] citations become links to their source; links are limited to http(s) and site paths. */
/** Tidies citations before rendering: none inside tables, none before punctuation ("free [1]." → "free.[1]"),
 * no space before them, and repeats in a row dropped ("[2][2]"). */
function tidyCites(text: string) {
  return text.split("\n").map((line) => /^\s*\|/.test(line) ? line.replace(/\s*\[\d{1,2}\](?!\()/g, "") : line).join("\n")
    .replace(/\s+((?:\[\d{1,2}\](?!\())+)/g, "$1")
    .replace(/((?:\[\d{1,2}\](?!\())+)([.,;:!?])/g, "$2$1")
    .replace(/(\[\d{1,2}\])\1+/g, "$1");
}
/** While an answer streams in, its last lines are often half-written Markdown (an open code block, half a table row,
 * "**bo", "[3"). Shows only what renders cleanly, so the text doesn't jump between raw symbols and formatting. */
function settle(text: string) {
  let t = text.replace(/\[\d{0,2}$/, "");
  const fences = (t.match(/^```/gm) || []).length;
  if (fences % 2) return t + "\n```";
  const lines = t.split("\n");
  // A table shows once its header and separator rows are in; a half-written row waits for its end.
  let k = lines.length;
  while (k > 0 && /^\s*\|/.test(lines[k - 1])) k--;
  if (k < lines.length) {
    const rows = lines.slice(k);
    if (rows.length < 2 || !/^\s*\|[\s:|-]+\|\s*$/.test(rows[1])) lines.length = k;
    else if (!/\|\s*$/.test(rows[rows.length - 1])) lines.length = lines.length - 1;
    t = lines.join("\n");
  }
  const last = t.slice(t.lastIndexOf("\n") + 1);
  if ((last.match(/\*\*/g) || []).length % 2) t = t.slice(0, t.lastIndexOf("**"));
  if ((last.replace(/``+/g, "").match(/`/g) || []).length % 2) t = t.slice(0, t.lastIndexOf("`"));
  return t.replace(/\[([^\]\n]*)\]\([^)\n]*$/, "$1").replace(/\[([^\]\n]*)$/, "$1");
}
function answerHtml(m: Msg) {
  const src = tidyCites(m.done ? m.content : settle(m.content)).replace(/\[(\d{1,2})\](?!\()/g, (all, n) => { const s = m.sources?.find((x) => x.n === +n); return s ? `[${n}](${s.url})` : ""; });
  const { html } = renderMarkdown(src);
  const box = document.createElement("div"); box.innerHTML = html;
  box.querySelectorAll("a").forEach((a) => {
    const href = a.getAttribute("href") || "";
    if (!/^(https?:\/\/|\/|#)/.test(href)) { a.replaceWith(document.createTextNode(a.textContent || "")); return; }
    if (/^\d{1,2}$/.test(a.textContent || "")) { a.className = "dai-cite"; a.title = m.sources?.find((s) => s.url === href)?.title || ""; }
    if (/^https?:/.test(href) && !href.startsWith("https://delivrie.io")) { a.target = "_blank"; a.rel = "noopener"; a.dataset.native = ""; }
  });
  // Citations next to each other sit together as one small superscript group.
  box.querySelectorAll("a.dai-cite").forEach((a) => {
    if (a.parentElement?.classList.contains("dai-cites")) return;
    const sup = document.createElement("sup"); sup.className = "dai-cites";
    a.before(sup);
    let n: ChildNode | null = a;
    while (n && n instanceof HTMLAnchorElement && n.classList.contains("dai-cite")) { const next = n.nextSibling; sup.appendChild(n); n = next; }
  });
  // In a list where bullets in a row cite the same source, show it once, on the last of them.
  box.querySelectorAll("ul, ol").forEach((list) => {
    const items = [...list.children].map((li) => [...li.querySelectorAll(":scope > sup.dai-cites, :scope > p > sup.dai-cites")].pop() || null);
    items.forEach((sup, i) => { const next = items[i + 1]; if (sup && next && sup.textContent === next.textContent) sup.remove(); });
  });
  return box.innerHTML;
}
function msgHtml(m: Msg, i: number) {
  if (m.role === "user") return `<div class="dai-q">${esc(m.content)}</div>`;
  const thinking = !m.content && !m.error && !m.done;
  const used = (m.sources || []).filter((s) => m.content.includes(`[${s.n}]`));
  const shown = used.length ? used : (m.sources || []).slice(0, 3);
  return `<div class="dai-a" data-i="${i}">
    ${thinking ? `<div class="dai-thinking"><span></span><span></span><span></span> Reading the docs</div>` : `<div class="dai-md">${answerHtml(m)}</div>`}
    ${m.error ? `<div class="dai-err">${icon("alert", 13)} ${esc(m.error)}</div>` : ""}
    ${m.done && shown.length ? `<div class="dai-src"><span class="dim">Sources</span>${shown.map((s) => `<a href="${esc(s.url)}" ${/^https?:/.test(s.url) ? 'target="_blank" rel="noopener" data-native' : ""}><b>${s.n}</b>${esc(s.title)}</a>`).join("")}</div>` : ""}
    ${m.done && m.content ? `<div class="dai-acts"><button data-dai-copy="${i}">${icon("copy", 12)} Copy</button><button data-dai-retry="${i}">${icon("refresh", 12)} Ask again</button></div>` : ""}
  </div>`;
}

function render() {
  if (!host) return;
  const panel = host.querySelector<HTMLElement>(".dai-panel"), fab = host.querySelector<HTMLElement>(".dai-fab");
  panel.classList.toggle("open", open); fab.hidden = open;
  document.documentElement.classList.toggle("dai-open", open);
  const list = panel.querySelector<HTMLElement>(".dai-list");
  list.innerHTML = msgs.length ? msgs.map(msgHtml).join("") : `<div class="dai-empty">
      <div class="dai-mark">${icon("sparkle", 18)}</div>
      <h3>Ask anything about Delivrie</h3>
      <p class="dim">Answers come from the docs, API reference and skills, with links to where it says so.</p>
      <div class="dai-sugg">${suggestions().map((q) => `<button data-dai-ask="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`;
  list.scrollTop = list.scrollHeight;
  const send = panel.querySelector<HTMLButtonElement>("[data-dai-send]");
  send.innerHTML = busy ? icon("x", 14) : icon("send", 14); send.title = busy ? "Stop" : "Ask";
  panel.querySelector<HTMLElement>("[data-dai-clear]").hidden = !msgs.length;
}
// While streaming, only the last answer changes: update it in place so scrolling and selection don't jump.
function renderLast() {
  const list = host?.querySelector<HTMLElement>(".dai-list"); if (!list) return;
  const i = msgs.length - 1, el = list.querySelector(`.dai-a[data-i="${i}"]`);
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  if (el) el.outerHTML = msgHtml(msgs[i], i); else return render();
  if (nearBottom) list.scrollTop = list.scrollHeight;
}

export async function askDocsAI(question: string) {
  question = question.trim();
  if (!question) return;
  if (busy) ctrl?.abort();
  open = true; busy = true;
  const history = msgs.filter((m) => m.done !== false && !m.error).slice(-6).map((m) => ({ role: m.role, content: m.content }));
  msgs.push({ role: "user", content: question, done: true });
  const a: Msg = { role: "assistant", content: "", done: false };
  msgs.push(a);
  render(); save();
  ctrl = new AbortController();
  // Text arrives in uneven bursts; show it at a steady pace, a few words at a time, so it reads like typing.
  let target = "", streaming = true, ticking = false;
  const tick = () => {
    const left = target.length - a.content.length;
    if (left <= 0) { ticking = false; return; }
    let n = Math.max(4, Math.ceil(left / 5));
    const sp = target.slice(a.content.length + n).search(/\s/);
    if (sp >= 0 && sp < 12) n += sp;
    a.content = target.slice(0, a.content.length + n);
    renderLast();
    requestAnimationFrame(tick);
  };
  const paint = () => { if (!ticking && streaming) { ticking = true; requestAnimationFrame(tick); } };
  try {
    const res = await fetch("/api/public/docs/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, history, page: location.pathname }), signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error(`The docs AI didn't answer (${res.status}). Try again.`);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf("\n\n")) !== -1) {
        const block = buf.slice(0, k); buf = buf.slice(k + 2);
        const ev = /^event: (.+)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1];
        if (!ev || data == null) continue;
        const d = JSON.parse(data);
        if (ev === "sources") a.sources = d;
        else if (ev === "delta") { target += d.t; paint(); }
        else if (ev === "error") a.error = d.message;
      }
    }
  } catch (e) {
    if ((e as Error).name !== "AbortError") a.error = (e as Error).message || "Something went wrong. Try again.";
    else if (!a.content) a.error = "Stopped.";
  }
  streaming = false; if (target.length > a.content.length) a.content = target;
  a.done = true; busy = false; ctrl = null;
  render(); save();
  host?.querySelector<HTMLTextAreaElement>(".dai-input textarea")?.focus();
}
export function openDocsAI(prefill = "") {
  open = true; render(); save();
  const t = host?.querySelector<HTMLTextAreaElement>(".dai-input textarea");
  if (t) { if (prefill) t.value = prefill; setTimeout(() => t.focus(), 60); }
}

/** Adds the button and panel to a docs page (call after each docs render; the conversation carries over). */
export function mountDocsAI(_root?: HTMLElement) {
  // One panel per page, straight under <body>: inside the page's layout a closed (off-screen) panel made the page
  // scroll sideways, and each docs page change would add another.
  host?.remove(); document.querySelectorAll("body > .dai").forEach((x) => x.remove());
  host = document.createElement("div");
  host.className = "dai";
  host.innerHTML = `
    <button class="dai-fab" type="button" aria-label="Ask AI about the docs">${icon("sparkle", 15)}<span>Ask AI</span></button>
    <section class="dai-panel" aria-label="Ask AI" role="dialog">
      <header><div class="dai-title">${icon("sparkle", 15)}<div><b>Ask AI</b><span class="dim">Answers from the Delivrie docs</span></div></div>
        <button class="dai-ib" data-dai-clear title="New conversation">${icon("edit", 14)}</button><button class="dai-ib" data-dai-close title="Close (Esc)">${icon("x", 15)}</button></header>
      <div class="dai-list" aria-live="polite"></div>
      <form class="dai-input"><textarea rows="1" maxlength="2000" placeholder="Ask about sending, inboxes, pricing, the API…" aria-label="Your question"></textarea><button type="submit" data-dai-send title="Ask">${icon("send", 14)}</button></form>
      <p class="dai-note dim">AI can make mistakes. Check the linked docs before you rely on it.</p>
    </section>`;
  document.body.appendChild(host);
  const ta = host.querySelector<HTMLTextAreaElement>("textarea"), form = host.querySelector<HTMLFormElement>(".dai-input");
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener("submit", (e) => { e.preventDefault(); if (busy && !ta.value.trim()) { ctrl?.abort(); return; } const q = ta.value; ta.value = ""; grow(); askDocsAI(q); });
  host.querySelector(".dai-fab").addEventListener("click", () => openDocsAI());
  host.addEventListener("click", (e) => {
    const t = e.target as Element;
    if (t.closest("[data-dai-close]")) { open = false; render(); save(); return; }
    if (t.closest("[data-dai-clear]")) { ctrl?.abort(); msgs = []; busy = false; render(); save(); ta.focus(); return; }
    const ask = t.closest<HTMLElement>("[data-dai-ask]"); if (ask) { askDocsAI(ask.dataset.daiAsk); return; }
    const cp = t.closest<HTMLElement>("[data-dai-copy]"); if (cp) { copyText(msgs[+cp.dataset.daiCopy].content); toast("Answer copied"); return; }
    const rt = t.closest<HTMLElement>("[data-dai-retry]"); if (rt) { const q = msgs[+rt.dataset.daiRetry - 1]?.content; if (q) { msgs.splice(+rt.dataset.daiRetry - 1, 2); askDocsAI(q); } return; }
    // A docs link inside the panel: on a phone, close the panel so the page shows.
    if (t.closest(".dai-list a[href^='/docs']") && window.innerWidth < 760) { open = false; save(); render(); }
  });
  render();
}

// ⌘I / Ctrl+I opens it anywhere in the docs; Esc closes it.
if (typeof document !== "undefined" && !(window as any).__dlvDocsAI) {
  (window as any).__dlvDocsAI = true;
  document.addEventListener("keydown", (e) => {
    if (!host || !document.body.contains(host)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") { e.preventDefault(); open ? host.querySelector<HTMLTextAreaElement>("textarea")?.focus() : openDocsAI(); }
    else if (e.key === "Escape" && open) { open = false; render(); save(); }
  });
}
