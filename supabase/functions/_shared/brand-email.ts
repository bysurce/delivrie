// Delivrie's own emails (Figma: "System emails"). Plain, left-aligned emails on black: the app icon, a headline
// with the brand cursor, a few lines, one button, then the address and preference links.
// Table-based with inline styles so it holds up in Gmail, Outlook and Apple Mail. Images are PNGs on delivrie.io
// (assets/email/, rendered by tools/email-illustrations/render.js) because Gmail and Outlook don't show SVG.

export const SENDER_NAME = "Matthew from Delivrie";
export const SUPPORT_ADDRESS = "support@delivrie.io";
const SITE = "https://delivrie.io";
const IMG = `${SITE}/assets/email`;

/**
 * Each kind of email has its own sender on the system domain (the domain of SYSTEM_FROM), so people can tell at a
 * glance what an email is about and filter it: sign-up and invites from onboarding@, account security from
 * security@, sending health from status@, domains and webhooks from notifications@, money from billing@, support
 * from support@, and product news from updates@. Replies always go to the support inbox.
 */
const TEAM = "Delivrie Team";
const SENDERS: Record<string, [string, string]> = {
  onboarding: [SENDER_NAME, "onboarding"], welcome: [SENDER_NAME, "onboarding"], invite: [SENDER_NAME, "onboarding"],
  security: [TEAM, "security"], account: [TEAM, "security"],
  deliverability: [TEAM, "status"], status: [TEAM, "status"],
  domains: [TEAM, "notifications"], developers: [TEAM, "notifications"], dedicated_ips: [TEAM, "notifications"], preview: [TEAM, "notifications"],
  billing: [TEAM, "billing"],
  support: [TEAM, "support"],
  changelog: [SENDER_NAME, "updates"], updates: [SENDER_NAME, "updates"],
};
/** The sender for one kind of email, e.g. senderFor("welcome", SYSTEM_FROM) → "Delivrie Onboarding <onboarding@delivrie.io>". */
export function senderFor(category: string, systemFrom: string) {
  const m = String(systemFrom || "").match(/@([^>\s]+)>?\s*$/);
  if (!m) return senderFrom(systemFrom);
  const [name, local] = SENDERS[category] || [TEAM, "notifications"];
  return `${name} <${local}@${m[1].toLowerCase()}>`;
}

/** "Matthew from Delivrie <address>" from SYSTEM_FROM, whatever display name it has. */
export function senderFrom(systemFrom: string) {
  const m = String(systemFrom || "").match(/<([^>]+)>/);
  const addr = (m ? m[1] : systemFrom).trim();
  return addr ? `${SENDER_NAME} <${addr}>` : "";
}

export type Illustration = "envelope" | "launch" | "survey" | "receipt" | "shield" | "support" | "webhook" | "globe" | "key" | "team" | "card" | "gauge" | "dns";
type Block = { h: string; t: string; m?: number; after?: number };
const C = { ink: "#ffffff", body: "#a3a3a8", sub: "#8b8e99", mute: "#6e6f78", line: "#23242b", paper: "#111216", yellow: "#fde050", btnInk: "#141414", soft: "#17171b", red: "#f2777b", green: "#5ed08f", code: "#0b0c0f" };
const FONT = "'Calamantus', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
// Text that may contain {{ Go template }} placeholders (Supabase Auth templates) or our own trusted markup.
const raw = (s: string): Block => ({ h: s, t: "" });

// ------------------------------------------------------------ blocks
/** Keeps light text light when Gmail's apps force-invert colours: screen then difference over black cancels the inversion. */
// Blocks used to be wrapped one by one; now the whole email body is wrapped once in renderEmail (gmailKeep), so
// every block type is covered. keep() stays a plain pass-through for the blocks that still call it.
export const keep = (html: string) => html;
/** Gmail's Android app in dark mode turns light text dark (invisible on our black). Wrapping the content in two black
 * layers, blended with screen then difference (CSS only Gmail sees: u + .body …), cancels that inversion so the black
 * design shows as designed. Known trade-off: Gmail on iPhone in dark mode can show these emails with faint text. */
