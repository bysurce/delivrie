// Settings → Audit log (every plan: the last 30 days; Enterprise: full history and CSV export). Who changed what in the team: members and access, API keys, domains, webhooks,
// single sign-on, connected apps, billing and sign-ins. Entries are written by the API, by database triggers for
// changes the dashboard makes directly, and on every sign-in; nobody can edit or delete them.
import { sb, state, api } from "../lib/sb.js";
import { esc, icon, fmtDateTime, ago, num, emptyState, badge, on, csv, download, toast, errToast, confirmModal } from "../lib/ui.js";

const LABELS = {
  "agent.blocked": "Blocked", "agent.undone": "Undid an AI change",
  "user.signed_in": "Signed in",
  "member.added": "Added a member", "member.removed": "Removed a member", "member.role_changed": "Changed a member's role",
  "invite.sent": "Sent an invite", "invite.revoked": "Revoked an invite", "invite.updated": "Updated an invite", "invite.created": "Sent an invite", "invite.deleted": "Revoked an invite",
  "sending.pause": "Paused all sending", "sending.resume": "Resumed sending",
  "email.approve": "Approved held emails", "email.discard": "Discarded held emails",
  "api_key.created": "Created an API key", "api_key.updated": "Updated an API key", "api_key.deleted": "Deleted an API key",
  "domain.created": "Added a domain", "domain.updated": "Changed domain settings", "domain.deleted": "Removed a domain", "domain.verify": "Checked domain DNS", "domain.cloudflare": "Set up DNS on Cloudflare",
  "webhook.created": "Added a webhook", "webhook.updated": "Changed a webhook", "webhook.deleted": "Deleted a webhook", "webhook.test": "Sent a test webhook",
  "sso.created": "Set up single sign-on", "sso.updated": "Changed single sign-on",
  "connected_app.authorized": "Connected an app", "connected_app.revoked": "Disconnected an app",
  "team.updated": "Changed team settings",
  "template.created": "Created a template", "template.updated": "Edited a template", "template.publish": "Published a template", "template.deleted": "Deleted a template",
  "broadcast.created": "Created a broadcast", "broadcast.send": "Sent a broadcast", "broadcast.schedule": "Scheduled a broadcast", "broadcast.cancel": "Canceled a broadcast", "broadcast.deleted": "Deleted a broadcast",
  "automation.created": "Created an automation", "automation.live": "Published an automation", "automation.publish": "Published an automation", "automation.paused": "Paused an automation", "automation.pause": "Paused an automation", "automation.resume": "Resumed an automation", "automation.deleted": "Deleted an automation",
  "suppression.created": "Suppressed an address", "suppression.removed": "Removed a suppression", "suppression.deleted": "Removed a suppression",
  "contact.deleted": "Deleted a contact", "contact.updated": "Updated a contact",
  "segment.created": "Created a segment", "segment.deleted": "Deleted a segment",
  "billing.plan_changed": "Plan changed", "billing.plan_cancelled": "Cancelled the plan", "billing.settings_updated": "Changed billing settings", "billing.spending_cap_set": "Set the spending cap", "billing.details_updated": "Changed billing details",
};
const label = (a) => LABELS[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const FILTERS = [["", "All activity"], ["user.", "Sign-ins"], ["member.|invite.|sso.|connected_app.", "Members & access"], ["api_key.", "API keys"], ["domain.", "Domains"], ["webhook.", "Webhooks"], ["billing.", "Billing"], ["template.|broadcast.|automation.", "Content"], ["sending.|email.", "Sending & approvals"]];
const ACTOR = { user: ["Person", "gray"], api_key: ["API key", "blue"], app: ["Connected app", "yellow"], system: ["System", "gray"] };
const PAGE = 50;

// Which AI made a change. Connected apps carry the client's name (actor_label); API keys are recognised from the
// request's user agent or the key's name. Logos are the client marks in /assets/clients (see its README).
const AI: [RegExp, string, string][] = [
  [/claude|anthropic/i, "Claude", "claude"],
  [/codex/i, "Codex", "codex"],
  [/chatgpt|openai/i, "ChatGPT", "codex"],
  [/cursor/i, "Cursor", "cursor"],
  [/windsurf|codeium/i, "Windsurf", "windsurf"],
  [/\bv0\b/i, "v0", "v0"],
  [/antigravity|gemini/i, "Gemini", "antigravity"],
  [/copilot|vscode|visual studio code/i, "GitHub Copilot", "vscode"],
];
export function aiOf(r) {
  if (r.actor_type !== "app" && r.actor_type !== "api_key") return null;
  const hay = `${r.actor_label || ""} ${r.user_agent || ""}`;
  for (const [re, name, logo] of AI) if (re.test(hay)) return { name, logo };
  // A connected app is an assistant signed in over MCP, even one we don't have a logo for.
  return r.actor_type === "app" ? { name: r.actor_label || "AI assistant", logo: null } : null;
}
const aiLogo = (ai, n = 16) => ai.logo
  ? `<span class="ab ai-logo" style="width:${n + 6}px;height:${n + 6}px;background:#fff"><img src="/assets/clients/${ai.logo}.svg" width="${n}" height="${n}" alt=""></span>`
  : `<span class="ab ai-logo" style="width:${n + 6}px;height:${n + 6}px">${icon("sparkle", n - 4)}</span>`;
// Spreadsheet apps run a cell starting with = + - @ as a formula; names and labels come from users, so neutralise it.
const safeCell = (v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function details(r) {
  const m = r.metadata || {};
  const bits = [];
  if (m.from || m.to) bits.push(`${esc(m.from ?? "—")} → ${esc(m.to ?? "—")}`);
  if (m.role && !m.from) bits.push(`role ${esc(m.role)}`);
  if (m.permission) bits.push(esc(m.permission === "full" ? "full access" : "sending only"));
  if (Array.isArray(m.changed) && m.changed.length) bits.push(`changed ${m.changed.map(esc).join(", ")}`);
  if (Array.isArray(m.fields) && m.fields.length) bits.push(`fields ${m.fields.map(esc).join(", ")}`);
  if (m.provider && r.action === "user.signed_in") bits.push(`with ${esc(m.provider)}`);
  if (m.amount !== undefined) bits.push(m.amount ? `amount ${num(m.amount / 100)}` : "no cap");
  return bits.join(" · ");
}

export async function auditLog(body, view = "all") {
  if (state.role !== "admin") { body.innerHTML = `<div class="card">${emptyState({ icon: "lock", title: "Admins only", desc: "Ask a team admin to show you the audit log." })}</div>`; return; }
  // Every plan sees the last 30 days (the database enforces it); Enterprise sees the full history and can export it.
  const full = (state.team?.plan_transactional || "free") === "enterprise";
  let filter = "", rows = [], done = false, loading = false, lastId = null, agentF = "";
  // AI changes someone undid (Figma 992:32832 · Undone): the ids of the original entries.
  let undone = new Map<number, any>();
  const loadUndone = async () => {
    const { data } = await sb.from("audit_logs").select("id,created_at,actor_label,metadata").eq("team_id", state.team.id).eq("action", "agent.undone").order("id", { ascending: false }).limit(500);
    undone = new Map((data || []).filter((r) => Number.isFinite(Number(r.metadata?.of))).map((r) => [Number(r.metadata.of), r]));
  };
  const tab = view; // "all" (Settings → Audit log) or "ai" (Settings → AI activity)

  async function load(more) {
    if (loading) return; loading = true;
    if (tab === "ai" && !more) await loadUndone();
    if (tab === "ai" && filter === "undone") {
      const ids = [...undone.keys()].slice(0, 200);
      const { data } = ids.length ? await sb.from("audit_logs").select("id,created_at,actor_type,actor_label,action,target_type,target_label,metadata,ip,user_agent").eq("team_id", state.team.id).in("id", ids).order("id", { ascending: false }) : { data: [] };
      loading = false; rows = data || []; done = true; draw(); return;
    }
    let q = sb.from("audit_logs").select("id,created_at,actor_type,actor_label,action,target_type,target_label,metadata,ip,user_agent").eq("team_id", state.team.id).order("id", { ascending: false }).limit(PAGE);
    if (tab === "ai") q = q.in("actor_type", ["app", "api_key"]);
    if (more && lastId) q = q.lt("id", lastId);
    if (filter) q = q.or(filter.split("|").map((p) => `action.like.${p}*`).join(","));
    const { data, error } = await q;
    loading = false;
    if (error) { toast(error.message, "err"); return; }
    lastId = data.length ? data[data.length - 1].id : lastId;
    // The AI tab keeps API key entries only when an AI is recognised; connected apps always count.
    const got = tab === "ai" ? data.filter((r) => aiOf(r)) : data;
    rows = more ? rows.concat(got) : got;
    done = data.length < PAGE;
    draw();
  }

  // Done, Blocked or Undone; a change an agent made to a template or broadcast can be undone from here.
  const outcome = (r) => {
    if (r.action === "agent.blocked") return `<span class="badge red" title="${esc(r.metadata?.reason || "")}">Blocked</span>`;
    const u = undone.get(Number(r.id));
    if (u) return `<span class="badge outline" title="${esc(`Undone by ${u.actor_label || "someone on your team"} ${ago(u.created_at)}`)}">Undone</span>`;
    return `${r.metadata?.undo ? `<button class="btn btn-ghost btn-sm ai-undo-btn" data-undo-id="${r.id}">${icon("refresh", 12)} Undo</button>` : ""}<span class="badge green">Done</span>`;
  };
  function drawAi() {
    // Figma 992:32832 · AI activity: tabs, then one row per action (agent, what it did, kind, when, outcome).
    const agents = [...new Set(rows.map((r) => aiOf(r)?.name).filter(Boolean))].slice(0, 4);
    const tabsHtml = [["", "All activity"], ["email.|sending.", "Sent emails"], ["template.|broadcast.|automation.|domain.|contact.|segment.|webhook.|api_key.", "Changes"]]
      .map(([v, l]) => `<button type="button" data-ai-tab="${esc(v)}"${v === filter && !agentF ? ' class="on"' : ""}>${l}${v === "" && rows.length ? `<i>${rows.length}${done ? "" : "+"}</i>` : ""}</button>`).join("")
      + `<a href="/emails?tab=held">Needs approval</a><button type="button" data-ai-tab="agent.blocked"${filter === "agent.blocked" ? ' class="on"' : ""}>Blocked</button><button type="button" data-ai-tab="undone"${filter === "undone" ? ' class="on"' : ""}>Undone${undone.size ? `<i>${undone.size}</i>` : ""}</button>`
      + agents.map((n) => `<button type="button" data-ai-agent="${esc(n)}"${agentF === n ? ' class="on"' : ""}>${esc(n)}</button>`).join("");
    const shown = agentF ? rows.filter((r) => aiOf(r)?.name === agentF) : rows;
    const kind = (a) => a === "agent.blocked" ? "Guardrail" : /^(email|sending)\./.test(a) ? "Sent email" : "Change";
    const list = shown.length ? `<div class="erows">${shown.map((r) => { const ai = aiOf(r); return `<div class="erow"><span class="to cell">${ai ? aiLogo(ai) : ""}<span class="ellipsis">${esc(ai?.name || r.actor_label || "Agent")}</span></span><span class="subj ellipsis">${esc(label(r.action))}${r.target_label ? ` <span class="dim">${esc(r.target_label)}</span>` : ""}</span><span class="grow"></span><span class="etag"><i></i>${kind(r.action)}</span><span class="when" title="${esc(fmtDateTime(r.created_at))}">${esc(ago(r.created_at))}</span>${outcome(r)}</div>`; }).join("")}</div>${done ? "" : `<div style="text-align:center;margin:14px 0"><button class="btn btn-secondary btn-sm" data-more>Load older</button></div>`}`
      : emptyState({ icon: "sparkle", title: "No AI activity yet", desc: "When Claude, Cursor or another assistant sends or changes something in your team, it shows here with the assistant’s name." });
    body.innerHTML = `<div class="etabs">${tabsHtml}</div>${list}`;
    const c = document.querySelector("[data-ai-count]"); if (c) c.textContent = rows.length ? `(${rows.length}${done ? "" : "+"})` : "";
  }
  function draw() {
    if (tab === "ai") return drawAi();
    body.innerHTML = `${tab === "ai" ? `<p class="dim" style="margin:0 0 14px;font-size:calc(12.5px + var(--fs-up, 0px))">Changes made by AI assistants: apps connected over MCP, and API keys used by an AI client. Emails an agent sent are in <a href="/logs">Logs</a>, filtered by its key. Every change is also in Settings → Audit log.</p>` : ""}
      <div class="row-flex" style="gap:8px;margin-bottom:14px;flex-wrap:wrap">
        <select class="input" data-filter style="width:auto;min-width:180px">${FILTERS.map(([v, l]) => `<option value="${esc(v)}" ${v === filter ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        <span class="grow"></span>${full ? `<button class="btn btn-secondary btn-sm" data-export ${rows.length ? "" : "disabled"}>${icon("download", 12)} Export CSV</button>` : `<span class="dim" style="font-size:calc(12.5px + var(--fs-up, 0px))">Last 30 days. ${badge("Enterprise", "blue")} keeps the full history and CSV export. <a href="/contact-sales" target="_blank" data-native>Talk to sales</a></span>`}</div>
      ${rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>${rows.map((r) => {
        const [aName, aColor] = ACTOR[r.actor_type] || ACTOR.system;
        const ai = aiOf(r);
        const who = ai
          ? `<div class="row-flex" style="gap:8px">${aiLogo(ai)}<div><div style="font-weight:500">${esc(ai.name)}</div><div class="dim" style="font-size:calc(11.5px + var(--fs-up, 0px))">${r.actor_type === "app" ? "Connected app" : `API key ${esc(r.actor_label || "")}`}${r.ip ? ` · <span class="mono">${esc(r.ip)}</span>` : ""}</div></div></div>`
          : `<div>${esc(r.actor_label || aName)}</div><div class="dim" style="font-size:calc(11.5px + var(--fs-up, 0px))">${badge(aName, aColor)}${r.ip ? ` <span class="mono">${esc(r.ip)}</span>` : ""}</div>`;
        return `<tr><td class="muted" title="${esc(fmtDateTime(r.created_at))}" style="white-space:nowrap">${esc(ago(r.created_at))}</td>
          <td>${who}</td>
          <td><div>${esc(label(r.action))}</div>${r.target_label ? `<div class="dim mono" style="font-size:calc(12px + var(--fs-up, 0px));overflow-wrap:anywhere">${esc(r.target_label)}</div>` : ""}</td>
          <td class="dim" style="font-size:calc(12.5px + var(--fs-up, 0px))">${details(r) || "—"}</td></tr>`;
      }).join("")}</tbody></table></div>
      ${done ? "" : `<div style="text-align:center;margin-top:14px"><button class="btn btn-secondary btn-sm" data-more>Load older</button></div>`}`
        : `<div class="card">${emptyState({ icon: tab === "ai" ? "sparkle" : "shield", title: tab === "ai" ? "No AI activity yet" : "Nothing here yet", desc: tab === "ai" ? "When Claude, ChatGPT, Cursor or another assistant changes something in your team, it shows here with the assistant's name." : filter ? "No activity of this kind yet." : "Changes to your team will appear here." })}</div>`}`;
  }

  on(body, "change", "[data-filter]", (_e, s) => { filter = s.value; rows = []; lastId = null; load(false); });
  on(body, "click", "[data-ai-tab]", (_e, b) => { filter = b.dataset.aiTab; agentF = ""; rows = []; lastId = null; load(false); });
  on(body, "click", "[data-ai-agent]", (_e, b) => { agentF = b.dataset.aiAgent; draw(); });
  on(body, "click", "[data-more]", () => load(true));
  on(body, "click", "[data-undo-id]", async (_e, b) => {
    const r = rows.find((x) => String(x.id) === b.dataset.undoId); if (!r) return;
    const what = r.target_label ? `“${esc(r.target_label)}”` : "it";
    if (!(await confirmModal({ title: "Undo this change?", desc: `This puts ${what} back the way it was before ${esc(aiOf(r)?.name || "the agent")} changed it.`, confirm: "Undo change", danger: false }))) return;
    const go = async (force) => api("POST", `/dashboard/ai-activity/${r.id}/undo`, force ? { force: true } : {});
    try { await go(false); }
    catch (e) {
      if (e?.status !== 409 && e?.name !== "changed_since") return errToast(e);
      if (!(await confirmModal({ title: "It changed since", desc: esc(e.message), confirm: "Undo anyway" }))) return;
      try { await go(true); } catch (e2) { return errToast(e2); }
    }
    toast(`Undone. ${r.target_label || "It"} is back to how it was.`, "ok");
    await loadUndone(); draw();
  });
  on(body, "click", "[data-export]", () => {
    const out = [["time", "actor_type", "actor", "action", "description", "target_type", "target", "details", "ip", "user_agent"],
      ...rows.map((r) => [r.created_at, aiOf(r) ? `${r.actor_type} (${aiOf(r).name})` : r.actor_type, r.actor_label || "", r.action, label(r.action), r.target_type || "", r.target_label || "", JSON.stringify(r.metadata || {}), r.ip || "", r.user_agent || ""].map(safeCell))];
    download(`delivrie-audit-log-${new Date().toISOString().slice(0, 10)}.csv`, csv(out), "text/csv");
  });
  await load(false);
}

// Sidebar → Insights → AI activity: the audit log, AI entries only.
export async function aiActivity(ctx) {
  ctx.crumb("sparkle", "AI activity");
  ctx.root.innerHTML = `<div class="page wide"><div class="page-head"><h1>AI activity <span class="cnt" data-ai-count></span></h1><div class="actions"><a class="ibtn boxed" href="/docs/audit-logs#ai-activity" title="Docs">${icon("book", 14)}</a><a class="btn btn-secondary" href="/settings/audit-log">${icon("shield", 13)} Full audit log</a></div></div><div data-body class="flush"></div></div>`;
  await auditLog(ctx.root.querySelector("[data-body]"), "ai");
}
