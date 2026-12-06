// Inbox (Figma 12.3): inboxes for people and agents on top of receiving. Named inboxes with an agent each, threads,
// labels, assignment, internal notes, shared drafts (the agent's included), spam and trash, and Gmail-style search.
import { attAttr } from "../lib/attachments.js";
import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, num, toast, errToast, menu, formModal, modal, confirmModal, emptyState, initials, on, debounce, drawer, EMAIL_RE, type El } from "../lib/ui.js";

const COLORS = ["#4c8df6", "#3fa672", "#e2b400", "#f2994a", "#a774f2", "#e5484d", "#8a8f98"];
const FOLDERS = [["all", "All mail", "inbox"], ["unread", "Unread", "mail"], ["needs", "Needs reply", "reply"], ["mine", "Assigned to me", "users"], ["drafts", "Drafts", "edit"], ["sent", "Sent", "send"], ["archived", "Archived", "archive"], ["spam", "Spam", "alert"], ["trash", "Trash", "trash"]];
const AGENT_ACTIONS: [string, string, string][] = [
  ["draft_reply", "Reply", "Writes replies. Whether they wait for approval or send automatically is set under Replies."],
  ["add_labels", "Add labels", "Sorts conversations with your labels, creating new ones when needed."],
  ["mark_spam", "Mark spam", "Moves scams, phishing and bulk mail to Spam."],
  ["archive", "Archive", "Files mail that needs no reply, like receipts and notifications."],
  ["assign", "Assign", "Hands the conversation to the right person on your team."],
  ["add_note", "Add notes", "Leaves internal notes for the team. Notes are never emailed."],
  ["forward", "Forward", "Forwards mail, but only to the addresses you list below."],
];
const RUN_LABEL = { draft_reply: "Drafted a reply", send_reply: "Sent a reply", add_labels: "Labelled", archive: "Archived", mark_spam: "Marked spam", assign: "Assigned", add_note: "Added a note", forward: "Forwarded" };
const needsReply = (t) => t.status === "open" && t.last_inbound_at && (!t.last_outbound_at || new Date(t.last_inbound_at) > new Date(t.last_outbound_at));
const reSubject = (s) => /^re:/i.test(s) ? s : `Re: ${s}`;

/** Gmail-style search, the same syntax the API takes. */
function parseQuery(q: string) {
  const out = { text: [] as string[], from: [] as string[], to: [] as string[], subject: [] as string[], label: [] as string[], is: new Set<string>(), in: null as string | null, has: new Set<string>(), before: null as number | null, after: null as number | null };
  const re = /(\w+):(?:"([^"]*)"|(\S+))|"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) {
    if (m[1]) {
      const k = m[1].toLowerCase(), v = (m[2] ?? m[3] ?? "").trim().toLowerCase();
      if (!v) continue;
      if (k === "from" || k === "to" || k === "subject" || k === "label") out[k].push(v);
      else if (k === "is") out.is.add(v.replace(/_/g, "-"));
      else if (k === "in") out.in = v;
      else if (k === "has") out.has.add(v.replace(/s$/, ""));
      else if ((k === "before" || k === "after") && !isNaN(Date.parse(v))) out[k] = Date.parse(v);
      else out.text.push(`${k}:${v}`);
    } else out.text.push((m[4] ?? m[5]).toLowerCase());
  }
  return out;
}
const IN_STATUS = { inbox: "open", open: "open", archive: "archived", archived: "archived", spam: "spam", trash: "trash", anywhere: "all", all: "all" };

