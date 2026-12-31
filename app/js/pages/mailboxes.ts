// Mailboxes (beta, not launched): email for a team's people on its own domain, read at mail.delivrie.io/<slug> or in
// any mail app. Left: the company, the plan's usage and every mailbox. Right: the setup assistant, a chat that turns
// "Ada, Tom and a shared sales@" into a plan the person confirms (POST /mailboxes/agent, then /mailboxes/apply).
// Only shown to teams in the beta (metadata.mailboxes_beta); the API answers 404 for everyone else.
import { api, state } from "../lib/sb.js";
import { esc, icon, ago, toast, errToast, menu, formModal, confirmModal, emptyState, badge, copyText, on, EMAIL_RE } from "../lib/ui.js";

const STATUS: Record<string, [string, string]> = { active: ["Active", "green"], invited: ["Invited", "blue"], off: ["Off", "gray"] };
const STARTERS = ["Set up mailboxes for Ada, Tom and a shared sales@", "Add one for our new hire", "What does my plan include?"];

export default async function mailboxes(ctx) {
  ctx.crumb("users", "Mailboxes");
  const root = ctx.root;
  const admin = state.role === "admin";
  let setup: any = null;
  const chat: { role: "user" | "assistant"; text: string; proposal?: any; done?: boolean }[] = [];
  let busy = false;

  root.innerHTML = `<div class="page wide mbx">
    <div class="page-head"><div><h1>Mailboxes ${badge("Beta", "yellow")}</h1><p class="muted" style="margin-top:4px;max-width:640px">Email for your people on your own domain. They read it in the browser at mail.delivrie.io, or in any mail app.</p></div>
      <div class="actions">${admin ? `<button class="btn btn-primary" data-add>${icon("plus", 12)} Add mailbox</button>` : ""}</div></div>
    <div class="mbx-grid"><div class="mbx-main" data-main></div><aside class="mbx-agent" data-agent></aside></div></div>`;
  const $ = (s) => root.querySelector(s);

  // ---------------------------------------------------------------- left: company, usage, mailboxes
  const usage = () => {
    const { used, limit, plan_name, next_plan } = setup;
    const pctUsed = limit ? Math.min(100, Math.round(used / limit * 100)) : 0;
    const full = limit && used >= limit;
    return `<div class="mbx-usage ${full ? "full" : ""}"><div class="row"><b>${used} of ${limit ?? "unlimited"} mailboxes</b><span class="muted">${esc(plan_name)} plan</span>
      ${full && next_plan ? `<a class="link" href="/billing">${esc(next_plan.name)} includes ${next_plan.mailboxes || "unlimited"} →</a>` : ""}</div>
      ${limit ? `<span class="bar"><i style="width:${pctUsed}%"></i></span>` : ""}</div>`;
  };
  const company = () => {
    const c = setup.company;
    if (!c) {
      const ready = setup.domains.filter((d) => d.ready);
      return `<div class="m-card mbx-company empty"><div><b>Set up your company</b><p class="muted">Choose the domain your mailboxes go on, and the name of your sign-in page. ${ready.length ? "Or ask the assistant to do it." : ""}</p></div>
        ${ready.length ? (admin ? `<button class="btn btn-secondary btn-sm" data-company>Set up</button>` : "")
          : `<div class="mbx-warn">${icon("alert", 13)} <span>${setup.domains.length ? esc(setup.domains[0].problem) + "." : "Add your domain first."} <a class="link" href="/domains">Go to Domains</a></span></div>`}</div>`;
    }
    return `<div class="m-card mbx-company"><div class="mbx-co-head"><span class="avatar sq yellow">${esc(c.name[0].toUpperCase())}</span><div><b>${esc(c.name)}</b><div class="muted">@${esc(c.domain)}</div></div>
        ${admin ? `<button class="btn btn-ghost btn-sm" data-company style="margin-left:auto">Edit</button>` : ""}</div>
      <dl class="mbx-facts"><dt>Sign-in page</dt><dd><a class="link" href="${esc(c.sign_in)}" target="_blank" rel="noopener">${esc(c.sign_in.replace("https://", ""))}</a> <button class="ibtn" data-copy="${esc(c.sign_in)}" title="Copy">${icon("copy", 12)}</button></dd>
        <dt>Mail apps</dt><dd class="mono">IMAP ${esc(c.imap)} · SMTP ${esc(c.smtp)}</dd></dl></div>`;
  };
  const table = () => {
    const rows = setup.mailboxes;
    if (!rows.length) return `<div class="card">${emptyState({ icon: "users", title: "No mailboxes yet", desc: setup.company ? "Add one with the button above, or tell the assistant who needs one." : "Set up your company, then add mailboxes for your people." })}</div>`;
    return `<div class="table-wrap"><table class="t"><thead><tr><th>Mailbox</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${rows.map((m) => `<tr><td><div class="cell"><span class="avatar">${esc((m.name || m.address)[0].toUpperCase())}</span><div><b>${esc(m.name)}</b>${m.is_admin ? ` ${badge("Mail admin", "gray")}` : ""}<div class="muted mono">${esc(m.address)}</div></div></div></td>
        <td>${badge(...(STATUS[m.status] || [m.status, "gray"]) as [string, string])}</td><td class="muted">${m.last_login_at ? ago(m.last_login_at) : "Never"}</td>
        <td class="act">${admin ? `<button class="ibtn" data-row="${m.id}" title="More">${icon("more", 14)}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
  };
  const drawMain = () => { $("[data-main]").innerHTML = setup ? usage() + company() + table() : `<div class="card skeleton" style="height:240px"></div>`; };

  // ---------------------------------------------------------------- right: the setup assistant
  const proposalCard = (p, i, done) => {
    const dom = setup.company?.domain || p.company?.domain || "";
    return `<div class="mbx-plan ${done ? "done" : ""}">
      ${p.company ? `<div class="mbx-plan-co">${icon("globe", 13)} <span><b>${esc(p.company.name)}</b> · @${esc(p.company.domain)} · mail.delivrie.io/${esc(p.company.slug)}</span></div>` : ""}
      <ul>${p.mailboxes.map((m) => `<li><span class="avatar xs">${esc(m.name[0].toUpperCase())}</span><div><b>${esc(m.name)}</b>${m.is_admin ? ` ${badge("Mail admin", "gray")}` : ""}<div class="mono muted">${esc(m.local)}@${esc(dom)}</div>
        ${m.send_setup_to ? `<div class="muted small">Setup link to ${esc(m.send_setup_to)}</div>` : `<div class="muted small">No setup link yet</div>`}</div></li>`).join("")}</ul>
      ${done ? `<div class="muted small row-flex" style="gap:4px">${icon("check", 12)} Created</div>` : `<div class="row-flex"><button class="btn btn-primary btn-sm" data-apply="${i}">Create ${p.mailboxes.length || ""} mailbox${p.mailboxes.length === 1 ? "" : "es"}</button><button class="btn btn-ghost btn-sm" data-tweak>Change something</button></div>`}</div>`;
  };
  const drawAgent = () => {
    const box = $("[data-agent]");
    box.innerHTML = `<div class="mbx-agent-head">${icon("sparkle", 14)} <b>Setup assistant</b></div>
      <div class="mbx-chat" data-chat>${chat.length ? "" : `<p class="muted">Tell me who needs a mailbox, and I'll set it up for you to review.</p><div class="chips">${STARTERS.map((s) => `<button class="chip" data-starter>${esc(s)}</button>`).join("")}</div>`}
        ${chat.map((m, i) => m.role === "user" ? `<div class="ibx-cpq">${esc(m.text)}</div>` : `<div class="ibx-cpa">${esc(m.text).replace(/\n/g, "<br>")}</div>${m.proposal ? proposalCard(m.proposal, i, m.done) : ""}`).join("")}
        ${busy ? `<div class="ibx-cpa mbx-typing"><i></i><i></i><i></i></div>` : ""}</div>
      ${admin ? `<form class="ask" data-ask><textarea data-q rows="2" placeholder="e.g. Ada Okafor (ada.o@gmail.com) as admin, and Tom Baker" ${busy ? "disabled" : ""}></textarea><button class="btn btn-primary btn-sm" ${busy ? "disabled" : ""}>${icon("send", 12)}</button></form>` : `<p class="muted small">Only team admins can set up mailboxes.</p>`}`;
    const c = box.querySelector("[data-chat]"); c.scrollTop = c.scrollHeight;
  };
  const ask = async (text) => {
    text = String(text || "").trim(); if (!text || busy) return;
    chat.push({ role: "user", text }); busy = true; drawAgent();
    try {
      const r = await api("POST", "/mailboxes/agent", { messages: chat.map(({ role, text, proposal }) => ({ role, text, proposal })) });
      chat.push({ role: "assistant", text: r.reply, proposal: r.proposal || undefined });
    } catch (e) { chat.push({ role: "assistant", text: e?.message || "Something went wrong. Try again." }); }
    busy = false; drawAgent();
    (root.querySelector("[data-q]") as HTMLTextAreaElement)?.focus();
  };

  // ---------------------------------------------------------------- actions
  const load = async () => { try { setup = await api("GET", "/mailboxes"); } catch (e) { errToast(e); setup = { mailboxes: [], domains: [], used: 0, limit: 0, plan_name: "" }; } drawMain(); };
  const companyForm = () => {
    const c = setup.company, ready = setup.domains.filter((d) => d.ready);
    return formModal({ title: c ? "Company" : "Set up your company", submit: c ? "Save" : "Set up",
      desc: "Your people sign in on your company's own page. Mailboxes go on one of your domains that receives mail.",
      fields: [{ name: "name", label: "Company name", value: c?.name || state.team?.name || "", placeholder: "Acme" },
        { name: "slug", label: "Sign-in page", value: c?.slug || "", mono: true, placeholder: "acme", hint: "mail.delivrie.io/<this>. 3 to 40 lowercase letters, numbers or dashes." },
        { name: "domain", label: "Domain", type: "select", value: c?.domain || ready[0]?.name || "", options: setup.domains.map((d) => ({ value: d.name, label: d.ready ? d.name : `${d.name} (${d.problem.replace(d.name + " ", "")})`, disabled: !d.ready })) }],
      validate: (v) => !!v.name.trim() && !!v.domain,
      onSubmit: async (v) => { setup = await api("PUT", "/mailboxes/company", { name: v.name.trim(), slug: v.slug.trim() || undefined, domain: v.domain }); drawMain(); toast("Company saved"); } });
  };
  const addForm = () => {
    if (!setup.company) return companyForm();
    if (setup.limit && setup.used >= setup.limit) return toast(`Your plan's ${setup.limit} mailboxes are in use. Turn one off, or upgrade in Billing.`, "err", 5000);
    return formModal({ title: "Add mailbox", submit: "Add mailbox",
      fields: [{ name: "name", label: "Name", placeholder: "Ada Okafor", hint: "The person's name, or the team's for a shared mailbox like Sales" },
        { name: "local", label: `Address (before @${setup.company.domain})`, mono: true, placeholder: "ada", hint: `ada becomes ada@${setup.company.domain}` },
        { name: "send_setup_to", label: "Send their setup link to", optional: true, placeholder: "ada.okafor@gmail.com", hint: "An address they can read now. They choose their own password from the link (it works for 72 hours)." },
        { name: "is_admin", label: "Can manage the company's mailboxes", type: "toggle" }],
      validate: (v) => !!v.name.trim() && !!v.local.trim() && (!v.send_setup_to.trim() || EMAIL_RE.test(v.send_setup_to.trim())),
      onSubmit: async (v) => {
        const r = await api("POST", "/mailboxes", { name: v.name.trim(), local: v.local.trim().toLowerCase(), send_setup_to: v.send_setup_to.trim() || undefined, is_admin: !!v.is_admin });
        toast(r.setup_link?.sent_to ? `${r.address} is ready. Setup link sent to ${r.setup_link.sent_to}` : `${r.address} is ready`);
        await load();
      } });
  };
  const rowMenu = (b) => {
    const m = setup.mailboxes.find((x) => x.id === b.dataset.row); if (!m) return;
    menu(b, [
      ...(m.status !== "off" ? [{ label: m.status === "active" ? "Send a password reset link" : "Send setup link", icon: "send", onClick: () => formModal({ title: m.status === "active" ? "Send a reset link" : "Send setup link", submit: "Send",
        desc: `A one-time link to choose ${m.status === "active" ? "a new" : "their"} password for ${m.address}. It works for 72 hours.`,
        fields: [{ name: "send_to", label: "Send to", placeholder: "their personal or work address" }], validate: (v) => EMAIL_RE.test(v.send_to.trim()),
        onSubmit: async (v) => { const r = await api("POST", `/mailboxes/${m.id}/setup-link`, { send_to: v.send_to.trim() }); toast(`Sent to ${r.sent_to}`); await load(); } }) }] : []),
      { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename mailbox", fields: [{ name: "name", label: "Name", value: m.name }], validate: (v) => !!v.name.trim(),
        onSubmit: async (v) => { await api("PATCH", `/mailboxes/${m.id}`, { name: v.name.trim() }); await load(); } }) },
      { label: m.is_admin ? "Remove mail admin" : "Make mail admin", icon: "shield", onClick: async () => { try { await api("PATCH", `/mailboxes/${m.id}`, { is_admin: !m.is_admin }); await load(); } catch (e) { errToast(e); } } },
      m.status === "off"
        ? { label: "Turn back on", icon: "check", onClick: async () => { try { await api("PATCH", `/mailboxes/${m.id}`, { disabled: false }); await load(); toast(`${m.address} is on again`); } catch (e) { errToast(e); } } }
        : { label: "Turn off", icon: "pause", danger: true, onClick: async () => {
          if (!(await confirmModal({ title: `Turn off ${m.address}?`, desc: "It stops receiving mail and signs out everywhere. Nothing is deleted, and you can turn it back on. It frees a place on your plan.", confirm: "Turn off" }))) return;
          try { await api("PATCH", `/mailboxes/${m.id}`, { disabled: true }); await load(); toast(`${m.address} is off`); } catch (e) { errToast(e); } } },
    ], { align: "right" });
  };

  drawMain(); drawAgent();
  await load();
  on(root, "click", "[data-add]", () => addForm());
  on(root, "click", "[data-company]", () => companyForm());
  on(root, "click", "[data-row]", (_e, b) => rowMenu(b));
  on(root, "click", "[data-copy]", (_e, b) => copyText(b.dataset.copy, "Sign-in page copied"));
  on(root, "click", "[data-starter]", (_e, b) => ask(b.textContent));
  on(root, "click", "[data-tweak]", () => (root.querySelector("[data-q]") as HTMLTextAreaElement)?.focus());
  on(root, "submit", "[data-ask]", (e) => { e.preventDefault(); const q = root.querySelector("[data-q]") as HTMLTextAreaElement; const v = q.value; q.value = ""; ask(v); });
  on(root, "keydown", "[data-q]", (e: any) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (root.querySelector("[data-ask]") as HTMLFormElement).requestSubmit(); } });
  on(root, "click", "[data-apply]", async (_e, b) => {
    const i = Number(b.dataset.apply), m = chat[i]; if (!m?.proposal || m.done) return;
    b.setAttribute("disabled", ""); b.textContent = "Creating…";
    try {
      const r = await api("POST", "/mailboxes/apply", { plan: m.proposal });
      m.done = true; setup = r.setup; drawMain();
      const made = r.results.filter((x) => x.ok).map((x) => x.mailbox.address), bad = r.results.filter((x) => !x.ok);
      chat.push({ role: "assistant", text: `${made.length ? `Done: ${made.join(", ")} ${made.length === 1 ? "is" : "are"} ready.` : ""}${bad.length ? ` ${bad.map((x) => `${x.address}: ${x.error}`).join(" ")}` : ""}${made.length && setup.company ? ` People sign in at ${setup.company.sign_in.replace("https://", "")}.` : ""}`.trim() });
    } catch (e) { errToast(e); b.removeAttribute("disabled"); }
    drawAgent();
  });
}