const gmailKeep = (html: string) => `<div class="gm-s"><div class="gm-d">${html}</div></div>`;
export const p = (text: string, o: { html?: boolean } = {}): Block => ({ h: keep(`<p class="dlv-tx" style="margin:0;font:400 16px/25px ${FONT};color:${C.body}">${o.html ? text : esc(text)}</p>`), t: o.html ? text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "") : text });
export const small = (text: string, o: { html?: boolean } = {}): Block => ({ h: keep(`<p class="dlv-mu" style="margin:0;font:400 13px/1.55 ${FONT};color:${C.mute}">${o.html ? text : esc(text)}</p>`), t: o.html ? text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "") : text });
// The Figma system emails open straight with the message, so greetings render nothing.
export const greet = (_name?: string | null): Block => ({ h: "", t: "" });
export const button = (text: string, href: string, o: { dark?: boolean } = {}): Block => ({
  h: `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:12px;background:${o.dark ? "#1c1d23" : C.yellow};${o.dark ? `border:1px solid ${C.line};` : ""}"><a href="${esc(href)}" style="display:inline-block;padding:16px 32px;border-radius:12px;font:500 16px/19px ${FONT};color:${o.dark ? "#ffffff" : C.btnInk};text-decoration:none">${esc(text)}</a></td></tr></table>`,
  t: `${text}: ${href}`, m: 32,
});
type Row = [string, string, { mono?: boolean; red?: boolean; strong?: boolean }?];
export const rows = (list: Row[], o: { total?: Row } = {}): Block => {
  const tr = ([k, v, f = {}]: Row, i: number, last: boolean) => `<tr><td style="padding:12px 0;${last ? "" : `border-bottom:1px solid ${C.line};`}font:400 14px/1.4 ${FONT};color:${C.sub}">${esc(k)}</td><td align="right" style="padding:12px 0;${last ? "" : `border-bottom:1px solid ${C.line};`}font:${f.strong ? 600 : 500} ${f.strong ? 16 : 14}px/1.4 ${f.mono ? MONO : FONT};color:${f.red ? C.red : C.ink};word-break:break-word">${esc(v)}</td></tr>`;
  const all = o.total ? [...list, [o.total[0], o.total[1], { strong: true, ...(o.total[2] || {}) }] as Row] : list;
  return {
    h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border-radius:12px"><tr><td style="padding:4px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${all.map((r, i) => tr(r, i, i === all.length - 1)).join("")}</table></td></tr></table>`,
    t: all.map(([k, v]) => `${k}: ${v}`).join("\n"),
  };
};
export const records = (list: { name: string; host: string; ok: boolean; status?: string }[]): Block => ({
  h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border-radius:12px"><tr><td style="padding:4px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list.map((r, i) => `<tr><td style="padding:12px 0;${i < list.length - 1 ? `border-bottom:1px solid ${C.line};` : ""}"><div style="font:600 13px/1.3 ${FONT};color:${C.ink}">${esc(r.name)}</div><div style="font:400 11px/1.5 ${MONO};color:${C.sub}">${esc(r.host)}</div></td><td align="right" style="padding:12px 0;${i < list.length - 1 ? `border-bottom:1px solid ${C.line};` : ""}"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${r.ok ? "rgba(94,208,143,.12)" : "rgba(242,119,123,.12)"};font:500 11px/1 ${FONT};color:${r.ok ? C.green : C.red}">&#9679;&nbsp;${esc(r.status || (r.ok ? "Verified" : "Not found"))}</span></td></tr>`).join("")}</table></td></tr></table>`,
  t: list.map((r) => `${r.name} (${r.host}): ${r.status || (r.ok ? "Verified" : "Not found")}`).join("\n"),
});
export const code = (text: string): Block => ({ h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${C.code};border:1px solid ${C.line};border-radius:10px;padding:16px 18px;font:400 13px/1.6 ${MONO};color:#c4c6ce;white-space:pre-wrap;word-break:break-all">${esc(text)}</td></tr></table>`, t: text });
export const callout = (title: string, text: string): Block => ({ h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${C.soft};border-radius:14px;padding:20px 22px"><div style="font:500 16px/1.4 ${FONT};color:${C.ink};margin-bottom:6px">${esc(title)}</div><div style="font:400 14px/1.6 ${FONT};color:${C.body}">${esc(text)}</div></td></tr></table>`, t: `${title}\n${text}` });
export const steps = (list: [string, string][]): Block => ({
  h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list.map(([title, sub], i) => `<tr><td width="40" valign="top" style="padding:0 0 18px"><div style="width:28px;height:28px;border-radius:14px;background:${C.yellow};text-align:center;font:600 13px/28px ${FONT};color:${C.btnInk}">${i + 1}</div></td><td valign="top" style="padding:3px 0 18px"><div style="font:500 15px/1.4 ${FONT};color:${C.ink}">${esc(title)}</div><div style="font:400 13px/1.55 ${FONT};color:${C.sub};margin-top:3px">${esc(sub)}</div></td></tr>`).join("")}</table>`,
  t: list.map(([a, b], i) => `${i + 1}. ${a}: ${b}`).join("\n"),
});
/** A one-time code. `value` may be a Go template placeholder like {{ .Token }}. */
export const digits = (value: string): Block => ({ h: keep(`<div class="dlv-ink" style="font:400 40px/47px ${MONO};letter-spacing:8px;color:${C.ink}">${value}</div>`), t: value, after: 14 });
export const checks = (list: string[]): Block => ({
  h: `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${list.map((x) => `<tr><td width="30" valign="top" style="padding:0 0 12px"><div style="width:20px;height:20px;border-radius:10px;background:${C.yellow};text-align:center;font:700 11px/20px ${FONT};color:${C.btnInk}">&#10003;</div></td><td style="padding:1px 0 12px;font:400 14px/1.5 ${FONT};color:${C.ink}">${esc(x)}</td></tr>`).join("")}</table>`,
  t: list.map((x) => `- ${x}`).join("\n"),
});
export const bar = (left: string, right: string, ratio: number): Block => {
  const pct = Math.max(2, Math.min(100, Math.round(ratio * 100)));
  return { h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border-radius:12px"><tr><td style="padding:16px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="font:500 13px/1 ${FONT};color:${C.ink}">${esc(left)}</td><td align="right" style="font:400 12px/1 ${FONT};color:${C.sub}">${esc(right)}</td></tr></table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;background:${C.code};border:1px solid ${C.line};border-radius:999px"><tr><td width="${pct}%" style="height:8px;background:${C.yellow};border-radius:999px;font-size:0;line-height:0">&nbsp;</td>${pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : ""}</tr></table></td></tr></table>`, t: `${left} of ${right}` };
};
/** A support reply, as a chat bubble. `body` is plain text; ``` fences become code. */
export const quote = (o: { initials: string; who: string; body: string }): Block => {
  const parts = o.body.split(/```[a-z]*\n?([\s\S]*?)```/g).map((s, i) => i % 2
    ? `<div style="background:${C.code};border:1px solid ${C.line};border-radius:8px;padding:12px 14px;margin:0 0 12px;font:400 12px/1.6 ${MONO};color:#c4c6ce;white-space:pre-wrap;word-break:break-all">${esc(s.trim())}</div>`
    : s.split(/\n{2,}/).filter((x) => x.trim()).map((x) => `<p style="margin:0 0 12px;font:400 15px/1.6 ${FONT};color:${C.body};white-space:pre-wrap">${esc(x.trim())}</p>`).join("")).join("");
  return {
    h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="52" valign="top"><div style="width:38px;height:38px;border-radius:19px;background:${C.soft};border:1px solid ${C.line};text-align:center;font:500 13px/38px ${FONT};color:${C.ink}">${esc(o.initials)}</div></td><td valign="top"><div style="font:500 12px/1.4 ${FONT};color:${C.sub};margin:0 0 6px">${esc(o.who)}</div><div style="background:${C.paper};border-radius:4px 16px 16px 16px;padding:18px 18px 6px">${parts}</div></td></tr></table>`,
    t: `${o.who}:\n${o.body}`,
  };
};
/** One-click rating: three links, no form. */
export const rating = (links: { bad: string; okay: string; great: string }): Block => {
  const pill = (href: string, label: string, sym: string, on = false) => `<td style="padding:0 4px"><a href="${esc(href)}" style="display:inline-block;padding:11px 18px;border-radius:999px;background:${on ? C.yellow : C.paper};border:1px solid ${on ? C.yellow : C.line};font:500 14px/1 ${FONT};color:${on ? C.btnInk : C.ink};text-decoration:none">${sym}&nbsp; ${label}</a></td>`;
  return {
    h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};border-radius:16px"><tr><td align="center" style="padding:24px 16px"><div style="font:500 17px/1.3 ${FONT};color:${C.ink};margin-bottom:16px">How did we do?</div><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${pill(links.bad, "Bad", "&#10005;")}${pill(links.okay, "Okay", "&#8505;")}${pill(links.great, "Great", "&#10003;", true)}</tr></table><div style="font:400 13px/1.5 ${FONT};color:${C.mute};margin-top:14px">One click. No form.</div></td></tr></table>`,
    t: `How did we do? Bad: ${links.bad}  Okay: ${links.okay}  Great: ${links.great}`,
  };
};
/** A small heading with an optional yellow tag, for a section such as one changelog entry. */
export const heading = (title: string, tag?: string): Block => ({
  h: `<div style="font:600 17px/1.4 ${FONT};color:${C.ink}">${tag ? `<span style="display:inline-block;padding:3px 8px;margin-right:8px;border-radius:999px;background:${C.yellow};font:600 10px/1.2 ${FONT};letter-spacing:1px;color:${C.btnInk};vertical-align:2px">${esc(tag)}</span>` : ""}${esc(title)}</div>`,
  t: title.toUpperCase(),
});
export const items = (list: { title: string; text: string; tag?: string }[]): Block => ({
  h: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list.map((x, i) => `<tr><td style="padding:16px 0;${i < list.length - 1 ? `border-bottom:1px solid ${C.line};` : ""}"><div style="font:500 17px/1.4 ${FONT};color:${C.ink}">${x.tag !== "" ? `<span style="display:inline-block;padding:3px 8px;margin-right:8px;border-radius:999px;background:${C.yellow};font:600 10px/1.2 ${FONT};letter-spacing:1px;color:${C.btnInk};vertical-align:2px">${esc(x.tag || "NEW")}</span>` : ""}${esc(x.title)}</div><div style="font:400 14px/1.6 ${FONT};color:${C.sub};margin-top:6px">${esc(x.text)}</div></td></tr>`).join("")}</table>`,
  t: list.map((x) => `- ${x.title}: ${x.text}`).join("\n"),
});

// ------------------------------------------------------------ the email
export type EmailParts = {
  subject: string;
  preheader?: string;
  /** Small caps context label on the right of the top bar ("SUPPORT · #DLV-2041"), or an action link. */
  label?: string;
  link?: { text: string; href: string };
  illustration: Illustration;
  headline: string;
  blocks: Block[];
  /** "account" (default) or "product" (carries an unsubscribe link). */
  footer?: "account" | "product";
  unsubscribe?: string;
};
export type Rendered = { subject: string; html: string; text: string };

/**
 * Makes every inline colour survive the Gmail apps' dark mode, which recolours plain colours but not background
 * images (tested on Gmail iOS, Dec 2026):
 *  - a box with a background colour also gets that colour as a one-colour gradient;
 *  - text is painted by a one-colour gradient clipped to the letters, with color:transparent. (Gmail drops
 *    -webkit-text-fill-color, so the colour itself has to be transparent.)
 * Outlook on Windows can't clip backgrounds to text, so each recoloured element gets a class (dp-RRGGBB) and an
 * Outlook-only style block puts its real colour back.
 */
function darkProof(html: string) {
  const used = new Set<string>();
  const solid = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i;
  const clip = (c: string) => `color:transparent;background-image:linear-gradient(${c},${c});-webkit-background-clip:text;background-clip:text`;
  // Boxes with their own background and text colour (code snippets, quotes, step numbers, badges): the box keeps a
  // gradient background, and its contents go in a span whose gradient is clipped to the text.
  const open = /<([a-z][a-z0-9]*)\b[^>]*?\sstyle="([^"]*)"[^>]*>/gi;
  const boxes: { start: number; end: number; tag: string; c: string }[] = [];
  for (let m; (m = open.exec(html));) {
    const css = m[2];
    if (/background-image|background-clip|transparent|display:none/i.test(css)) continue;
    const bg = css.match(/background(?:-color)?:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
    const col = css.match(/(?:^|;)\s*color:\s*(#[0-9a-f]{6})/i);
    if (!bg || !col) continue;
    const tag = m[1].toLowerCase(), start = m.index + m[0].length;
    // find the matching close tag
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    re.lastIndex = start;
    let depth = 1, end = -1;
    for (let t; (t = re.exec(html));) { depth += t[1] ? -1 : 1; if (!depth) { end = t.index; break; } }
    if (end > start) boxes.push({ start, end, tag, c: col[1].toLowerCase() });
  }
  // innermost first, from the end, so earlier indexes stay valid
  for (const b of boxes.sort((x, y) => y.start - x.start)) {
    used.add(b.c);
    html = html.slice(0, b.start) + `<span class="dp-${b.c.slice(1)}" style="${clip(b.c)}">` + html.slice(b.start, b.end) + "</span>" + html.slice(b.end);
  }
  const out = html.replace(/<([a-z][a-z0-9]*)\b([^>]*?)\sstyle="([^"]*)"([^>]*)>/gi, (m, tag: string, pre: string, css: string, post: string) => {
    if (/background-image|background-clip|transparent|display:none/i.test(css)) return m;
    const bg = css.match(/background(?:-color)?:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
    const col = css.match(/(?:^|;)\s*color:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
    let style = css.replace(/;\s*$/, ""), cls = "";
    if (bg && solid.test(bg[1])) style += `;background-image:linear-gradient(${bg[1]},${bg[1]})`;
    else if (col && /^#[0-9a-f]{6}$/i.test(col[1])) {
      const c = col[1].toLowerCase();
      used.add(c);
      cls = `dp-${c.slice(1)}`;
      style = style.replace(/(^|;)\s*color:\s*#[0-9a-f]{6}/i, "$1color:transparent") + `;background-image:linear-gradient(${c},${c});-webkit-background-clip:text;background-clip:text`;
    } else return m;
    let attrs = `${pre} style="${style}"${post}`;
    if (cls) attrs = /\sclass="/.test(attrs) ? attrs.replace(/\sclass="/, ` class="${cls} `) : ` class="${cls}"${attrs}`;
    return `<${tag}${attrs}>`;
  });
  const mso = [...used].map((c) => `.dp-${c.slice(1)}{color:${c}!important;background-image:none!important}`).join("");
  return mso ? out.replace("</head>", `<!--[if mso]><style>${mso}</style><![endif]--></head>`) : out;
}

export function renderEmail(o: EmailParts): Rendered {
  // The headline is plain text: the brand cursor (an underscore) is only used in the website's hero.
  const head = o.headline.replace(/\s*\n\s*/g, " ").trim();
  const headline = esc(head).replace(/_$/, "");
  const prefs = `${SITE}/profile#notifications`;
  const blocks = o.blocks.filter((b) => b.h);
  const unsub = o.unsubscribe || prefs;
  const foot = (href: string, label: string) => `<a href="${esc(href)}" style="font:400 13px/16px ${FONT};color:${C.body};text-decoration:underline">${label}</a>`;
  // Black as a one-colour gradient: the Gmail apps in dark mode recolour background colours but not background
  // images (tested on Gmail iOS), and a gradient is an image. The plain colour covers clients without gradients.
  const BLACK = "background-color:#000000;background-image:linear-gradient(#000000,#000000)";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no"><meta name="color-scheme" content="dark only"><meta name="supported-color-schemes" content="dark"><title>${esc(o.subject)}</title>
<style>@font-face{font-family:'Calamantus';font-weight:400;src:url(${SITE}/assets/fonts/Calamantus-Regular.woff) format('woff')}@font-face{font-family:'Calamantus';font-weight:500;src:url(${SITE}/assets/fonts/Calamantus-Medium.woff) format('woff')}@font-face{font-family:'Calamantus';font-weight:600;src:url(${SITE}/assets/fonts/Calamantus-SemiBold.woff) format('woff')}
:root{color-scheme:dark only;supported-color-schemes:dark only}
u + .body .gm-s{background:#000000;mix-blend-mode:screen}u + .body .gm-d{background:#000000;mix-blend-mode:difference}
@media (max-width:620px){.dlv-pad{padding-left:24px!important;padding-right:24px!important}.dlv-top{padding-top:48px!important}.dlv-h{font-size:32px!important;line-height:38px!important}}</style></head>
<body class="dlv-bg body" bgcolor="#000000" style="margin:0;padding:0;${BLACK};-webkit-font-smoothing:antialiased">
${o.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(o.preheader)}</div>` : ""}
<table role="presentation" class="dlv-bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="${BLACK}"><tr><td class="dlv-bg" align="center" bgcolor="#000000" style="${BLACK}">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" class="dlv-bg" style="width:100%;max-width:640px;${BLACK}">
<tr><td style="padding:0">${gmailKeep(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td class="dlv-pad dlv-top" align="left" style="padding:80px 64px 0">
<a href="${SITE}" style="text-decoration:none"><img src="${SITE}/assets/delivrie-icon.png" width="64" height="64" alt="Delivrie" style="display:block;border:0;width:64px;height:64px;border-radius:16px"></a>
<div style="margin:48px 0 0">${keep(`<h1 class="dlv-h dlv-ink" style="margin:0;font:400 40px/46px ${FONT};letter-spacing:-0.8px;color:${C.ink}">${headline}</h1>`)}</div></td></tr>
<tr><td class="dlv-pad" align="left" style="padding:20px 64px 0">${blocks.map((b, i) => `<div style="${i ? `margin-top:${b.m ?? blocks[i - 1].after ?? 24}px` : ""}">${b.h}</div>`).join("")}</td></tr>
<tr><td class="dlv-pad" align="left" style="padding:72px 64px 72px">
${keep(`<p class="dlv-mu" style="margin:0;font:400 13px/22px ${FONT};color:${C.mute}">8 The&#8203; Green, Suite&#8203; R<br>Dover,&#8203; DE&#8203; 19901, United&#8203; States</p>
<p class="dlv-mu" style="margin:14px 0 0;font:400 13px/16px ${FONT};color:${C.mute}">${foot(unsub, "Unsubscribe")}<span style="padding:0 8px;color:${C.mute}">&middot;</span>${foot(prefs, "Update preferences")}</p>`)}
</td></tr></table>`)}</td></tr></table>
</td></tr></table></body></html>`;
  const text = [head, "", ...blocks.map((b) => b.t).filter(Boolean).flatMap((t) => [t, ""]), "—", "Delivrie · 8 The Green, Suite R, Dover, DE 19901, United States", `Unsubscribe: ${unsub}`, `Update preferences: ${prefs}`].join("\n");
  return { subject: o.subject, html: darkProof(html), text };
}
export { raw };
