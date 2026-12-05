import { sb, state, api } from "../lib/sb.js";
import { esc, icon, ago, fmtDateTime, num, pct, toast, errToast, formModal, download, csv, emptyState, skeletonRows, pager, selectHtml, bindSelects, codeBlock, badge, on, debounce } from "../lib/ui.js";
import { lineChart, dayKey } from "../lib/chart.js";

const T = () => state.team.id;

// Figma Insights 742:445 and on: Overview, Deliverability, Engagement, Broadcasts, Automations, Weekly digest, Bounce watch,
// with Ask AI (a Copilot panel) and Export.
const MTABS: [string, string][] = [["overview", "Overview"], ["deliverability", "Deliverability"], ["engagement", "Engagement"], ["broadcasts", "Broadcasts"], ["automations", "Automations"], ["digest", "Weekly digest"], ["watch", "Bounce watch"]];
const DAYS_W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PROVIDER = (d: string) => /gmail|googlemail/.test(d) ? "Gmail" : /outlook|hotmail|live\.|msn/.test(d) ? "Outlook" : /yahoo|ymail|aol/.test(d) ? "Yahoo" : /icloud|me\.com|mac\.com/.test(d) ? "Apple iCloud" : "Other";
const DELIVERED = ["delivered", "opened", "clicked"];