export default async function inbox(ctx) {
  ctx.crumb("inbox", "Inbox");
  const T = state.team.id, root = ctx.root, me = state.user.id, admin = state.role === "admin";
  let threads = [], labels = [], inboxes = [], drafts = [], members = [], withAttachments: Set<string> | null = null, events = [];
  let sel: string | null = null, folder = ctx.query.folder || "all", labelF = null, q = "", openId = ctx.params.id || null, msgs = [], notes = [], runs = [];
  let pref: { inbox?: string | null; [k: string]: any } = {}; try { pref = JSON.parse(localStorage.getItem("dlv_inbox") || "{}"); } catch {}
  const save = () => { try { localStorage.setItem("dlv_inbox", JSON.stringify(pref)); } catch {} };

  const { data: doms } = await sb.from("domains").select("id,name,status,receiving_enabled,receiving_subdomain,records").eq("team_id", T);
  const receiving = (doms || []).filter((d) => d.receiving_enabled);
  if (!receiving.length) {
    root.innerHTML = `<div class="page"><div class="page-head"><h1>Inbox</h1></div><div class="card inbox-empty">${emptyState({ icon: "inbox", title: "Receive email to use the Inbox", desc: "Turn on receiving for a domain and add one MX record. Every email sent to an inbox address lands here as a thread you and your agent can label, draft replies to and answer, and your app gets an email.received webhook.", action: `<a class="btn btn-primary" href="/emails?tab=receiving&setup=1">${icon("globe", 13)} Set up receiving</a> <a class="btn btn-secondary" href="/docs/inbox">Read the guide</a>` })}
      <div class="inbox-steps">${[["globe", "Add an MX record", "Use a subdomain like in.yourdomain.com so your existing mail keeps working."], ["sparkle", "Give each inbox an agent", "It drafts replies, labels, assigns and filters spam. You review and send."], ["reply", "Reply in threads", "Answer from here with correct Message-ID threading."]].map(([i, t, d]) => `<div>${icon(i, 15)}<b>${t}</b><span class="muted">${d}</span></div>`).join("")}</div></div></div>`;
    return;
  }
  const hostFor = (d) => d.receiving_subdomain ? `${d.receiving_subdomain}.${d.name}` : d.name;

  // Figma 735:573: tabs across the top; the conversation list, the conversation, and a details panel beside it.
  let closedView = false, oldest = false, panel = "details", panelOpen = (() => { try { return localStorage.getItem("dlv_inbox_panel") !== "0"; } catch { return true; } })();
  root.innerHTML = `<div class="inbox ibx${panelOpen ? "" : " nopanel"}">
    <div class="ibx-main"><div class="etabs ibx-tabs" data-tabs></div>
      <div class="ibx-content">
        <section class="ibx-list"><div class="ibx-lh"><b class="ellipsis" data-ltitle>All…</b><span class="grow"></span><button class="pill" data-status>Open</button><button class="pill" data-sort>Recent</button><button class="ibtn" data-search-btn title="Search">${icon("search", 13)}</button></div>
          <div class="ibx-search" data-searchbox hidden><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search · from: label: is:unread has:attachment"><button class="ibtn ibx-meaning" data-meaning title="Search by meaning" aria-pressed="false">${icon("sparkle", 13)}</button><button class="ibtn" data-refresh title="Refresh">${icon("refresh", 13)}</button></div>
          <div data-threads class="ibx-threads"></div></section>
        <section class="ibx-view" data-view></section>
      </div></div>
    <aside class="ibx-details" data-details></aside></div>`;
  const $ = (s): El => root.querySelector(s);
  // Receiving is on but its MX record isn't in DNS yet: say why nothing arrives, and where to fix it.
  const waiting = receiving.filter((d) => (d.records || []).some((r) => r.group === "receiving" && r.type === "MX" && r.status !== "verified"));
  if (waiting.length && waiting.length === receiving.length) {
    const w = waiting[0];
    root.querySelector(".ibx-main").insertAdjacentHTML("afterbegin", `<div class="banner warn ibx-mxwait">${icon("alert", 14)}<span class="grow">Mail to <b>${esc(hostFor(w))}</b> isn’t arriving yet: its MX record isn’t in DNS.${w.receiving_subdomain ? "" : ` If ${esc(w.name)} already gets mail through another provider, like Zoho or Google, receive on a subdomain instead.`}</span><a class="btn btn-secondary btn-sm" href="/domains/${w.id}/receiving">Finish setup</a></div>`);
  }

  const load = async () => {
    const [{ data: th, error }, { data: lb }, { data: ib }, { data: dr }] = await Promise.all([
      sb.from("inbox_threads").select("*").eq("team_id", T).order("last_at", { ascending: false }).limit(500),
      sb.from("inbox_labels").select("*").eq("team_id", T).order("name"),
      sb.from("inboxes").select("*").eq("team_id", T).order("name"),
      sb.from("inbox_drafts").select("id,thread_id,source,updated_at").eq("team_id", T).eq("status", "draft"),
    ]);
    if (error) throw error;
    threads = th || []; labels = lb || []; inboxes = ib || []; drafts = dr || []; withAttachments = null;
    drawSide(); drawList();
  };
  const loadMembers = async () => {
    const { data: mem } = await sb.from("team_members").select("user_id").eq("team_id", T);
    const { data: pr } = await sb.from("profiles").select("id,email,full_name").in("id", (mem || []).map((m) => m.user_id));
    members = (pr || []).map((p) => ({ id: p.id, email: p.email, name: p.full_name || p.email }));
  };
  const memberName = (id) => { const m = members.find((x) => x.id === id); return m ? (m.id === me ? "You" : m.name) : "Someone"; };
  const hasDraft = (t) => drafts.some((d) => d.thread_id === t.id);
  const inSel = () => threads.filter((t) => !sel || (sel === "other" ? !t.inbox_id : t.inbox_id === sel));
  const inFolder = (t, f, status = null) => {
    const st = status || (f === "archived" || f === "spam" || f === "trash" ? f : f === "sent" || f === "drafts" ? null : "open");
    if (status === "all") return true;
    if (st ? t.status !== st : t.status === "spam" || t.status === "trash") return false;
    if (f === "unread" && !t.unread) return false;
    if (f === "needs" && !needsReply(t)) return false;
    if (f === "mine" && t.assignee_id !== me) return false;
    if (f === "unassigned" && t.assignee_id) return false;
    if (f === "sent" && !t.last_outbound_at) return false;
    if (f === "drafts" && !hasDraft(t)) return false;
    return true;
  };
  // Search by meaning: the server finds conversations by what they're about; the list shows them best first.
  let meaning = false, meaningHits: any[] | null = null;
  const visible = () => {
    if (meaning && q.length > 1 && meaningHits) return meaningHits.map((h) => threads.find((t) => t.id === h.id) || { ...h, labels: [], snippet: h.match?.snippet || h.snippet || "" });
    const Q = parseQuery(q);
    const status = Q.in ? IN_STATUS[Q.in] : ["archived", "spam", "trash"].find((s) => Q.is.has(s)) || (closedView && !["spam", "trash", "archived"].includes(folder) ? "archived" : null);
    const out = inSel().filter((t) => {
      if (!inFolder(t, status ? "all" : folder, status)) return false;
      if (labelF && !t.labels.includes(labelF)) return false;
      const hay = `${t.subject} ${t.contact} ${t.contact_name || ""} ${t.snippet}`.toLowerCase();
      if (Q.text.some((w) => !hay.includes(w))) return false;
      if (Q.from.some((w) => !`${t.contact} ${t.contact_name || ""}`.toLowerCase().includes(w))) return false;
      if (Q.to.some((w) => !t.mailbox.includes(w))) return false;
      if (Q.subject.some((w) => !t.subject.toLowerCase().includes(w))) return false;
      if (Q.label.some((w) => !t.labels.some((id) => labels.find((l) => l.id === id)?.name.toLowerCase() === w))) return false;
      if (Q.is.has("unread") && !t.unread) return false;
      if (Q.is.has("read") && t.unread) return false;
      if (Q.is.has("assigned") && !t.assignee_id) return false;
      if (Q.is.has("unassigned") && t.assignee_id) return false;
      if (Q.is.has("needs-reply") && !needsReply(t)) return false;
      if (Q.has.has("draft") && !hasDraft(t)) return false;
      if (Q.has.has("attachment") && withAttachments && !withAttachments.has(t.id)) return false;
      if (Q.before && new Date(t.last_at).getTime() >= Q.before) return false;
      if (Q.after && new Date(t.last_at).getTime() < Q.after) return false;
      return true;
    });
    return oldest ? out.reverse() : out;
  };
  const labelChip = (id) => { const l = labels.find((x) => x.id === id); return l ? `<span class="ib-label" style="--c:${l.color}"><i></i>${esc(l.name)}</span>` : ""; };
  const curInbox = () => inboxes.find((i) => i.id === sel) || null;
  // Two inboxes with the same name are told apart by their address.
  const ibName = (i) => inboxes.filter((x) => x.name === i.name).length > 1 ? `${i.name} · ${i.address}` : i.name;

  function drawSide() {
    const box = inSel();
    const all = threads.filter((t) => t.status === "open");
    const n = (list) => list.length ? `<i>${num(list.length)}</i>` : "";
    const cur = (k) => (k.startsWith("i:") ? sel === k.slice(2) : !sel && folder === k.slice(2)) && !labelF;
    const tab = (k, l, c = "") => `<button type="button" data-tab="${k}"${cur(k) ? ' class="on"' : ""}>${esc(l)}${c}</button>`;
    $("[data-tabs]").innerHTML = tab("f:mine", "Assigned to me") + tab("f:all", "All messages", n(all)) + tab("f:needs", "Needs reply", n(all.filter(needsReply)))
      + tab("f:unassigned", "Unassigned", n(all.filter((t) => !t.assignee_id)))
      + inboxes.map((i) => tab(`i:${i.id}`, ibName(i), n(all.filter((t) => t.inbox_id === i.id)))).join("")
      + (threads.some((t) => !t.inbox_id) ? tab("i:other", "Other mail") : "")
      + tab("f:drafts", "Agent drafts", n(threads.filter(hasDraft)))
      + `<button type="button" data-more-tabs>More ${icon("chevron-down", 11)}</button>`;
    const titles = { mine: "Assigned to me", all: "All messages", needs: "Needs reply", unassigned: "Unassigned", drafts: "Agent drafts", unread: "Unread", sent: "Sent", archived: "Closed", spam: "Spam", trash: "Trash" };
    $("[data-ltitle]").textContent = labelF ? (labels.find((l) => l.id === labelF)?.name || "Label") : curInbox() ? curInbox().name : sel === "other" ? "Other mail" : titles[folder] || "All";
    $("[data-status]").textContent = closedView ? "Closed" : "Open";
    $("[data-sort]").textContent = oldest ? "Oldest" : "Recent";
    void box;
  }
  const AV = ["#e5484d", "#3b6fd6", "#1f9254", "#b044d4", "#d9822b", "#24252c", "#0f8a8a"];
  const avColor = (x) => { let h = 0; for (const c of String(x || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return AV[h % AV.length]; };
  const short = (d) => { const s2 = (Date.now() - new Date(d).getTime()) / 1000; return s2 < 3600 ? `${Math.max(1, Math.round(s2 / 60))}m` : s2 < 86400 ? `${Math.round(s2 / 3600)}h` : s2 < 604800 ? `${Math.round(s2 / 86400)}d` : new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
  const avatar = (name, size = 30) => `<span class="ibx-av" style="--s:${size}px;background:${avColor(name)}">${esc(initials(name))}</span>`;
  function drawList() {
    const list = visible();
    $("[data-threads]").innerHTML = list.length ? list.map((t) => `<button class="ibx-conv${t.id === openId ? " on" : ""}${t.unread ? " unread" : ""}" data-thread="${t.id}">${avatar(t.contact_name || t.contact)}
        <span class="tx"><span class="nm ellipsis">${esc(t.contact_name || t.contact)}</span><span class="sj ellipsis">${hasDraft(t) ? `<b class="dr">Draft</b> ` : ""}${esc(t.subject)}</span></span><span class="tm">${short(t.last_at)}</span></button>`).join("")
      : `<div class="ib-none">${emptyState({ icon: folder === "spam" ? "alert" : folder === "trash" ? "trash" : "inbox", title: q ? "No matching mail" : folder === "mine" ? "Nothing assigned to you" : folder === "needs" ? "All caught up" : folder === "drafts" ? "No drafts" : "Nothing here", desc: q ? "Try another search." : folder === "mine" ? "Conversations someone assigns to you show up here. Assign one from the panel beside it." : folder === "needs" ? "Every thread has a reply." : folder === "drafts" ? "Replies the agent writes wait here until someone sends them." : "New mail shows up here as it arrives." })}</div>`;
  }

  // Details panel (Figma 735:872): Details or Copilot, the thread's facts, then sections that open on click.
  const openSecs = new Set<string>(["labels"]);
  async function drawDetails(t) {
    const box = $("[data-details]"); if (!box) return;
    if (!t) { box.innerHTML = ""; return; }
    const ci = inboxes.find((i) => i.id === t.inbox_id);
    const head = `<div class="ibx-dt"><button class="${panel === "details" ? "on" : ""}" data-panel="details">Details</button><button class="${panel === "copilot" ? "on" : ""}" data-panel="copilot">Copilot</button><span class="grow"></span><button class="ibtn" data-panel-toggle title="Hide panel">${icon("sidebar", 15)}</button></div>`;
    if (panel === "copilot") {
      box.innerHTML = head + `<div class="ibx-copilot"><p class="dim">Ask about this conversation, or ask for a reply. Copilot reads the thread and your team’s notes; it doesn’t send anything.</p>
        <div class="chips"><button class="pill" data-cp="Summarise this conversation in two lines.">Summarise</button><button class="pill" data-cp="Write a reply to the customer's latest email.">Draft a reply</button><button class="pill" data-cp="What does the customer want, and what should we do next?">Next step</button></div>
        <div data-cp-out></div><div class="ask"><textarea data-cp-q rows="2" placeholder="Ask Copilot…"></textarea><button class="btn btn-primary btn-sm" data-cp-go>${icon("send", 12)}</button></div></div>`;
      return;
    }
    const sec = (k, ic, title, inner) => `<div class="ibx-sec${openSecs.has(k) ? " open" : ""}"><button class="ibx-col" data-sec="${k}">${icon(ic, 15)}<span class="grow">${title}</span>${icon("chevron-down", 14)}</button>${openSecs.has(k) ? `<div class="ibx-sb" data-sb="${k}">${inner}</div>` : ""}</div>`;
    box.innerHTML = head + `<div class="ibx-kv"><span>Assignee</span><b>${t.assignee_id ? esc(memberName(t.assignee_id)) : `<button class="link" data-act="assign">Assign</button>`}</b><span>Inbox</span><b>${esc(ci?.name || "Other mail")}</b><span>Agent</span><b>${ci?.agent?.enabled ? "Enabled" : ci ? `<button class="link" data-inbox-settings="${ci.id}">Off</button>` : "—"}</b></div>`
      + sec("contact", "users", "Contact details", `<div class="ibx-load"><span class="spinner"></span></div>`)
      + sec("emails", "mail", "Recent emails", `<div class="ibx-load"><span class="spinner"></span></div>`)
      + sec("orders", "card", "Orders", `<div class="ibx-load"><span class="spinner"></span></div>`)
      + sec("labels", "tag", "Conversation labels", `<div class="ibx-labels">${t.labels.map(labelChip).join("") || `<span class="dim">No labels</span>`}<button class="link" data-act="label">Edit</button></div>`)
      + sec("runs", "sparkle", "Agent runs", `<div class="ibx-load"><span class="spinner"></span></div>`);
    const fill = (k, html) => { const el = box.querySelector(`[data-sb="${k}"]`); if (el) el.innerHTML = html; };
    if (openSecs.has("contact")) sb.from("contacts").select("id,email,first_name,last_name,unsubscribed,created_at,properties").eq("team_id", T).ilike("email", t.contact).maybeSingle().then(({ data: c }) => fill("contact", c
      ? `<div class="ibx-kv in"><span>Email</span><b class="mono">${esc(c.email)}</b><span>Name</span><b>${esc([c.first_name, c.last_name].filter(Boolean).join(" ") || "—")}</b><span>Status</span><b>${c.unsubscribed ? "Unsubscribed" : "Subscribed"}</b><span>Since</span><b>${esc(new Date(c.created_at).toLocaleDateString())}</b></div><a class="link" href="/contacts/${c.id}">Open contact</a>`
      : `<p class="dim">${esc(t.contact)} isn’t in your contacts.</p><button class="link" data-add-contact>Add to contacts</button>`));
    const emailsTo = () => sb.from("emails").select("id,subject,status,created_at,tags").eq("team_id", T).eq("direction", "outbound").contains("to", [t.contact]).order("created_at", { ascending: false }).limit(20);
    if (openSecs.has("emails") || openSecs.has("orders")) emailsTo().then(({ data: es }) => {
      const row = (e) => `<a class="ibx-er" href="/emails/${e.id}"><span class="ellipsis">${esc(e.subject)}</span><span class="dim">${short(e.created_at)}</span></a>`;
      fill("emails", (es || []).slice(0, 5).map(row).join("") || `<p class="dim">No emails sent to ${esc(t.contact)} yet.</p>`);
      const orders = (es || []).filter((e) => (e.tags || []).some((g) => /order|receipt|invoice|ship/i.test(String(g?.value || g?.name || g))) || /order|receipt|invoice|shipped/i.test(e.subject));
      fill("orders", orders.slice(0, 5).map(row).join("") || `<p class="dim">No order emails to this contact. Emails tagged “order”, receipts and invoices show here.</p>`);
    });
    if (openSecs.has("runs")) sb.from("inbox_agent_runs").select("id,status,actions,summary,created_at").eq("thread_id", t.id).order("created_at", { ascending: false }).limit(8).then(({ data: rs }) => fill("runs",
      (rs || []).map((r) => `<div class="ibx-run"><span class="badge ${r.status === "done" ? "green" : r.status === "failed" ? "red" : "gray"}">${esc(r.status)}</span><span class="grow ellipsis">${esc(r.summary || (r.actions || []).map((x) => RUN_LABEL[x.type] || x.type).join(", ") || "No action")}</span><span class="dim">${short(r.created_at)}</span></div>`).join("")
      || `<p class="dim">The agent hasn’t run on this conversation.</p><button class="link" data-act="agent">${t.inbox_id ? "Run it now" : `Create an inbox for ${esc(t.mailbox)} to use it`}</button>`));
  }

  async function openThread(id, push = true) {
    openId = id;
    if (push) history.replaceState({}, "", `/inbox${id ? `/${id}` : ""}${location.search}`);
    drawList();
    const t = threads.find((x) => x.id === id);
    if (!t) { $("[data-view]").innerHTML = `<div class="ib-none">${emptyState({ icon: "mail", title: "Select a conversation", desc: "Pick a thread on the left to read and reply." })}</div>`; drawDetails(null); return; }
    $("[data-view]").innerHTML = `<div class="ib-load"><span class="spinner"></span></div>`;
    const [{ data, error }, { data: nt }, { data: rn }, { data: dr }, { data: ev }] = await Promise.all([
      sb.from("emails").select("id,direction,from,to,cc,subject,html,text,headers,attachments,created_at,status,screening").eq("thread_id", id).order("created_at"),
      sb.from("inbox_notes").select("*").eq("thread_id", id).order("created_at"),
      sb.from("inbox_agent_runs").select("id,status,actions,summary,error,created_at").eq("thread_id", id).order("created_at", { ascending: false }).limit(1),
      sb.from("inbox_drafts").select("*").eq("thread_id", id).eq("status", "draft").order("updated_at", { ascending: false }).limit(1),
      sb.from("calendar_events").select("*").eq("thread_id", id).order("starts_at"),
    ]);
    if (error) return errToast(error);
    if (openId !== id) return;
    msgs = data || []; notes = nt || []; runs = rn || []; events = ev || [];
    if (t.unread) { t.unread = false; sb.from("inbox_threads").update({ unread: false }).eq("id", id).then(() => {}); drawSide(); drawList(); }
    drawThread(t, (dr || [])[0] || null);
  }

  function agentBanner(t) {
    const r = runs[0]; if (!r) return "";
    const ok = (r.actions || []).filter((a) => a.ok);
    const what = ok.length ? ok.map((a) => `${RUN_LABEL[a.type] || a.type}${a.labels ? ` ${a.labels.map(esc).join(", ")}` : a.member ? ` to ${esc(a.member)}` : a.to ? ` to ${esc(a.to)}` : ""}`).join(" · ") : r.status === "done" ? "No action needed" : "";
    const err = r.status === "failed" || r.status === "skipped" ? r.error : (r.actions || []).filter((a) => !a.ok).map((a) => `${a.type}: ${a.error}`).join("; ");
    return `<div class="ibx-note${r.status === "failed" ? " err" : ""}">${icon("sparkle", 13)}<div class="grow"><span>Agent </span><span>${esc(what || (r.status === "running" ? "Working on it…" : r.status === "skipped" ? "Didn't run" : r.status === "failed" ? "Couldn't finish" : ""))}</span>${r.summary ? `<div class="dim">${esc(r.summary)}</div>` : ""}${err ? `<div class="ib-agent-err">${esc(err)}</div>` : ""}</div><span class="dim" title="${esc(fmtDateTime(r.created_at))}">${ago(r.created_at)}</span>${t.inbox_id ? `<button class="btn btn-ghost btn-sm" data-act="agent">Run again</button>` : ""}</div>`;
  }
  function drawThread(t, draft) {
    const ci = inboxes.find((i) => i.id === t.inbox_id);
    const items = [...msgs.map((m) => ({ at: m.created_at, html: msgHtml(m) })), ...notes.map((n) => ({ at: n.created_at, html: noteHtml(n) }))].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const folderNote = t.status === "spam" ? `<div class="ib-banner">${icon("alert", 13)} This conversation is in Spam. <button class="btn btn-ghost btn-sm" data-act="notspam">Not spam</button></div>` : t.status === "trash" ? `<div class="ib-banner">${icon("trash", 13)} This conversation is in Trash. <button class="btn btn-ghost btn-sm" data-act="restore">Restore</button></div>` : "";
    const who = t.contact_name || t.contact;
    $("[data-view]").innerHTML = `<div class="ibx-ch">${avatar(who, 32)}<div class="tx"><b class="ellipsis">${esc(who)}</b><span class="ellipsis">${esc(t.subject)}</span></div><span class="grow"></span>
        <button class="rb" data-act="more" title="More">${icon("more", 14)}</button><button class="rb" data-act="label" title="Labels">${icon("tag", 14)}</button><button class="rb" data-act="assign" title="Assign">${icon("users", 14)}</button>
        <button class="rb show-panel" data-show-panel title="Show details">${icon("sidebar", 14)}</button><button class="btn btn-primary" data-act="archive">${icon(t.status === "archived" ? "inbox" : "check-circle", 14)} ${t.status === "archived" ? "Reopen" : "Close"}</button></div>
      <div class="ibx-thread">${folderNote}${agentBanner(t)}${events.map(eventCard).join("")}${items.map((x) => x.html).join("")}</div>
      <div class="ibx-cw"><div class="ibx-composer">
        <div class="ibx-mode"><button class="on" data-mode="reply">${icon("reply", 14)} Reply</button><button data-mode="note">${icon("edit", 13)} Note</button><span class="grow"></span><span class="dim" data-replyinfo>to ${esc(who)} from <span class="mono">${esc(t.mailbox)}</span></span></div>
        <div data-draftinfo></div>
        <textarea data-reply rows="3" placeholder="Write a reply…"></textarea>
        <div class="ibx-ta"><button class="ibtn" data-act="agent" title="Ask the agent to draft a reply">${icon("zap", 15)}</button><button class="ibtn" data-insert-tpl title="Insert a template">${icon("template", 15)}</button><button class="ibtn" data-act="more" title="More">${icon("more", 15)}</button>
          <span class="grow"></span><span class="dim" data-hint>Drafts save as you type.</span><button class="btn btn-ghost btn-sm" data-discard hidden>Discard</button><button class="btn btn-sm ibx-send" data-send disabled>Send</button></div></div></div>`;
    drawDetails(t);
    const ta = $("[data-reply]"), send = $("[data-send]"), discard = $("[data-discard]");
    let mode = "reply", draftId = draft?.id || null, saving = null, sent = false;
    const showDraft = (d) => {
      $("[data-draftinfo]").innerHTML = d ? `<div class="ib-draftnote">${icon(d.source === "agent" ? "sparkle" : "edit", 12)}<span class="grow">${d.source === "agent" ? `<b>Drafted by the agent.</b> ${esc(d.note || "Review it, edit if needed, then send.")}` : `Draft saved ${ago(d.updated_at)}`}</span></div>` : "";
      discard.hidden = !d;
    };
    if (draft) { ta.value = draft.text || ""; showDraft(draft); }
    send.disabled = !ta.value.trim();
    if (ctx.query.reply) { ta.focus(); ctx.query.reply = ""; }
    const persist = debounce(async () => {
      // A save still waiting when the reply goes out would bring the sent text back as a new draft.
      if (mode !== "reply" || sent) return;
      const text = ta.value;
      saving = (async () => {
        if (draftId) { await sb.from("inbox_drafts").update({ text, html: null }).eq("id", draftId); return; }
        if (!text.trim()) return;
        const { data } = await sb.from("inbox_drafts").insert({ team_id: T, thread_id: t.id, inbox_id: t.inbox_id, from: t.mailbox, to: [t.contact], subject: reSubject(t.subject), text, created_by: me }).select().single();
        if (data) { draftId = data.id; drafts.push({ id: data.id, thread_id: t.id, source: "user", updated_at: data.updated_at }); showDraft(data); drawList(); drawSide(); }
      })().catch(() => {});
    }, 800);
    ta.addEventListener("input", () => { send.disabled = !ta.value.trim(); persist(); });
    ta.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !send.disabled) send.click(); });
    root.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
      mode = b.dataset.mode;
      root.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b));
      ta.value = mode === "note" ? "" : (draftId ? ta.value : "");
      if (mode === "reply" && draftId) sb.from("inbox_drafts").select("text").eq("id", draftId).single().then(({ data }) => { if (data && mode === "reply") { ta.value = data.text; send.disabled = !ta.value.trim(); } });
      ta.placeholder = mode === "note" ? "Write an internal note. Notes are only seen by your team." : "Write a reply…";
      ta.classList.toggle("ib-notearea", mode === "note");
      send.innerHTML = mode === "note" ? `${icon("check", 12)} Add note` : `${icon("send", 12)} Send`;
      $("[data-hint]").textContent = mode === "note" ? "Notes stay inside Delivrie and are never emailed." : "Drafts save as you type, so your team can pick them up.";
      $("[data-replyinfo]").hidden = mode === "note";
      $("[data-draftinfo]").hidden = mode === "note"; discard.hidden = mode === "note" || !draftId;
      send.disabled = !ta.value.trim(); ta.focus();
    }));
    discard.onclick = async () => {
      if (!draftId) return;
      await saving;
      const { error } = await sb.from("inbox_drafts").update({ status: "discarded" }).eq("id", draftId);
      if (error) return errToast(error);
      drafts = drafts.filter((d) => d.id !== draftId); draftId = null; ta.value = ""; showDraft(null); send.disabled = true; drawList(); drawSide(); toast("Draft discarded");
    };
    send.onclick = async () => {
      const text = ta.value.trim(); if (!text) return;
      send.disabled = true; const label = send.innerHTML; send.innerHTML = `<span class="spinner"></span>`;
      try {
        if (mode === "note") {
          const { error } = await sb.from("inbox_notes").insert({ team_id: T, thread_id: t.id, author_id: me, body: text });
          if (error) throw error;
          toast("Note added");
        } else {
          sent = true;
          await saving;
          try { await api("POST", `/inbox/threads/${t.id}/reply`, { text, ...(draftId ? { draft_id: draftId } : {}) }); } catch (e) { sent = false; throw e; }
          if (draftId) { drafts = drafts.filter((d) => d.id !== draftId); }
          toast("Reply sent · threaded with Message-ID");
          await load();
        }
        await openThread(t.id, false);
      } catch (e) { errToast(e); send.disabled = false; send.innerHTML = label; }
    };
    root.querySelectorAll("iframe[data-body]").forEach((f: El) => { f.addEventListener("load", () => { try { f.style.height = Math.min(900, f.contentDocument.body.scrollHeight + 24) + "px"; } catch {} }); });
  }
  // A meeting invite in the conversation: when, where, who, and Accept / Maybe / Decline.
  const STATUS_WORD = { needs_action: "Waiting for your answer", accepted: "You accepted", declined: "You declined", tentative: "You said maybe", cancelled: "Cancelled by the organizer" };
  function eventCard(ev) {
    const start = ev.starts_at ? new Date(ev.starts_at) : null, end = ev.ends_at ? new Date(ev.ends_at) : null;
    const when = !start ? "Time not given" : ev.all_day ? start.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
      : `${start.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${end ? ` – ${end.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : ""}`;
    const link = /^https?:\/\//.test(ev.location || "") ? `<a href="${esc(ev.location)}" target="_blank" rel="noopener">${esc(ev.location)}</a>` : esc(ev.location || "");
    const can = ev.status !== "cancelled" && ev.organizer;
    const btn = (r, l) => `<button class="btn btn-sm ${ev.status === r ? "btn-primary" : "btn-secondary"}" data-rsvp="${r}" data-ev="${ev.id}">${l}</button>`;
    return `<div class="ib-event${ev.status === "cancelled" ? " off" : ""}"><span class="ic">${icon("calendar", 15)}</span><div class="grow">
      <b>${esc(ev.summary || "Meeting invite")}</b><div class="dim">${esc(when)}${ev.location ? ` · ${link}` : ""}</div>
      <div class="dim">From ${esc(ev.organizer || "unknown")} to ${esc(ev.address)} · ${STATUS_WORD[ev.status] || ev.status}</div>
      ${can ? `<div class="row-flex" style="gap:6px;margin-top:8px">${btn("accepted", "Accept")}${btn("tentative", "Maybe")}${btn("declined", "Decline")}</div>` : ""}</div></div>`;
  }
  on(root, "click", "[data-rsvp]", async (_e, b) => {
    const ev = events.find((x) => x.id === b.dataset.ev); if (!ev) return;
    b.disabled = true;
    try {
      const out = await api("POST", `/inbox/events/${ev.id}/respond`, { response: b.dataset.rsvp });
      Object.assign(ev, out); toast(`${STATUS_WORD[out.status]}. ${ev.organizer} gets your reply.`);
      const t = threads.find((x) => x.id === openId); if (t) openThread(t.id, false);
    } catch (e) { errToast(e); b.disabled = false; }
  });
  function msgHtml(m) {
    const out = m.direction !== "inbound";
    const name = out ? "You" : (m.from.replace(/<.*>/, "").replace(/"/g, "").trim() || m.from);
    const atts = (m.attachments || []).filter((a) => a.filename);
    const body = m.html ? `<iframe sandbox="allow-popups" data-body srcdoc="${esc(`<base target="_blank"><style>body{margin:0;font:14px/1.6 -apple-system,Segoe UI,sans-serif;color:#211f20;background:#fff;padding:14px;word-wrap:break-word}img{max-width:100%}</style>${m.html}`)}"></iframe>` : `<div class="ib-text">${esc(m.text || "(no content)")}</div>`;
    const text = m.text || (m.html ? m.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim() : "");
    const at = new Date(m.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const removed = m.html == null && m.text == null && !out;
    const scr = !out && m.screening && m.screening.verdict !== "safe" ? m.screening : null;
    const flag = scr ? `<div class="ib-flag ${scr.verdict}">${icon("shield", 13)}<span><b>${scr.verdict === "dangerous" ? "Looks like a prompt injection" : "Possible prompt injection"}</b> ${esc(scr.reasons.join(" · "))}.${scr.verdict === "dangerous" ? " The inbox agent and label rules skip it." : " The inbox agent is warned and can’t forward it."}</span></div>` : "";
    return `<div class="ibx-msg${out ? " out" : ""}">${out ? "" : avatar(name, 26)}<div class="bubble">${flag}<div class="bt">${removed ? `<span class="dim">Content removed after your plan’s retention window.</span>` : esc(text || "(no content)")}</div>
      ${m.html && !removed ? `<details class="orig"><summary>Show original</summary>${body}</details>` : ""}
      ${atts.length ? `<div class="ib-atts">${atts.map((a, i) => `<span class="ib-att" ${attAttr(m.id, a, i, m.direction === "inbound")}>${icon("paperclip", 12)}<span class="ellipsis">${esc(a.filename)}</span></span>`).join("")}</div>` : ""}
      <span class="meta" title="${esc(fmtDateTime(m.created_at))}">${out ? "You · " : ""}Email · ${at}</span></div></div>`;
  }
  function noteHtml(n) {
    const who = n.author_kind === "agent" ? "Agent" : memberName(n.author_id);
    return `<div class="ibx-note">${icon(n.author_kind === "agent" ? "sparkle" : "edit", 13)}<span><b>${esc(who)}</b> · ${esc(n.body)}</span><span class="dim" title="${esc(fmtDateTime(n.created_at))}">${ago(n.created_at)}</span>${n.author_id === me ? `<button class="ibtn" data-del-note="${n.id}" title="Delete note">${icon("x", 11)}</button>` : ""}</div>`;
  }

  const updateThread = async (t, patch: Record<string, any>, msg?: string) => {
    try { await api("PATCH", `/inbox/threads/${t.id}`, patch); } catch (e) { return errToast(e); }
    if (patch.assignee !== undefined) { t.assignee_id = patch.assignee ? members.find((m) => m.email === patch.assignee)?.id || null : null; delete patch.assignee; }
    if (patch.labels) delete patch.labels;
    Object.assign(t, patch); drawSide(); drawList(); if (openId === t.id) openThread(t.id, false); if (msg) toast(msg);
  };
  const setLabels = async (t, ids) => { const { error } = await sb.from("inbox_threads").update({ labels: ids }).eq("id", t.id); if (error) return errToast(error); t.labels = ids; drawSide(); drawList(); if (openId === t.id) openThread(t.id, false); };
  const labelMenu = (anchor, t) => menu(anchor, [
    { header: "Labels" },
    ...labels.map((l) => ({ html: `<span class="row-flex"><i class="ib-dot" style="background:${l.color}"></i>${esc(l.name)}</span>`, checked: t.labels.includes(l.id), onClick: () => setLabels(t, t.labels.includes(l.id) ? t.labels.filter((x) => x !== l.id) : [...t.labels, l.id]) })),
    { sep: true }, { label: "New label", icon: "plus", onClick: () => newLabel(t) },
  ], { align: "right", width: 220 });
  const assignMenu = async (anchor, t) => {
    if (!members.length) await loadMembers();
    menu(anchor, [{ header: "Assign to" }, ...members.map((m) => ({ label: m.id === me ? `${m.name} (you)` : m.name, icon: "users", checked: t.assignee_id === m.id, onClick: () => updateThread(t, { assignee: m.email }, `Assigned to ${m.id === me ? "you" : m.name}`) })), { sep: true }, { label: "Unassign", icon: "x", disabled: !t.assignee_id, onClick: () => updateThread(t, { assignee: null }, "Unassigned") }], { align: "right", width: 240 });
  };
  const newLabel = (t) => formModal({ title: "New label", fields: [{ name: "name", label: "Name", placeholder: "Refunds" }], submit: "Create label", validate: (v) => v.name && v.name.length <= 40,
    async onSubmit(v) {
      const { data, error } = await sb.from("inbox_labels").insert({ team_id: T, name: v.name, color: COLORS[labels.length % COLORS.length] }).select().single();
      if (error) throw new Error(/duplicate/.test(error.message) ? "That label already exists" : error.message);
      labels.push(data); labels.sort((a, b) => a.name.localeCompare(b.name));
      if (t) await setLabels(t, [...t.labels, data.id]); else drawSide();
      toast(`Label “${v.name}” created`);
    } });
  const forward = (t) => {
    const m = [...msgs].reverse().find((x) => x.direction === "inbound") || msgs[msgs.length - 1];
    formModal({ title: "Forward email", fields: [{ name: "to", label: "To", placeholder: "ops@yourcompany.com", type: "email" }, { name: "note", label: "Note", type: "textarea", placeholder: "Optional" }], desc: "Sends the latest message as a new email from this inbox. Attachments aren’t included.", submit: "Forward", validate: (v) => EMAIL_RE.test(v.to),
      async onSubmit(v) {
        const quoted = `<p>${esc(v.note || "").replace(/\n/g, "<br>")}</p><hr><p style="color:#666;font-size:13px">Forwarded message<br>From: ${esc(m.from)}<br>Subject: ${esc(m.subject)}<br>Date: ${esc(new Date(m.created_at).toUTCString())}</p>${m.html || `<pre style="white-space:pre-wrap;font:inherit">${esc(m.text || "")}</pre>`}`;
        await api("POST", "/emails", { from: t.mailbox, to: [v.to], subject: `Fwd: ${m.subject}`, html: quoted });
        toast(`Forwarded to ${v.to}`);
      } });
  };
  const runAgentNow = async (t, btn?) => {
    // Mail to an address with no inbox yet: offer to make one (its past conversations move into it), then run.
    if (!t.inbox_id) {
      if (!(await confirmModal({ title: `Create an inbox for ${esc(t.mailbox)}?`, desc: `The AI agent works inside an inbox. This makes one for <b>${esc(t.mailbox)}</b>, moves this conversation and earlier ones into it, and then asks the agent to draft a reply. Turn on <b>Run the agent on new mail</b> in the inbox's settings to have it draft a reply to every new email.`, confirm: "Create inbox and run", danger: false }))) return;
      try { await api("POST", "/inboxes", { address: t.mailbox }); toast(`Inbox created for ${t.mailbox}`); }
      catch (e) { errToast(e); return; }
      await load();
      t = threads.find((x) => x.id === t.id) || t;
      if (!t.inbox_id) { await openThread(t.id, false); return; }
    }
    if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`; }
    try {
      toast("The agent is reading the conversation…", "info", 4000);
      const r = await api("POST", `/inbox/threads/${t.id}/agent`, {});
      toast(r.status === "done" ? (r.summary ? `Agent: ${r.summary}` : "Agent finished") : r.status === "failed" ? `Agent couldn't finish: ${r.error || "unknown error"}` : `Agent didn't run: ${r.error || "nothing to do"}`, r.status === "done" ? "ok" : "info", 5000);
      await load(); await openThread(t.id, false);
    } catch (e) { errToast(e); if (btn) { btn.disabled = false; btn.textContent = "Run again"; } }
  };

  // ------------------------------------------------------------ inboxes: create and settings (agent setup)
  // Two kinds of inbox: an instant address on agents.delivrie.io (no DNS, ready now; good for an agent), or an
  // address on one of your own receiving domains.
  const AGENT_DOMAIN = "agents.delivrie.io";
  const USER_RE = /^[a-z0-9](?:[a-z0-9._-]{1,38})[a-z0-9]$/;
  const WORDS = ["amber", "brisk", "cedar", "delta", "ember", "fable", "harbor", "indigo", "juniper", "lumen", "maple", "nova", "orbit", "pixel", "quartz", "river", "sable", "tidal", "vivid", "willow"];
  const randomName = () => `agent-${WORDS[Math.floor(Math.random() * WORDS.length)]}-${Math.random().toString(36).slice(2, 6)}`;
  const newInbox = async () => {
    if (!admin) return toast("Only team admins can create inboxes", "info");
    const hosts = receiving.map(hostFor);
    let pods = [];
    try { pods = (await api("GET", "/pods")).data || []; } catch { /* no pods */ }
    let kind = "agent";
    modal({ title: "New inbox", body: `
      <div class="seg seg-full" style="margin-bottom:16px" role="tablist">
        <button type="button" class="on" data-kind="agent">${icon("zap", 13)} Instant address</button>
        <button type="button" data-kind="domain">${icon("globe", 13)} Your domain</button>
      </div>
      <div data-pane="agent">
        <p class="desc" style="margin:0 0 14px">An address on <span class="mono">${AGENT_DOMAIN}</span>, ready straight away with no DNS. Good for giving an agent its own email. It can send up to 100 emails a day.</p>
        <div class="field"><label for="nb-user">Address</label>
          <div class="row-flex nb-row" style="gap:8px">
            <div class="input-affix grow"><input class="input mono" id="nb-user" autocomplete="off" spellcheck="false" placeholder="research-agent" maxlength="40"><span class="mono dim">@${AGENT_DOMAIN}</span></div>
            <button type="button" class="btn btn-secondary btn-sm" data-random title="Pick a random address">${icon("refresh", 13)} Random</button>
          </div>
          <div class="hint" data-user-hint>3 to 40 lowercase letters, numbers, dots, dashes or underscores.</div>
        </div>
      </div>
      <div data-pane="domain" hidden>
        ${hosts.length ? `<p class="desc" style="margin:0 0 14px">An address on one of your receiving domains: ${hosts.map((h) => `<span class="mono">${esc(h)}</span>`).join(", ")}.</p>
        <div class="field"><label for="nb-addr">Address</label><input class="input mono" id="nb-addr" autocomplete="off" spellcheck="false" placeholder="support@${esc(hosts[0])}"></div>`
        : `<p class="desc" style="margin:0 0 14px">You don't have a domain that receives email yet. Turn on receiving for a domain in <a href="/domains">Domains</a>, or use an instant address.</p>`}
      </div>
      <div class="field"><label for="nb-name">Name <span class="dim">(optional)</span></label><input class="input" id="nb-name" placeholder="Research agent" maxlength="60"></div>
      ${pods.length ? `<div class="field"><label for="nb-pod">Pod <span class="dim">(optional)</span></label><select class="input" id="nb-pod"><option value="">No pod</option>${pods.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></div>` : ""}`,
      foot: `<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-create>Create inbox</button>`,
      onMount(m, close) {
        const user = m.querySelector("#nb-user") as HTMLInputElement, addr = m.querySelector("#nb-addr") as HTMLInputElement | null;
        const name = m.querySelector("#nb-name") as HTMLInputElement, go = m.querySelector("[data-create]") as HTMLButtonElement, hint = m.querySelector("[data-user-hint]") as HTMLElement;
        const valid = () => kind === "agent" ? USER_RE.test(user.value.trim()) && !/[._-]{2}/.test(user.value) : !!addr && EMAIL_RE.test(addr.value.trim());
        const check = () => {
          go.disabled = !valid();
          if (kind === "agent") {
            const v = user.value.trim();
            hint.classList.toggle("bad", !!v && !valid());
            hint.innerHTML = !v ? "3 to 40 lowercase letters, numbers, dots, dashes or underscores." : valid() ? `Mail to <span class="mono">${esc(v)}@${AGENT_DOMAIN}</span> lands in this inbox.` : "Use 3 to 40 lowercase letters, numbers, dots, dashes or underscores, starting and ending with a letter or number.";
          }
        };
        user.addEventListener("input", () => { const c = user.selectionStart; user.value = user.value.toLowerCase().replace(/\s+/g, "-"); user.setSelectionRange(c, c); check(); });
        addr?.addEventListener("input", check);
        m.querySelector("[data-random]").addEventListener("click", () => { user.value = randomName(); check(); user.focus(); });
        m.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
          kind = (b as HTMLElement).dataset.kind;
          m.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b));
          m.querySelectorAll("[data-pane]").forEach((x) => { (x as HTMLElement).hidden = (x as HTMLElement).dataset.pane !== kind; });
          m.querySelector("[data-form-err]")?.remove(); check(); (kind === "agent" ? user : addr || name).focus();
        }));
        const submit = async () => {
          if (!valid()) return;
          go.disabled = true; go.innerHTML = `<span class="spinner"></span>`; m.querySelector("[data-form-err]")?.remove();
          try {
            const pod = (m.querySelector("#nb-pod") as HTMLSelectElement | null)?.value || undefined;
            const body = kind === "agent" ? { username: user.value.trim(), name: name.value.trim() || undefined, pod } : { address: addr.value.trim().toLowerCase(), name: name.value.trim() || undefined, pod };
            const i = await api("POST", "/inboxes", body);
            close(true);
            await load(); sel = i.id; pref.inbox = i.id; save(); drawSide(); drawList();
            toast(`${i.address} is ready`, "ok");
            inboxSettings(i.id);
          } catch (e) {
            const msg = (e as Error)?.message || "Something went wrong";
            const box = document.createElement("div"); box.className = "banner warn"; box.dataset.formErr = ""; box.style.marginTop = "12px";
            box.innerHTML = `${icon("alert", 14)} <span>${esc(msg)}</span>`;
            (m.querySelector(".modal-body") || m).appendChild(box);
            go.disabled = false; go.textContent = "Create inbox";
          }
        };
        go.addEventListener("click", submit);
        m.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.target as Element).tagName === "INPUT") { e.preventDefault(); submit(); } });
        check(); setTimeout(() => user.focus(), 50);
      } });
  };
  // Pods: groups of inboxes, usually one per customer of yours. An API key can be limited to one pod (API keys page).
  async function managePods() {
    let pods = [];
    const listHtml = () => pods.length ? `<div class="ib-pods">${pods.map((p) => {
      const ibs = inboxes.filter((i) => i.pod_id === p.id);
      return `<div class="ib-pod"><div class="grow" style="min-width:0"><div class="row-flex" style="gap:8px"><b class="ellipsis">${esc(p.name)}</b>${p.client_id ? `<span class="mono dim ellipsis">${esc(p.client_id)}</span>` : ""}</div>
        <div class="dim ellipsis" style="margin-top:2px">${ibs.length ? ibs.map((i) => esc(i.address)).join(", ") : "No inboxes yet"}</div></div>
        <span class="dim" style="white-space:nowrap">${num(ibs.length)} inbox${ibs.length === 1 ? "" : "es"}</span>
        ${admin ? `<button class="ibtn" data-pod-menu="${esc(p.id)}" title="More">${icon("more", 14)}</button>` : ""}</div>`;
    }).join("")}</div>` : emptyState({ icon: "layers", title: "No pods yet", desc: "A pod groups inboxes, for example one per customer. Give an API key access to one pod and it only sees that pod's inboxes." });
    drawer({ title: "Pods", wide: true, body: `
      <p class="hint" style="margin:0 0 14px">Group inboxes, for example one pod per customer. An API key limited to a pod only sees its inboxes, and live events and IMAP follow the same limit.</p>
      ${admin ? `<div class="row-flex" style="justify-content:flex-end;margin-bottom:12px"><button class="btn btn-primary btn-sm" data-new-pod>${icon("plus", 13)} New pod</button></div>` : `<p class="ib-banner">${icon("lock", 13)} Only team admins can change pods.</p>`}
      <div data-pods><div class="ib-load" style="height:80px"><span class="spinner"></span></div></div>`,
      onMount(d) {
        const box = d.querySelector("[data-pods]") as HTMLElement;
        const draw = () => { box.innerHTML = listHtml(); };
        const reload = async () => { try { pods = (await api("GET", "/pods?limit=100")).data || []; draw(); } catch (e) { box.innerHTML = `<p class="dim">Couldn't load pods.</p>`; errToast(e); } };
        reload();
        d.querySelector("[data-new-pod]")?.addEventListener("click", () => formModal({
          title: "New pod", submit: "Create pod",
          fields: [{ name: "name", label: "Name", placeholder: "Acme Corp" }, { name: "client_id", label: "Your ID for it", optional: true, mono: true, placeholder: "cust_123", hint: "Your own reference, like a customer ID. Creating a pod with an ID that exists returns that pod." }],
          validate: (v) => !!v.name.trim(),
          onSubmit: async (v) => { await api("POST", "/pods", { name: v.name.trim(), client_id: v.client_id.trim() || undefined }); await reload(); toast("Pod created"); },
        }));
        on(d, "click", "[data-pod-menu]", (_e, b) => {
          const p = pods.find((x) => x.id === b.dataset.podMenu); if (!p) return;
          const n = inboxes.filter((i) => i.pod_id === p.id).length;
          menu(b, [
            { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename pod", submit: "Save", fields: [{ name: "name", label: "Name", value: p.name }], validate: (v) => !!v.name.trim(),
              onSubmit: async (v) => { await api("PATCH", `/pods/${p.id}`, { name: v.name.trim() }); await reload(); toast("Saved"); } }) },
            { label: "Copy ID", icon: "copy", onClick: () => { navigator.clipboard?.writeText(p.id); toast("Pod ID copied"); } },
            { sep: true },
            n ? { label: "Can't delete: it has inboxes", icon: "trash", disabled: true }
              : { label: "Delete pod", icon: "trash", danger: true, onClick: async () => {
                if (!(await confirmModal({ title: `Delete ${esc(p.name)}`, desc: "The pod has no inboxes. API keys limited to it stop working.", confirm: "Delete pod" }))) return;
                try { await api("DELETE", `/pods/${p.id}`); await reload(); toast("Pod deleted"); } catch (err) { errToast(err); }
              } },
          ], { align: "right", width: 260 });
        });
      },
    });
  }

  const lruleRow = (r: { label?: string; when?: string } = {}, dis = "") => `<div class="ib-lrule"><input class="input" name="lr_label" placeholder="Refunds" maxlength="40" value="${esc(r.label || "")}" ${dis}><input class="input" name="lr_when" placeholder="The customer asks for money back" maxlength="500" value="${esc(r.when || "")}" ${dis}>${dis ? "<span></span>" : `<button type="button" class="ibtn" data-del-lrule title="Remove">${icon("x", 13)}</button>`}</div>`;
  function inboxSettings(id) {
    const i = inboxes.find((x) => x.id === id); if (!i) return;
    const a = { enabled: false, instructions: "", tone: "friendly", actions: ["draft_reply", "add_labels", "mark_spam"], forward_to: [], signature: "", reply_mode: "draft", ...(i.agent || {}) };
    const tones = ["friendly", "professional", "concise"];
    const dis = admin ? "" : "disabled";
    drawer({ title: esc(i.name), wide: true, body: `
      ${admin ? "" : `<p class="ib-banner">${icon("lock", 13)} Only team admins can change inbox settings.</p>`}
      <div class="field"><label>Name</label><input class="input" name="name" value="${esc(i.name)}" ${dis}></div>
      <div class="field"><label>Address</label><input class="input mono" value="${esc(i.address)}" disabled><div class="hint">Mail to this address lands in this inbox.</div></div>
      <div class="field"><label>Description <span class="dim">Optional</span></label><input class="input" name="description" value="${esc(i.description || "")}" placeholder="What this inbox is for" ${dis}></div>
      <h3 class="section-title" style="display:flex;align-items:center;gap:8px">${icon("send", 14)} Sending</h3>
      <div class="field"><label>Sender name <span class="dim">Optional</span></label><input class="input" name="display_name" value="${esc(i.display_name || "")}" placeholder="${esc(i.name)}" maxlength="80" ${dis}><div class="hint">Shown as the sender on emails from ${esc(i.address)} when no name is given.</div></div>
      <div class="field"><label>Email signature <span class="dim">Optional</span></label><textarea class="textarea" name="sig_text" rows="3" placeholder="Ada · Research agent at Acme" ${dis}>${esc(i.signature?.text || "")}</textarea><div class="hint">Added to every email and reply sent from this address (send <span class="mono">signature: false</span> to skip it once).</div></div>
      <h3 class="section-title" style="display:flex;align-items:center;gap:8px">${icon("shield", 14)} Who it can email and hear from</h3>
      <p class="hint" style="margin:-4px 0 12px">Email addresses or domains, one per line or comma-separated. A domain covers its subdomains. Blocked always wins; with an allow list, only those get through.</p>
      <div class="ib-rules">
        <div class="field"><label>May email only <span class="dim">Allow list</span></label><textarea class="textarea mono" name="send_allow" rows="2" placeholder="Anyone" ${dis}>${esc((i.send_rules?.allow || []).join("\n"))}</textarea></div>
        <div class="field"><label>Never email <span class="dim">Block list</span></label><textarea class="textarea mono" name="send_block" rows="2" placeholder="Nobody" ${dis}>${esc((i.send_rules?.block || []).join("\n"))}</textarea></div>
        <div class="field"><label>Accept mail only from</label><textarea class="textarea mono" name="recv_allow" rows="2" placeholder="Anyone" ${dis}>${esc((i.receive_rules?.allow || []).join("\n"))}</textarea></div>
        <div class="field"><label>Send to Spam mail from</label><textarea class="textarea mono" name="recv_block" rows="2" placeholder="Nobody" ${dis}>${esc((i.receive_rules?.block || []).join("\n"))}</textarea></div>
      </div>
      <h3 class="section-title" style="display:flex;align-items:center;gap:8px">${icon("clock", 14)} Status</h3>
      <label class="row-flex ib-agent-toggle" style="justify-content:space-between"><span><b>Active</b><span class="hint" style="display:block">A deactivated inbox can't send, and mail to it isn't delivered. Its conversations stay.</span></span><input type="checkbox" class="toggle" name="active" ${i.status !== "deactivated" ? "checked" : ""} ${dis}></label>
      <div class="field"><label>Deactivate automatically on <span class="dim">Optional</span></label><input class="input" type="datetime-local" name="deactivate_at" value="${i.deactivate_at ? new Date(new Date(i.deactivate_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}" ${dis}><div class="hint">For short-lived agents: the inbox switches off on its own at this time.</div></div>
      <div class="field"><label>Pod <span class="dim">Optional</span></label><select class="input" name="pod" ${dis}><option value="">No pod</option>${i.pod_id ? `<option value="${esc(i.pod_id)}" selected>Loading…</option>` : ""}</select><div class="hint">Groups inboxes, for example one per customer. <button type="button" class="link" data-open-pods>Manage pods</button></div></div>
      ${Object.keys(i.metadata || {}).length ? `<div class="hint" style="margin:-4px 0 12px">${Object.keys(i.metadata || {}).length ? `Metadata: <span class="mono">${esc(JSON.stringify(i.metadata))}</span>` : ""}</div>` : ""}
      <h3 class="section-title" style="display:flex;align-items:center;gap:8px">${icon("tag", 14)} Label rules</h3>
      <p class="hint" style="margin:-4px 0 10px">New mail gets a label when it matches a rule, described in plain words. Labels that don’t exist yet are created.</p>
      <div class="ib-lrules" data-lrules>${(i.label_rules || []).map((r) => lruleRow(r, dis)).join("")}</div>
      ${admin ? `<button type="button" class="btn btn-ghost btn-sm" data-add-lrule style="margin-bottom:16px">${icon("plus", 12)} Add a rule</button>` : ""}
      <h3 class="section-title" style="display:flex;align-items:center;gap:8px">${icon("sparkle", 14)} Agent</h3>
      <label class="row-flex ib-agent-toggle" style="justify-content:space-between"><span><b>Run the agent on new mail</b><span class="hint" style="display:block">It reads each new email and acts within what you allow.</span></span><input type="checkbox" class="toggle" name="enabled" ${a.enabled ? "checked" : ""} ${dis}></label>
      <div class="field"><label>Replies</label><div class="ib-actions">
        <label class="ib-action"><input type="radio" name="reply_mode" value="draft" ${a.reply_mode !== "send" ? "checked" : ""} ${dis}><span><b>Wait for my approval</b><span class="hint">The agent writes each reply as a draft. Someone on the team reviews it and presses Send.</span></span></label>
        <label class="ib-action"><input type="radio" name="reply_mode" value="send" ${a.reply_mode === "send" ? "checked" : ""} ${dis}><span><b>Send replies automatically</b><span class="hint">The agent answers on its own. It still drafts instead of sending for flagged or forged mail, newsletters and automatic emails, and after 3 replies in a conversation in a day.</span></span></label>
      </div></div>
      <div class="field"><label>Instructions</label><textarea class="textarea" name="instructions" rows="6" placeholder="Who we are, what this inbox handles, how to answer common questions, when to hand over to a person, and what never to promise." ${dis}>${esc(a.instructions)}</textarea><div class="hint">Plain language works best. Include your refund policy, opening hours, links you want shared, and who handles what.</div></div>
      <div class="field"><label>Tone</label><div class="row-flex" style="gap:6px;flex-wrap:wrap">${tones.map((t) => `<label class="ib-chip"><input type="radio" name="tone" value="${t}" ${a.tone === t ? "checked" : ""} ${dis}>${t[0].toUpperCase() + t.slice(1)}</label>`).join("")}<label class="ib-chip"><input type="radio" name="tone" value="custom" ${tones.includes(a.tone) ? "" : "checked"} ${dis}>Custom</label><input class="input" name="tone_custom" placeholder="e.g. warm and plain-spoken" value="${tones.includes(a.tone) ? "" : esc(a.tone)}" style="flex:1;min-width:180px" ${dis}></div></div>
      <div class="field"><label>What the agent may do</label><div class="ib-actions">${AGENT_ACTIONS.map(([k, l, d]) => `<label class="ib-action"><input type="checkbox" name="act" value="${k}" ${a.actions.includes(k) ? "checked" : ""} ${dis}><span><b>${l}</b><span class="hint">${d}</span></span></label>`).join("")}</div></div>
      <div class="field"><label>Addresses it may forward to</label><input class="input mono" name="forward_to" value="${esc(a.forward_to.join(", "))}" placeholder="billing@yourcompany.com, oncall@yourcompany.com" ${dis}><div class="hint">Up to 5. The agent can't forward anywhere else, even if an email asks it to.</div></div>
      <div class="field"><label>Agent's sign-off <span class="dim">Optional</span></label><textarea class="textarea" name="signature" rows="2" placeholder="The Acme team" ${dis}>${esc(a.signature)}</textarea><div class="hint">Ends the replies the agent writes.</div></div>
      ${admin ? `<div class="row-flex" style="justify-content:space-between;margin-top:8px"><button class="btn btn-ghost" data-del-inbox style="color:var(--red)">${icon("trash", 13)} Delete inbox</button><button class="btn btn-primary" data-save-inbox>Save</button></div>` : ""}
      <h3 class="section-title">Recent agent activity</h3><div data-runs><div class="ib-load" style="height:80px"><span class="spinner"></span></div></div>`,
      onMount(d, close) {
        const f = (n) => d.querySelector(`[name="${n}"]`);
        api("GET", "/pods?limit=100").then((r) => {
          const sel = f("pod") as HTMLSelectElement; if (!sel) return;
          sel.innerHTML = `<option value="">No pod</option>` + (r.data || []).map((p) => `<option value="${esc(p.id)}" ${p.id === i.pod_id ? "selected" : ""}>${esc(p.name)}${p.client_id ? ` (${esc(p.client_id)})` : ""}</option>`).join("");
        }).catch(() => { /* keeps the current pod */ });
        d.querySelector("[data-open-pods]")?.addEventListener("click", () => { close(); managePods(); });
        d.querySelector("[data-add-lrule]")?.addEventListener("click", () => { const box = d.querySelector("[data-lrules]"); box.insertAdjacentHTML("beforeend", lruleRow()); (box.lastElementChild?.querySelector("input") as HTMLInputElement)?.focus(); });
        d.addEventListener("click", (e) => { const x = (e.target as Element).closest?.("[data-del-lrule]"); if (x) x.closest(".ib-lrule")?.remove(); });
        api("GET", `/inboxes/${i.id}/agent-runs?limit=15`).then((r) => {
          const plan = state.team?.plan_transactional || "free", cap = r.limits?.runs_per_month?.[plan];
          d.querySelector("[data-runs]").innerHTML = (cap ? `<p class="dim" style="margin:0 0 8px;font-size:calc(12.5px + var(--fs-up, 0px))">Your plan includes ${num(cap)} agent runs a month across all inboxes.</p>` : "") + ((r.data || []).length ? `<div class="ib-runs">${r.data.map((x) => `<div class="ib-run"><span class="badge ${x.status === "done" ? "green" : x.status === "failed" ? "red" : "gray"}">${esc(x.status)}</span><span class="grow ellipsis">${esc((x.actions || []).filter((y) => y.ok).map((y) => RUN_LABEL[y.type] || y.type).join(" · ") || x.error || x.summary || "No action")}</span>${x.thread_id ? `<a href="/inbox/${x.thread_id}" class="dim">Open</a>` : ""}<span class="dim">${ago(x.created_at)}</span></div>`).join("")}</div>` : `<p class="dim">No runs yet. Turn the agent on and it runs on the next email, or open a conversation and choose Run agent.</p>`);
        }).catch(() => { d.querySelector("[data-runs]").innerHTML = `<p class="dim">Couldn't load agent activity.</p>`; });
        d.querySelector("[data-save-inbox]")?.addEventListener("click", async (e) => {
          const b = e.currentTarget; b.disabled = true;
          const toneSel = d.querySelector("[name=tone]:checked")?.value || "friendly";
          const agent = { enabled: f("enabled").checked, instructions: f("instructions").value, tone: toneSel === "custom" ? (f("tone_custom").value.trim() || "friendly") : toneSel, actions: [...d.querySelectorAll("[name=act]:checked")].map((x: El) => x.value), forward_to: f("forward_to").value, signature: f("signature").value, reply_mode: d.querySelector("[name=reply_mode]:checked")?.value || "draft" };
          try {
            const listOf = (n) => f(n).value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
            const when = f("deactivate_at").value;
            const out = await api("PATCH", `/inboxes/${i.id}`, {
              name: f("name").value, description: f("description").value, agent,
              display_name: f("display_name").value.trim() || null, signature: { text: f("sig_text").value.trim() || null },
              send_rules: { allow: listOf("send_allow"), block: listOf("send_block") }, receive_rules: { allow: listOf("recv_allow"), block: listOf("recv_block") },
              status: f("active").checked ? "active" : "deactivated",
              label_rules: [...d.querySelectorAll(".ib-lrule")].map((row) => ({ label: (row.querySelector("[name=lr_label]") as HTMLInputElement).value.trim(), when: (row.querySelector("[name=lr_when]") as HTMLInputElement).value.trim() })).filter((r) => r.label || r.when),
              ...((f("pod")?.value || null) !== (i.pod_id || null) ? { pod: f("pod").value || null } : {}),
              ...(when ? (new Date(when).toISOString() !== (i.deactivate_at || "") ? { deactivate_at: new Date(when).toISOString() } : {}) : i.deactivate_at ? { deactivate_at: null } : {}),
            });
            Object.assign(i, out);
            drawSide(); toast(out.agent.enabled ? (out.agent.reply_mode === "send" ? "Saved · the agent replies to new mail automatically" : "Saved · the agent drafts replies for your approval") : "Saved"); close();
          } catch (err) { errToast(err); b.disabled = false; }
        });
        d.querySelector("[data-del-inbox]")?.addEventListener("click", async () => {
          if (!(await confirmModal({ title: `Delete ${esc(i.name)}`, desc: i.address.endsWith("@" + AGENT_DOMAIN) ? `${esc(i.address)} stops receiving mail and the address is released. Its conversations stay in the Inbox under Other mail.` : `Mail to ${esc(i.address)} keeps arriving and its conversations stay in the Inbox under Other mail. The agent settings are removed.`, confirm: "Delete inbox" }))) return;
          try { await api("DELETE", `/inboxes/${i.id}`); close(); sel = null; pref.inbox = null; save(); await load(); toast("Inbox deleted"); } catch (err) { errToast(err); }
        });
      } });
  }

  on(root, "click", "[data-folder]", (_e, b) => { folder = b.dataset.folder; labelF = null; drawSide(); drawList(); });
  on(root, "click", "[data-tab]", (_e, b) => {
    const k = b.dataset.tab; labelF = null; if (k.startsWith("i:")) { sel = k.slice(2); folder = "all"; } else { sel = null; folder = k.slice(2); } pref.inbox = sel; save(); drawSide();
    // Open the first conversation of the new view (or none), so the conversation shown always belongs to the list.
    const list = visible(); if (!list.some((t) => t.id === openId)) openThread(list[0]?.id || null); else drawList();
  });
  on(root, "click", "[data-more-tabs]", (_e, b) => menu(b, [
    ...[["unread", "Unread", "mail"], ["sent", "Sent", "send"], ["archived", "Closed", "archive"], ["spam", "Spam", "alert"], ["trash", "Trash", "trash"]].map(([k, l, i]) => ({ label: l, icon: i, checked: !labelF && folder === k, onClick: () => { sel = null; folder = k; labelF = null; drawSide(); drawList(); } })),
    { sep: true }, { header: "Labels" },
    ...labels.map((l) => ({ html: `<span class="row-flex"><i class="ib-dot" style="background:${l.color}"></i>${esc(l.name)}</span>`, checked: labelF === l.id, onClick: () => { labelF = l.id; folder = "all"; drawSide(); drawList(); } })),
    { label: "New label", icon: "plus", onClick: () => newLabel(null) },
    { sep: true },
    ...(curInbox() ? [{ label: `${curInbox().name} settings`, icon: "sparkle", onClick: () => inboxSettings(sel) }] : inboxes.map((i) => ({ label: `${ibName(i)} settings`, icon: "sparkle", onClick: () => inboxSettings(i.id) }))),
    ...(admin ? [{ label: "New inbox", icon: "plus", onClick: newInbox }] : []),
    { label: "Pods", icon: "layers", onClick: managePods },
    { label: "Receiving settings", icon: "gear", onClick: () => ctx.navigate("/domains") },
  ], { align: "right", width: 260 }));
  on(root, "click", "[data-status]", () => { closedView = !closedView; drawSide(); drawList(); });
  on(root, "click", "[data-sort]", () => { oldest = !oldest; drawSide(); drawList(); });
  on(root, "click", "[data-search-btn]", () => { const b = $("[data-searchbox]"); b.hidden = !b.hidden; if (!b.hidden) $("[data-q]").focus(); });
  on(root, "click", "[data-panel]", (_e, b) => { panel = b.dataset.panel; drawDetails(threads.find((x) => x.id === openId)); });
  on(root, "click", "[data-panel-toggle]", () => { panelOpen = false; try { localStorage.setItem("dlv_inbox_panel", "0"); } catch {} root.querySelector(".ibx").classList.add("nopanel"); });
  on(root, "click", "[data-show-panel]", () => { panelOpen = true; try { localStorage.setItem("dlv_inbox_panel", "1"); } catch {} root.querySelector(".ibx").classList.remove("nopanel"); });
  on(root, "click", "[data-sec]", (_e, b) => { const k = b.dataset.sec; if (openSecs.has(k)) openSecs.delete(k); else openSecs.add(k); drawDetails(threads.find((x) => x.id === openId)); });
  on(root, "click", "[data-inbox-settings]", (_e, b) => inboxSettings(b.dataset.inboxSettings));
  on(root, "click", "[data-add-contact]", async () => { const t = threads.find((x) => x.id === openId); if (!t) return; try { await api("POST", "/contacts", { email: t.contact, first_name: (t.contact_name || "").split(" ")[0] || undefined, last_name: (t.contact_name || "").split(" ").slice(1).join(" ") || undefined }); toast("Added to contacts"); drawDetails(t); } catch (e) { errToast(e); } });
  const askCopilot = async (question) => {
    const t = threads.find((x) => x.id === openId); if (!t || !question.trim()) return;
    const out = root.querySelector("[data-cp-out]") as HTMLElement; if (!out) return;
    out.innerHTML = `<div class="ibx-cpq">${esc(question)}</div><div class="ibx-cpa"><span class="spinner"></span></div>`;
    try {
      const r = await api("POST", `/inbox/threads/${t.id}/copilot`, { question });
      out.innerHTML = `<div class="ibx-cpq">${esc(question)}</div><div class="ibx-cpa">${esc(r.answer).replace(/\n/g, "<br>")}</div><button class="btn btn-secondary btn-sm" data-cp-use>${icon("reply", 12)} Use as reply</button>`;
      (out.querySelector("[data-cp-use]") as HTMLElement).onclick = () => { const ta = root.querySelector("[data-reply]") as HTMLTextAreaElement; if (ta) { ta.value = r.answer; ta.dispatchEvent(new Event("input")); ta.focus(); } };
    } catch (e) { out.innerHTML = ""; errToast(e); }
  };
  on(root, "click", "[data-cp]", (_e, b) => askCopilot(b.dataset.cp));
  on(root, "click", "[data-cp-go]", () => { const q2 = root.querySelector("[data-cp-q]") as HTMLTextAreaElement; askCopilot(q2.value); q2.value = ""; });
  on(root, "click", "[data-insert-tpl]", async (_e, b) => {
    const { data: tp } = await sb.from("templates").select("id,name,text,subject").eq("team_id", T).order("updated_at", { ascending: false }).limit(20);
    if (!tp?.length) return toast("No templates yet", "info");
    menu(b, tp.map((x) => ({ label: x.name, icon: "template", onClick: () => { const ta = root.querySelector("[data-reply]") as HTMLTextAreaElement; ta.value = (ta.value ? ta.value + "\n\n" : "") + (x.text || x.subject || ""); ta.dispatchEvent(new Event("input")); ta.focus(); } })), { width: 260 });
  });
  on(root, "click", "[data-label]", (_e, b) => { labelF = labelF === b.dataset.label ? null : b.dataset.label; folder = "all"; drawSide(); drawList(); });
  on(root, "click", "[data-thread]", (_e, b) => openThread(b.dataset.thread));
  on(root, "click", "[data-new-label]", () => newLabel(null));
  on(root, "click", "[data-del-note]", async (_e, b) => { const { error } = await sb.from("inbox_notes").delete().eq("id", b.dataset.delNote); if (error) return errToast(error); notes = notes.filter((n) => n.id !== b.dataset.delNote); if (openId) openThread(openId, false); });
  on(root, "click", "[data-refresh]", async () => { await load(); if (openId) openThread(openId, false); });
  on(root, "click", "[data-mbox]", (_e, b) => {
    const other = threads.some((t) => !t.inbox_id);
    const pick = (v) => () => { sel = v; pref.inbox = v; save(); drawSide(); drawList(); };
    menu(b, [
      { label: "All inboxes", checked: !sel, onClick: pick(null) },
      ...inboxes.map((i) => ({ html: `<span class="row-flex" style="gap:6px;min-width:0"><span class="ellipsis">${esc(i.name)}</span>${i.agent?.enabled ? icon("sparkle", 11) : ""}</span>`, right: i.address, icon: "inbox", checked: sel === i.id, onClick: pick(i.id) })),
      ...(other ? [{ label: "Other mail", icon: "mail", checked: sel === "other", onClick: pick("other") }] : []),
      { sep: true },
      ...(curInbox() ? [{ label: `${curInbox().name} settings`, icon: "sparkle", onClick: () => inboxSettings(sel) }] : []),
      ...(admin ? [{ label: "New inbox", icon: "plus", onClick: newInbox }] : []),
      { label: "Pods", icon: "layers", onClick: managePods },
      { label: "Receiving settings", icon: "gear", onClick: () => ctx.navigate("/domains") },
    ], { width: 300 });
  });
  on(root, "click", "[data-act]", (_e, b) => {
    const t = threads.find((x) => x.id === openId); if (!t) return;
    const a = b.dataset.act;
    if (a === "label") labelMenu(b, t);
    if (a === "assign") assignMenu(b, t);
    if (a === "unread") updateThread(t, { unread: true }, "Marked as unread");
    if (a === "archive") updateThread(t, { status: t.status === "archived" ? "open" : "archived" }, t.status === "archived" ? "Conversation reopened" : "Conversation closed");
    if (a === "notspam" || a === "restore") updateThread(t, { status: "open" }, a === "notspam" ? "Moved to inbox" : "Restored");
    if (a === "agent") runAgentNow(t, b);
    if (a === "more") menu(b, [
      { label: "Forward", icon: "send", onClick: () => forward(t) },
      { label: t.inbox_id ? "Run agent" : "Create inbox and run agent", icon: "sparkle", onClick: () => runAgentNow(t) },
      { label: "Copy thread link", icon: "link", onClick: () => navigator.clipboard.writeText(location.origin + "/inbox/" + t.id).then(() => toast("Link copied")) },
      { sep: true },
      t.status === "spam" ? { label: "Not spam", icon: "inbox", onClick: () => updateThread(t, { status: "open" }, "Moved to inbox") } : { label: "Mark as spam", icon: "alert", onClick: () => updateThread(t, { status: "spam" }, "Moved to Spam") },
      t.status === "trash" ? { label: "Restore", icon: "inbox", onClick: () => updateThread(t, { status: "open" }, "Restored") } : { label: "Move to trash", icon: "trash", onClick: () => updateThread(t, { status: "trash" }, "Moved to Trash") },
      ...(t.status === "trash" ? [{ label: "Delete forever", icon: "trash", danger: true, onClick: async () => { if (!(await confirmModal({ title: "Delete thread", desc: "The conversation, its notes and drafts are removed from the Inbox. The emails stay in your logs.", confirm: "Delete" }))) return; const { error } = await sb.from("inbox_threads").delete().eq("id", t.id); if (error) return errToast(error); threads = threads.filter((x) => x.id !== t.id); openId = null; history.replaceState({}, "", "/inbox"); drawSide(); drawList(); openThread(null, false); toast("Thread deleted"); } }] : []),
    ], { align: "right" });
  });
  const runMeaning = async () => {
    if (!meaning || q.length < 2) { meaningHits = null; return; }
    const asked = q;
    try {
      const r = await api("GET", `/inbox/search?q=${encodeURIComponent(q)}&limit=25${sel && sel !== "other" ? `&inbox=${sel}` : ""}`);
      if (asked === q) meaningHits = r.data || [];
    } catch (e) { meaningHits = []; errToast(e); }
  };
  on(root, "click", "[data-meaning]", async (_e, b) => {
    meaning = !meaning; b.classList.toggle("on", meaning); b.setAttribute("aria-pressed", String(meaning));
    $("[data-q]").placeholder = meaning ? "Describe what you’re looking for: customers asking for a refund" : "Search · from: label: is:unread has:attachment";
    $("[data-q]").focus(); await runMeaning(); drawList();
  });
  $("[data-q]").addEventListener("input", debounce(async () => {
    q = $("[data-q]").value.trim();
    if (meaning) { await runMeaning(); drawList(); return; }
    if (/\bhas:attachments?\b/i.test(q) && !withAttachments) {
      const { data } = await sb.from("emails").select("thread_id,attachments").in("thread_id", threads.map((t) => t.id).slice(0, 500)).not("thread_id", "is", null);
      withAttachments = new Set((data || []).filter((e) => (e.attachments || []).length).map((e) => e.thread_id));
    }
    drawList();
  }, 150));

  await Promise.all([load(), loadMembers()]);
  if (pref.inbox && (pref.inbox === "other" || inboxes.some((i) => i.id === pref.inbox))) sel = pref.inbox;
  // Links from a domain's Receiving page open one inbox (?inbox=id) or its settings (?inbox_settings=id).
  const asked = ctx.query.inbox || ctx.query.inbox_settings;
  if (asked && inboxes.some((i) => i.id === asked)) { sel = asked; pref.inbox = asked; save(); }
  drawSide(); drawList();
  if (ctx.query.inbox_settings && inboxes.some((i) => i.id === ctx.query.inbox_settings)) inboxSettings(ctx.query.inbox_settings);
  await openThread(openId || visible()[0]?.id || null, false);
  // keep the list fresh while the page is open
  const iv = setInterval(async () => { if (!document.body.contains(root.querySelector(".inbox"))) return clearInterval(iv); if (document.hidden) return; const before = threads[0]?.last_at; await load().catch(() => {}); if (threads[0]?.last_at !== before && threads[0]?.id === openId) openThread(openId, false); }, 30000);
}
