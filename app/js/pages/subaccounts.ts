// Settings → Sub-accounts: separate Delivrie accounts for a platform's own customers, managed from the parent.
// Each has its own domains, inboxes, contacts, templates, keys and logs; they share the parent's plan and bill.
import { api, state } from "../lib/sb.js";
import { esc, icon, ago, num, toast, errToast, menu, modal, formModal, confirmModal, emptyState, badge, copyText, on } from "../lib/ui.js";

export async function subAccounts(body) {
  const admin = state.role === "admin";
  let rows = [];
  const draw = () => {
    body.innerHTML = `<p class="muted" style="margin:0 0 14px;max-width:720px">A sub-account is a separate account for one of your customers: its own domains, inboxes, contacts, templates, API keys and logs, kept apart from everyone else's. It's on your plan, and its sending counts toward your allowance and invoice. Manage it from your backend with your API key and the <span class="mono">Delivrie-Account</span> header.</p>
      ${admin ? `<div class="row-flex" style="justify-content:flex-end;margin-bottom:12px"><button class="btn btn-primary btn-sm" data-new-sub>${icon("plus", 13)} New sub-account</button></div>` : ""}
      ${rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Your ID</th><th>Sub-account ID</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td class="mono muted">${esc(r.client_id || "—")}</td><td class="mono muted"><button data-copy-id="${r.id}" title="Copy">${esc(r.id.slice(0, 8))}… ${icon("copy", 11)}</button></td>
          <td>${r.status === "active" ? badge("Active", "green") : badge("Closed", "gray")}</td><td class="muted">${ago(r.created_at)}</td>
          <td class="act">${admin ? `<button class="ibtn" data-sub-menu="${r.id}" title="More">${icon("more", 14)}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="card">${emptyState({ icon: "layers", title: "No sub-accounts yet", desc: "Building a product on Delivrie? Give each of your customers their own account, with their own domains and inboxes, and manage them all from here and your API." })}</div>`}
      <h3 class="section-title">From your backend</h3>
      ${codeSample()}`;
  };
  const codeSample = () => `<pre class="code" style="white-space:pre-wrap"><code>${esc(`# Create one for a customer (client_id makes it safe to retry)
curl -X POST https://delivrie.io/api/sub-accounts \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Content-Type: application/json" \\
  -d '{ "name": "Acme Corp", "client_id": "cus_123" }'

# Then act inside it with your own key
curl https://delivrie.io/api/domains \\
  -H "Authorization: Bearer $DELIVRIE_API_KEY" -H "Delivrie-Account: cus_123"`)}</code></pre>`;
  const load = async () => { try { rows = (await api("GET", "/sub-accounts?limit=100")).data || []; } catch (e) { rows = []; errToast(e); } draw(); };
  const showKey = (title, token) => modal({ title, body: `<p class="desc">Copy this key now: it isn't shown again. It has full access to this sub-account only.</p><div class="input-wrap"><input class="input mono" readonly value="${esc(token)}"><button class="ibtn trail" data-copy-key title="Copy">${icon("copy", 13)}</button></div>`,
    foot: `<button class="btn btn-primary" data-x>Done</button>`, onMount(m, close) { m.querySelector("[data-copy-key]").onclick = () => copyText(token, "Key copied"); m.querySelector("[data-x]").onclick = () => close(); } });
  await load();
  on(body, "click", "[data-copy-id]", (_e, b) => copyText(b.dataset.copyId, "Sub-account ID copied"));
  on(body, "click", "[data-new-sub]", () => formModal({
    title: "New sub-account", submit: "Create",
    fields: [{ name: "name", label: "Name", placeholder: "Acme Corp" }, { name: "client_id", label: "Your ID for it", optional: true, mono: true, placeholder: "cus_123", hint: "Your own reference, like your customer's ID. Use it in the Delivrie-Account header." }],
    validate: (v) => !!v.name.trim(),
    onSubmit: async (v) => {
      const r = await api("POST", "/sub-accounts", { name: v.name.trim(), client_id: v.client_id.trim() || undefined });
      await load();
      if (r.api_key?.token) setTimeout(() => showKey(`${r.name} is ready`, r.api_key.token), 50); else toast("A sub-account with that ID already exists");
    },
  }));
  on(body, "click", "[data-sub-menu]", (_e, b) => {
    const r = rows.find((x) => x.id === b.dataset.subMenu); if (!r) return;
    menu(b, [
      { label: "Rename", icon: "edit", onClick: () => formModal({ title: "Rename sub-account", fields: [{ name: "name", label: "Name", value: r.name }], validate: (v) => !!v.name.trim(), onSubmit: async (v) => { await api("PATCH", `/sub-accounts/${r.id}`, { name: v.name.trim() }); await load(); toast("Saved"); } }) },
      ...(r.status === "active" ? [{ label: "New API key", icon: "key", onClick: async () => { try { const k = await api("POST", `/sub-accounts/${r.id}/api-keys`, {}); showKey(`New key for ${r.name}`, k.token); } catch (e) { errToast(e); } } }] : []),
      { label: "Copy ID", icon: "copy", onClick: () => copyText(r.id, "Sub-account ID copied") },
      { sep: true },
      r.status === "active"
        ? { label: "Close", icon: "pause", onClick: async () => { if (!(await confirmModal({ title: `Close ${esc(r.name)}`, desc: "Its API keys stop working and it can't send. Its data stays, and you can reopen it.", confirm: "Close" }))) return; try { await api("PATCH", `/sub-accounts/${r.id}`, { status: "closed" }); await load(); toast("Closed"); } catch (e) { errToast(e); } } }
        : { label: "Reopen", icon: "play", onClick: async () => { try { await api("PATCH", `/sub-accounts/${r.id}`, { status: "active" }); await load(); toast("Reopened"); } catch (e) { errToast(e); } } },
      { label: "Delete", icon: "trash", danger: true, onClick: async () => { if (!(await confirmModal({ title: `Delete ${esc(r.name)}`, desc: "The sub-account and everything in it are deleted. This can't be undone. Remove its domains first.", confirm: "Delete", typed: r.name }))) return; try { await api("DELETE", `/sub-accounts/${r.id}`); await load(); toast("Deleted"); } catch (e) { errToast(e); } } },
    ], { align: "right", width: 220 });
  });
}