export async function metrics(ctx) {
  ctx.crumb("chart", "Metrics");
  const root = ctx.root;
  const f = { days: ctx.query.days || "30", domain: ctx.query.domain || "", tab: MTABS.some((t) => t[0] === ctx.query.tab) ? ctx.query.tab : "overview" };
  const { data: domains } = await sb.from("domains").select("id,name,open_tracking,click_tracking").eq("team_id", T());
  root.innerHTML = `<div class="page wide m-page"><div class="m-wrap"><div class="m-main">
    <div class="page-head"><h1 data-mtitle></h1><div class="actions">
      <div class="range-sel">${selectHtml("days", [["7", "Last 7 days"], ["14", "Last 14 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]].map(([v, l]) => ({ value: v, label: l })), f.days)}</div>
      <div class="range-sel">${selectHtml("domain", [{ value: "", label: "All domains" }, ...(domains || []).map((d) => ({ value: d.id, label: d.name }))], f.domain)}</div>
      <button class="btn btn-secondary" data-ask>${icon("sparkle", 13)} Ask AI</button><button class="btn btn-secondary" data-export>${icon("download", 13)} Export</button></div></div>
    <div class="etabs">${MTABS.map(([k, l]) => `<button type="button" data-mtab="${k}">${l}</button>`).join("")}</div>
    <div data-body class="m-body"></div></div>
    <aside class="m-copilot" data-copilot hidden><div class="ibx-dt"><button class="on">Copilot</button><span class="grow"></span><button class="ibtn" data-close-copilot title="Close">${icon("sidebar", 15)}</button></div>
      <div class="ibx-copilot"><div data-cp-out><p class="dim">Ask why a number moved, which emails bounce, or how a domain is doing. Answers come from your sending data.</p>
      <div class="chips"><button class="pill" data-mq="Why did my open rate change this period?">Why did opens change?</button><button class="pill" data-mq="Which emails bounce the most, and why?">What bounces most?</button><button class="pill" data-mq="How is delivery to Outlook compared with Gmail?">Outlook vs Gmail</button></div></div>
      <div class="ask"><textarea data-mq-in rows="2" placeholder="Ask about your sending…"></textarea><button class="btn btn-primary btn-sm" data-mq-go>${icon("send", 12)}</button></div></div></aside></div></div>`;
  const body = root.querySelector("[data-body]");
  // "By domain": each domain's numbers, with its open and click tracking switches right there.
  const MANAGED = "agents.delivrie.io";
  function domainCard(D) {
    const admin = state.role === "admin";
    const rows = (domains || []).filter((d) => d.id in D.byDomain).map((d) => {
      const r = D.byDomain[d.id] || [], t = (k) => D.tot(r, k), sent = t("sent"), del = t("delivered");
      const lock = !admin || d.name === MANAGED;
      const why = d.name === MANAGED ? "Managed by Delivrie" : !admin ? "Only team admins can change this" : "";
      const sw = (k) => `<input type="checkbox" class="toggle" data-trk="${k}" data-dom="${d.id}" ${d[k] ? "checked" : ""} ${lock ? `disabled title="${why}"` : ""} aria-label="${k === "open_tracking" ? "Open" : "Click"} tracking for ${esc(d.name)}">`;
      const rate2 = (n, on) => on ? `${pct(rate(n, del))}<span class="dim"> · ${num(n)}</span>` : `<span class="dim">Not tracked</span>`;
      return `<tr><td><a href="/domains/${d.id}">${esc(d.name)}</a></td><td class="r">${num(sent)}</td><td class="r">${sent ? pct(rate(del, sent)) : "—"}</td><td class="r">${sent ? rate2(t("opened"), d.open_tracking) : "—"}</td><td class="r">${sent ? rate2(t("clicked"), d.click_tracking) : "—"}</td><td class="r">${sent ? pct(rate(t("bounced"), sent), 1) : "—"}</td><td class="r">${sw("open_tracking")}</td><td class="r">${sw("click_tracking")}</td></tr>`;
    });
    return card("By domain", table(["Domain", "Sent", "Delivered", "Opened", "Clicked", "Bounced", "Open tracking", "Click tracking"], rows), `<span class="dim" style="font-size:12px">Tracking counts from when it’s turned on</span>`);
  }
  root.addEventListener("change", async (e) => {
    const t = e.target as HTMLInputElement; if (!t.matches?.("[data-trk]")) return;
    const d = (domains || []).find((x) => x.id === t.dataset.dom); if (!d) return;
    const k = t.dataset.trk, on = t.checked; t.disabled = true;
    try {
      await api("PATCH", `/domains/${d.id}`, { [k]: on }); d[k] = on;
      toast(`${k === "open_tracking" ? "Open" : "Click"} tracking ${on ? "on" : "off"} for ${d.name}`);
      draw();
    } catch (err) { t.checked = !on; t.disabled = false; errToast(err); }
  });

  // "Turn on tracking" in the note: switches open and click tracking on for the domains that sent with it off.
  root.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest?.("[data-track-on]") as HTMLButtonElement; if (!b || !cache) return;
    const tr = tracking(cache.sample);
    const doms = [...new Map([...tr.opensOff, ...tr.clicksOff].map((d) => [d.id, d])).values()];
    b.disabled = true; b.innerHTML = `<span class="spinner"></span>`;
    let failed = 0;
    for (const d of doms) {
      try { await api("PATCH", `/domains/${d.id}`, { open_tracking: true, click_tracking: true }); d.open_tracking = true; d.click_tracking = true; }
      catch { failed++; }
    }
    if (failed) toast(`Couldn’t turn tracking on for ${failed} domain${failed === 1 ? "" : "s"}. Only team admins can change domains.`, "err");
    else toast("Tracking is on. Opens and clicks count from now on.");
    draw();
  });
  let cache: any = null;
  const sinceOf = (days, back = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (days - 1) - back); return d; };

  async function data() {
    const days = +f.days, since = sinceOf(days), prev = sinceOf(days, days);
    const [cur, before, sample] = await Promise.all([
      sb.rpc("email_metrics", { p_team: T(), p_since: since.toISOString(), p_domain: f.domain || null }),
      sb.rpc("email_metrics", { p_team: T(), p_since: prev.toISOString(), p_domain: f.domain || null }),
      (() => { let q = sb.from("emails").select("id,to,subject,status,created_at,broadcast_id,tags,error,domain_id").eq("team_id", T()).eq("direction", "outbound").gte("created_at", since.toISOString()).order("created_at", { ascending: false }).limit(5000); if (f.domain) q = q.eq("domain_id", f.domain); return q; })(),
    ]);
    if (cur.error) throw cur.error;
    // Totals per sending domain for the "By domain" card (one small query each; teams have a handful of domains).
    // Domains that sent in the period first; at most 25, so a team with hundreds of domains doesn't run hundreds of queries.
    const sentFrom = new Set((sample.data || []).map((e) => e.domain_id));
    const doms = (domains || []).filter((d) => !f.domain || d.id === f.domain).sort((a, b) => Number(sentFrom.has(b.id)) - Number(sentFrom.has(a.id))).slice(0, 25);
    const per = await Promise.all(doms.map((d) => sb.rpc("email_metrics", { p_team: T(), p_since: since.toISOString(), p_domain: d.id }).then((r) => [d.id, r.data || []]).catch(() => [d.id, []])));
    const byDomain = Object.fromEntries(per);
    const map = Object.fromEntries((cur.data || []).map((r) => [String(r.day).slice(0, 10), r]));
    const dates = Array.from({ length: days }, (_, i) => { const d = new Date(since); d.setDate(d.getDate() + i); return d; });
    const series = (k) => dates.map((d) => Number(map[dayKey(d)]?.[k] || 0));
    const tot = (rows, k) => (rows || []).reduce((a, r) => a + Number(r[k] || 0), 0);
    const prevRows = (before.data || []).filter((r) => new Date(r.day) < since);
    return { days, dates, series, byDomain, cur: cur.data || [], prevRows, tot, sample: sample.data || [], labels: dates.map((d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" })) };
  }
  const rate = (a, b) => b ? a / b : 0;
  const delta = (a, b, isRate = false) => { if (!b && !isRate) return ""; const d = isRate ? (a - b) * 100 : (a - b) / (b || 1) * 100; return `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}${isRate ? " pts" : "%"} vs last period`; };
  const stat = (k, v, sub, cls = "") => `<div class="stat ${cls}"><div class="k">${k}</div><div class="v">${v}</div><div class="sub">${sub || ""}</div></div>`;
  const card = (title, inner, extra = "") => `<div class="m-card"><div class="m-ch"><b>${title}</b><span class="grow"></span>${extra}</div>${inner}</div>`;
  const bars = (vals, color = "#7fa8f5") => { const m = Math.max(1, ...vals); return `<div class="m-bars">${vals.map((v) => `<i style="height:${Math.max(3, v / m * 100)}%;background:${v ? color : "#2a2b33"}" title="${num(v)}"></i>`).join("")}</div>`; };
  const group = (rows, key) => { const m = new Map(); for (const e of rows) { const k = key(e); if (!k) continue; const r = m.get(k) || { total: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0 }; r.total++; if (DELIVERED.includes(e.status)) r.delivered++; if (e.status === "opened" || e.status === "clicked") r.opened++; if (e.status === "clicked") r.clicked++; if (e.status === "bounced") r.bounced++; if (e.status === "complained") r.complained++; m.set(k, r); } return [...m.entries()].sort((a, z) => z[1].total - a[1].total); };
  const table = (head, rows) => `<div class="table-wrap"><table class="t"><thead><tr>${head.map((h, i) => `<th${i ? ' class="r"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${head.length}" class="dim">Nothing in this period.</td></tr>`}</tbody></table></div>`;

  // Opens and clicks only count for domains with tracking on, so say so rather than show a misleading 0%.
  function tracking(sample) {
    const used = new Set(sample.map((e) => e.domain_id).filter(Boolean));
    const doms = (domains || []).filter((d) => used.has(d.id));
    const off = (k) => doms.filter((d) => !d[k]);
    return { doms, opensOff: off("open_tracking"), clicksOff: off("click_tracking"),
      noOpens: doms.length > 0 && off("open_tracking").length === doms.length, noClicks: doms.length > 0 && off("click_tracking").length === doms.length };
  }
  function trackingNote(tr) {
    if (!tr.opensOff.length && !tr.clicksOff.length) return "";
    const names = (list) => list.slice(0, 4).map((d) => `<a href="/domains/${d.id}">${esc(d.name)}</a>`).join(", ") + (list.length > 4 ? ` and ${list.length - 4} more` : "");
    const lines = [tr.opensOff.length ? `Opens aren’t counted for email from ${names(tr.opensOff)}: open tracking is off there.` : "",
      tr.clicksOff.length ? `Clicks aren’t counted for email from ${names(tr.clicksOff)}: click tracking is off there.` : ""].filter(Boolean);
    return `<div class="banner warn" style="margin-bottom:14px;align-items:center">${icon("info", 14)}<span class="grow">${lines.join(" ")} Turn it on to count from now on (earlier email can’t be counted).</span><button class="btn btn-primary btn-sm" data-track-on style="flex:none">Turn on tracking</button></div>`;
  }

  async function draw() {
    history.replaceState({}, "", "/metrics?" + new URLSearchParams(Object.entries({ tab: f.tab === "overview" ? "" : f.tab, days: f.days === "30" ? "" : f.days, domain: f.domain }).filter(([, v]) => v)));
    root.querySelector("[data-mtitle]").textContent = MTABS.find((t) => t[0] === f.tab)[1];
    root.querySelectorAll("[data-mtab]").forEach((b) => b.classList.toggle("on", b.dataset.mtab === f.tab));
    if (f.tab === "digest") return drawDigest();
    if (f.tab === "watch" && !cache) cache = await data();
    body.innerHTML = `<div class="m-stats">${Array(5).fill('<div class="stat"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="width:40%;height:22px;margin-top:10px"></div></div>').join("")}</div>`;
    cache = cache || await data();
    const D = cache, c = D.cur, p = D.prevRows;
    const sent = D.tot(c, "sent"), del = D.tot(c, "delivered"), op = D.tot(c, "opened"), cl = D.tot(c, "clicked"), bo = D.tot(c, "bounced"), co = D.tot(c, "complained");
    const pSent = D.tot(p, "sent"), pDel = D.tot(p, "delivered");
    if (!sent && f.tab !== "watch") { body.innerHTML = emptyState({ icon: "chart", title: "No email activity yet", desc: "Once you send email, delivery, bounce and engagement trends show up here.", action: `<a class="btn btn-secondary" href="/emails?compose=1">Send your first email</a>` }); return; }
    const ticks = (D.labels.length > 1 ? [0, Math.round(D.labels.length / 4), Math.round(D.labels.length / 2), Math.round(D.labels.length * 3 / 4), D.labels.length - 1] : [0]).map((i) => `<span>${esc(D.labels[i])}</span>`).join("");
    const tr = tracking(D.sample);
    if (f.tab === "overview") {
      const subj = group(D.sample, (e) => e.subject).slice(0, 5);
      body.innerHTML = `${trackingNote(tr)}<div class="m-stats">${stat("Sent", num(sent), delta(sent, pSent))}${stat("Delivered", pct(rate(del, sent)), num(del))}${tr.noOpens ? stat("Opened", "Not tracked", "Open tracking is off") : stat("Opened", pct(rate(op, del)), delta(rate(op, del), rate(D.tot(p, "opened"), pDel), true))}${tr.noClicks ? stat("Clicked", "Not tracked", "Click tracking is off") : stat("Clicked", pct(rate(cl, del)), delta(rate(cl, del), rate(D.tot(p, "clicked"), pDel), true))}${stat("Bounced", pct(rate(bo, sent)), delta(rate(bo, sent), rate(D.tot(p, "bounced"), pSent), true), rate(bo, sent) > 0.02 ? "bad" : "")}</div>
        ${card("Sent and opened", `<div data-chart class="m-chart"></div>`, `<span class="m-leg"><i style="background:#c4c6ce"></i>Sent</span><span class="m-leg"><i style="background:#7fa8f5"></i>Opened</span>`)}
        <div class="m-two">${card("Bounces by day", bars(D.series("bounced"), "#c4c6ce") + `<div class="m-ticks">${ticks}</div>`)}${card("Top emails", `<div class="m-top">${subj.map(([k, r]) => `<div><span class="ellipsis">${esc(k)}</span><span class="mono dim">${num(r.total)}</span><span class="mono">${pct(rate(r.opened, r.delivered), 0)}</span></div>`).join("") || `<p class="dim">No emails yet.</p>`}</div>`)}</div>`;
      lineChart(body.querySelector("[data-chart]"), { labels: D.labels, series: [{ name: "Sent", color: "#c4c6ce", values: D.series("sent") }, { name: "Opened", color: "#7fa8f5", values: D.series("opened") }] });
      if ((domains || []).length) body.insertAdjacentHTML("beforeend", domainCard(D));
    } else if (f.tab === "deliverability") {
      const prov = group(D.sample, (e) => PROVIDER(String(e.to?.[0] || "").split("@")[1] || ""));
      body.innerHTML = `<div class="m-stats">${stat("Delivered", pct(rate(del, sent)), `${num(del)} of ${num(sent)}`)}${stat("Bounce rate", pct(rate(bo, sent), 2), "Keep under 4%", rate(bo, sent) > 0.04 ? "bad" : "")}${stat("Complaint rate", pct(rate(co, del), 3), "Keep under 0.08%", rate(co, del) > 0.0008 ? "bad" : "")}${stat("Bounced", num(bo), "")}${stat("Complaints", num(co), "")}</div>
        ${card("Delivery over time", `<div data-chart class="m-chart"></div>`)}
        ${card("Delivery to mailbox providers", `<div class="m-prov">${prov.map(([k, r]) => { const dr = rate(r.delivered, r.total - (r.total - r.delivered - r.bounced - r.complained)); const ok = rate(r.bounced, r.total) < 0.03; return `<div><span>${k}</span><span class="grow"></span><span class="mono">${pct(rate(r.delivered, r.total), 1)}</span><span class="badge ${ok ? "green" : "gray"}"><i></i>${ok ? "OK" : "Degraded"}</span></div>`; }).join("") || `<p class="dim">No sends yet.</p>`}</div>`)}`;
      lineChart(body.querySelector("[data-chart]"), { labels: D.labels, series: [{ name: "Delivered", color: "#5ed08f", values: D.series("delivered") }, { name: "Bounced", color: "#f2777b", values: D.series("bounced") }, { name: "Complained", color: "#f0b34a", values: D.series("complained") }] });
    } else if (f.tab === "engagement") {
      const subj = group(D.sample, (e) => e.subject).filter(([, r]) => r.delivered).slice(0, 12);
      body.innerHTML = `${trackingNote(tr)}<div class="m-stats">${stat("Opened", tr.noOpens ? "Not tracked" : num(op), tr.noOpens ? "Open tracking is off" : `${pct(rate(op, del))} of delivered`)}${stat("Clicked", tr.noClicks ? "Not tracked" : num(cl), tr.noClicks ? "Click tracking is off" : `${pct(rate(cl, del))} of delivered`)}${stat("Click-to-open", pct(rate(cl, op)), "")}${stat("Open rate", pct(rate(op, del)), delta(rate(op, del), rate(D.tot(p, "opened"), pDel), true))}${stat("Click rate", pct(rate(cl, del)), delta(rate(cl, del), rate(D.tot(p, "clicked"), pDel), true))}</div>
        ${card("Opens and clicks", `<div data-chart class="m-chart"></div>`)}
        ${card("By email", table(["Subject", "Delivered", "Opened", "Clicked"], subj.map(([k, r]) => `<tr><td class="ellipsis" style="max-width:420px">${esc(k)}</td><td class="r">${num(r.delivered)}</td><td class="r">${pct(rate(r.opened, r.delivered))}</td><td class="r">${pct(rate(r.clicked, r.delivered))}</td></tr>`)))}
        <p class="hint">Opens are approximate because some mail apps load images on their own. Clicks need click tracking on the sending domain.</p>`;
      if ((domains || []).length) body.querySelector("[data-chart]")?.closest(".m-card")?.insertAdjacentHTML("afterend", domainCard(D));
      lineChart(body.querySelector("[data-chart]"), { labels: D.labels, series: [{ name: "Opened", color: "#7fa8f5", values: D.series("opened") }, { name: "Clicked", color: "#d68cf0", values: D.series("clicked") }] });
    } else if (f.tab === "broadcasts" || f.tab === "automations") {
      const isB = f.tab === "broadcasts";
      const g = group(D.sample, (e) => isB ? e.broadcast_id : (e.tags || []).find((t) => t?.name === "automation")?.value);
      const ids = g.map(([k]) => k);
      const { data: named } = ids.length ? await sb.from(isB ? "broadcasts" : "automations").select("id,name").in("id", ids) : { data: [] };
      const nm = Object.fromEntries((named || []).map((x) => [x.id, x.name]));
      body.innerHTML = card(isB ? "Broadcasts sent in this period" : "Emails sent by automations", table([isB ? "Broadcast" : "Automation", "Sent", "Delivered", "Opened", "Clicked", "Bounced"], g.map(([k, r]) => `<tr class="clickable" data-go="/${isB ? "broadcasts" : "automations"}/${k}"><td>${esc(nm[k] || "Deleted")}</td><td class="r">${num(r.total)}</td><td class="r">${pct(rate(r.delivered, r.total))}</td><td class="r">${pct(rate(r.opened, r.delivered))}</td><td class="r">${pct(rate(r.clicked, r.delivered))}</td><td class="r">${pct(rate(r.bounced, r.total))}</td></tr>`)));
    } else if (f.tab === "watch") {
      const { bounce_watch: w } = await api("GET", "/insights/settings").catch(() => ({ bounce_watch: { enabled: false, threshold: 0.03, to: [] } }));
      const recent = D.sample.filter((e) => e.status === "bounced").slice(0, 30);
      const byDom = group(D.sample.filter((e) => e.status === "bounced"), (e) => String(e.to?.[0] || "").split("@")[1]).slice(0, 8);
      body.innerHTML = `<div class="m-watch ${w.enabled ? "on" : ""}"><div>${icon("alert", 16)}</div><div class="grow"><b>${w.enabled ? `Watching: we email ${(w.to || []).length ? esc(w.to.join(", ")) : "your admins"} when bounces pass ${pct(w.threshold, 1)} in a day` : "Bounce watch is off"}</b><span class="dim">Checked every hour over the last 24 hours, at most one email a day.</span></div><button class="btn ${w.enabled ? "btn-secondary" : "btn-primary"}" data-watch>${w.enabled ? "Change" : "Turn on"}</button></div>
        <div class="m-stats">${stat("Bounce rate", pct(rate(bo, sent), 2), delta(rate(bo, sent), rate(D.tot(p, "bounced"), pSent), true), rate(bo, sent) > 0.02 ? "bad" : "")}${stat("Bounced", num(bo), `of ${num(sent)} sent`)}${stat("Complaints", num(co), "")}</div>
        <div class="m-two">${card("Bounces by day", bars(D.series("bounced"), "#f2777b") + `<div class="m-ticks">${ticks}</div>`)}${card("Bouncing domains", `<div class="m-top">${byDom.map(([k, r]) => `<div><span class="ellipsis">${esc(k)}</span><span class="mono">${num(r.total)}</span></div>`).join("") || `<p class="dim">No bounces in this period.</p>`}</div>`)}</div>
        ${card("Recent bounces", `<div class="erows">${recent.map((e) => `<a class="erow" href="/emails/${e.id}"><span class="to ellipsis">${esc(e.to?.[0] || "")}</span><span class="subj ellipsis">${esc(e.subject)}</span><span class="grow"></span><span class="when ellipsis" style="max-width:280px">${esc(e.error || "")}</span><span class="when">${ago(e.created_at)}</span><span class="badge red">Bounced</span></a>`).join("") || `<p class="dim" style="padding:12px 16px;margin:0">No bounces in this period.</p>`}</div>`)}`;
    }
  }
  async function drawDigest() {
    body.innerHTML = `<div class="ib-load"><span class="spinner"></span></div>`;
    const { digest: d } = await api("GET", "/insights/settings");
    const hour = (h) => `${String(h).padStart(2, "0")}:00 UTC`;
    body.innerHTML = `<div class="m-digest"><div class="m-dh">${icon("mail", 16)}<div><b>Weekly digest</b><span class="dim">A short summary with the numbers and anything unusual.</span></div><span class="grow"></span><span class="badge ${d.enabled ? "green" : "gray"}">${d.enabled ? "On" : "Off"}</span></div>
      <label class="field"><span class="label">Every</span><div class="row-flex" style="gap:8px"><select class="input" data-dg="day">${DAYS_W.map((n, i) => `<option value="${i}"${i === d.day ? " selected" : ""}>${n}</option>`).join("")}</select><select class="input" data-dg="hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === d.hour ? " selected" : ""}>${hour(h)}</option>`).join("")}</select></div></label>
      <label class="field"><span class="label">To</span><input class="input" data-dg="to" value="${esc((d.to || []).join(", "))}" placeholder="Team admins"></label>
      <label class="row-flex m-tog"><input type="checkbox" data-dg="ai" ${d.ai ? "checked" : ""}> Include AI notes on what changed</label>
      <label class="row-flex m-tog"><input type="checkbox" data-dg="enabled" ${d.enabled ? "checked" : ""}> Send the digest</label>
      <div class="row-flex" style="gap:8px;justify-content:flex-end"><button class="btn btn-primary" data-dg-save>Save digest</button></div></div>`;
    body.querySelector("[data-dg-save]").addEventListener("click", async (e) => {
      const v = (k) => body.querySelector(`[data-dg="${k}"]`) as any;
      (e.currentTarget as HTMLButtonElement).disabled = true;
      try { await api("PUT", "/insights/settings", { digest: { day: +v("day").value, hour: +v("hour").value, to: v("to").value, ai: v("ai").checked, enabled: v("enabled").checked } }); toast("Digest saved"); drawDigest(); }
      catch (err) { errToast(err); (e.currentTarget as HTMLButtonElement).disabled = false; }
    });
  }
  const askAi = async (q) => {
    if (!q.trim()) return;
    const out = root.querySelector("[data-cp-out]") as HTMLElement;
    out.innerHTML = `<div class="ibx-cpq">${esc(q)}</div><div class="ibx-cpa"><span class="spinner"></span></div>`;
    try { const r = await api("POST", "/insights/ask", { question: q, days: +f.days, domain: f.domain || undefined }); out.innerHTML = `<div class="ibx-cpq">${esc(q)}</div><div class="ibx-cpa">${esc(r.answer).replace(/\n/g, "<br>")}</div><div class="row-flex" style="gap:6px"><button class="btn btn-primary btn-sm" data-watch>${icon("bell", 12)} Create alert</button><button class="btn btn-secondary btn-sm" data-mtab="watch">Show bounces</button></div>`; }
    catch (e) { out.innerHTML = ""; errToast(e); }
  };
  const watchModal = async () => {
    const { bounce_watch: w } = await api("GET", "/insights/settings");
    formModal({ title: "Bounce watch", desc: "Get an email when the bounce rate over the last 24 hours passes your limit. Checked every hour, at most one email a day.",
      fields: [{ name: "threshold", label: "Alert when bounces pass (%)", value: String(+(w.threshold * 100).toFixed(2)) }, { name: "to", label: "Send to", value: (w.to || []).join(", "), placeholder: "Team admins", optional: true }],
      submit: w.enabled ? "Save" : "Turn on", validate: (v) => +v.threshold > 0 && +v.threshold < 100,
      async onSubmit(v) { await api("PUT", "/insights/settings", { bounce_watch: { enabled: true, threshold: +v.threshold / 100, to: v.to } }); toast("Bounce watch is on"); if (f.tab === "watch") draw(); } });
  };
  on(root, "click", "[data-mtab]", (_e, b) => { f.tab = b.dataset.mtab; draw(); });
  on(root, "click", "[data-go]", (_e, tr) => ctx.navigate(tr.dataset.go));
  on(root, "click", "[data-ask]", () => { root.querySelector("[data-copilot]").hidden = false; (root.querySelector("[data-mq-in]") as HTMLElement).focus(); });
  on(root, "click", "[data-close-copilot]", () => { root.querySelector("[data-copilot]").hidden = true; });
  on(root, "click", "[data-mq]", (_e, b) => askAi(b.dataset.mq));
  on(root, "click", "[data-mq-go]", () => { const i = root.querySelector("[data-mq-in]") as HTMLTextAreaElement; askAi(i.value); i.value = ""; });
  on(root, "click", "[data-watch]", () => watchModal());
  on(root, "click", "[data-export]", async () => {
    const D = cache || await data();
    const keys = ["sent", "delivered", "opened", "clicked", "bounced", "complained"];
    download(`delivrie-metrics-${new Date().toISOString().slice(0, 10)}.csv`, csv([["day", ...keys], ...D.dates.map((d, i) => [dayKey(d), ...keys.map((k) => D.series(k)[i])])]));
  });
  bindSelects(root, (k, v) => { f[k] = v; cache = null; draw(); });
  await draw();
}

const METHOD_C = { GET: "blue", POST: "green", PATCH: "yellow", PUT: "yellow", DELETE: "red" };
const codeBadge = (s) => badge(String(s), s >= 500 ? "red" : s >= 400 ? "orange" : "green");
export async function logs(ctx) {
  ctx.crumb("list", "Logs");
  const root = ctx.root;
  const f = { status: ctx.query.status || "", method: ctx.query.method || "", key: ctx.query.key || "", q: ctx.query.q || "", page: +ctx.query.page || 1 };
  const { data: keys } = await sb.from("api_keys").select("id,name").eq("team_id", T());
  const keyName = Object.fromEntries((keys || []).map((k) => [k.id, k.name]));
  root.innerHTML = `<div class="page wide"><div class="page-head"><h1>Logs</h1></div>
    <div class="filters"><div class="input-wrap search"><span class="lead">${icon("search", 13)}</span><input class="input" data-q placeholder="Search endpoint" value="${esc(f.q)}"></div>
      <div style="width:140px">${selectHtml("status", [{ value: "", label: "All statuses" }, { value: "2", label: "2xx success" }, { value: "4", label: "4xx client error" }, { value: "5", label: "5xx server error" }], f.status)}</div>
      <div style="width:130px">${selectHtml("method", [{ value: "", label: "All methods" }, ...["GET", "POST", "PATCH", "DELETE"].map((m) => ({ value: m, label: m }))], f.method)}</div>
      <div style="width:170px">${selectHtml("key", [{ value: "", label: "All sources" }, ...(keys || []).map((k) => ({ value: k.id, label: k.name }))], f.key)}</div></div><div data-body></div></div>`;
  const body = root.querySelector("[data-body]");
  async function load() {
    history.replaceState({}, "", "/logs" + (() => { const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === "page" && v === 1))); return p.toString() ? "?" + p : ""; })());
    body.innerHTML = `<div class="table-wrap"><table class="t"><tbody>${skeletonRows(5, 8)}</tbody></table></div>`;
    let q = sb.from("request_logs").select("id,endpoint,method,status,user_agent,api_key_id,created_at", { count: "exact" }).eq("team_id", T()).order("created_at", { ascending: false });
    if (f.status) q = q.gte("status", +f.status * 100).lt("status", +f.status * 100 + 100);
    if (f.method) q = q.eq("method", f.method);
    if (f.key) q = q.eq("api_key_id", f.key);
    if (f.q) q = q.ilike("endpoint", `%${f.q.replace(/[%,]/g, "")}%`);
    const { data, count, error } = await q.range((f.page - 1) * 25, f.page * 25 - 1);
    if (error) throw error;
    if (!count) { body.innerHTML = emptyState({ icon: "list", title: f.q || f.status || f.method || f.key ? "No logs match" : "No API requests yet", desc: "Every API request your team makes is logged here for 30 days, with the request and response bodies." }); return; }
    body.innerHTML = `<div class="table-wrap"><table class="t"><thead><tr><th>Endpoint</th><th>Status</th><th>Method</th><th>Source</th><th class="r">Created</th></tr></thead><tbody>${data.map((l) => `<tr class="clickable" data-id="${l.id}"><td class="mono" style="font-size:calc(12.5px + var(--fs-up, 0px))">${esc(l.endpoint)}</td><td>${codeBadge(l.status)}</td><td>${badge(l.method, METHOD_C[l.method] || "gray")}</td><td class="muted ellipsis" style="max-width:200px">${esc(l.api_key_id ? keyName[l.api_key_id] || "Deleted key" : l.user_agent || "Dashboard")}</td><td class="r muted" title="${esc(fmtDateTime(l.created_at, true))}">${ago(l.created_at)}</td></tr>`).join("")}</tbody></table></div>${pager(f.page, count, 25, "request")}`;
  }
  root.querySelector("[data-q]").addEventListener("input", debounce((e) => { f.q = e.target.value.trim(); f.page = 1; load(); }, 300));
  bindSelects(root, (k, v) => { f[k] = v; f.page = 1; load(); });
  on(root, "click", "[data-page]", (_e, b) => { f.page = +b.dataset.page; load(); });
  on(root, "click", "tr[data-id]", (_e, tr) => ctx.navigate(`/logs/${tr.dataset.id}`));
  await load();
}

export async function log(ctx) {
  const { data: l } = await sb.from("request_logs").select("*").eq("id", ctx.params.id).maybeSingle();
  if (!l) { toast("Log not found", "err"); return ctx.navigate("/logs", { replace: true }); }
  ctx.crumb("list", `${l.method} ${l.endpoint}`, ["Logs", "/logs"]);
  let keyName = "Dashboard";
  if (l.api_key_id) { const { data: k } = await sb.from("api_keys").select("name").eq("id", l.api_key_id).maybeSingle(); keyName = k?.name || "Deleted key"; }
  const json = (o) => o == null ? `<p class="dim">No body</p>` : codeBlock(JSON.stringify(o, null, 2), { lang: "json" });
  const emailId = l.response_body?.id && /^\/emails/.test(l.endpoint) ? l.response_body.id : null;
  ctx.root.innerHTML = `<div class="page wide"><div class="page-head"><div class="row-flex">${badge(l.method, METHOD_C[l.method] || "gray")}<h1 class="mono" style="font-size:18px">${esc(l.endpoint)}</h1></div>${emailId ? `<div class="actions"><a class="btn btn-secondary" href="/emails/${esc(emailId)}">${icon("mail", 13)} View email</a></div>` : ""}</div>
    <div class="facts" style="grid-template-columns:repeat(4,1fr)"><div><div class="k">Status</div><div class="v">${codeBadge(l.status)}</div></div><div><div class="k">Created</div><div class="v">${fmtDateTime(l.created_at, true)}</div></div><div><div class="k">Source</div><div class="v">${esc(keyName)}</div></div><div><div class="k">User agent</div><div class="v ellipsis" title="${esc(l.user_agent || "")}">${esc(l.user_agent || "—")}</div></div></div>
    <h3 class="section-title">Request body</h3>${json(l.request_body)}<h3 class="section-title">Response body</h3>${json(l.response_body)}</div>`;
}
