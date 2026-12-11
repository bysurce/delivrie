// Delivrie website behaviour (pages built by tools/build_web.py): copy buttons, the coding-agent pickers, tabs, the nav
// menus and mobile sheet, the pricing period switch and the Talk to sales dialog.
// Plain script (no modules), loaded with defer on every website page and on the docs (app.html). Everything is
// delegated from the document, so markup the docs app renders later works without setting anything up again.
(function () {
    if (window.__dlvWeb)
        return;
    window.__dlvWeb = true;
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
    const closest = (e, s) => e.target?.closest?.(s) || null;
    const store = {
        get(k) { try {
            return localStorage.getItem(k);
        }
        catch {
            return null;
        } },
        set(k, v) { try {
            localStorage.setItem(k, v);
        }
        catch { /* private mode */ } },
    };
    const on = (type, fn) => document.addEventListener(type, fn);
    // ---------------------------------------------------------------- signed in already: sign-up links lead to the dashboard
    const signedIn = (() => { try {
        const a = JSON.parse(localStorage.getItem("sb-hnjejflinvaoxbduxeiu-auth-token") || "null");
        return !!(a && (a.refresh_token || a.currentSession));
    }
    catch {
        return false;
    } })();
    if (signedIn && !window.DLV_V) {
        document.documentElement.dataset.auth = "in";
        $$('a[href^="/signup"]').forEach((a) => {
            const h = a.getAttribute("href"), m = /[?&]plan=([a-z]+)/.exec(h);
            if (m) {
                a.href = `/billing?upgrade=${m[1]}${/interval=yearly/.test(h) ? "&interval=yearly" : ""}`;
                if (a.dataset.hrefM) {
                    a.dataset.hrefM = `/billing?upgrade=${m[1]}`;
                    a.dataset.hrefY = `/billing?upgrade=${m[1]}&interval=yearly`;
                }
                return;
            }
            a.href = "/emails";
            if (a.closest(".w-nav-r, .w-sheet .acts"))
                a.textContent = "Dashboard";
        });
        $$('.w-nav-r a[href="/login"], .w-sheet a[href="/login"]').forEach((a) => { a.hidden = true; });
    }
    // ---------------------------------------------------------------- nav: fixed on scroll, glassy once the page has moved
    const bar = $(".w-nav-bar");
    if (bar) {
        const sync = () => bar.classList.toggle("scrolled", scrollY > 4);
        sync();
        addEventListener("scroll", sync, { passive: true });
    }
    // ---------------------------------------------------------------- copy buttons
    on("click", async (e) => {
        const b = closest(e, "[data-copy], [data-copy-pane]");
        if (!b)
            return;
        // A code box's copy button copies whichever tab is open.
        const box = b.hasAttribute("data-copy-pane") ? b.closest(".w-code") : null;
        const pane = box ? box.querySelector("[role=tabpanel]:not([hidden]) pre") || box.querySelector("pre:not([hidden])") : null;
        const text = pane ? pane.innerText : b.dataset.copy || "";
        try {
            await navigator.clipboard.writeText(text);
        }
        catch {
            const t = document.createElement("textarea");
            t.value = text;
            document.body.appendChild(t);
            t.select();
            try {
                document.execCommand("copy");
            }
            catch { /* ignore */ }
            t.remove();
        }
        b.classList.add("done");
        setTimeout(() => b.classList.remove("done"), 1400);
    });
    // ---------------------------------------------------------------- small popover menus (install pill, plugin picker)
    const closePops = (except) => $$(".w-install-menu").forEach((m) => {
        if (m === except || m.hidden)
            return;
        m.hidden = true;
        m.parentElement?.querySelector("[aria-haspopup=menu]")?.setAttribute("aria-expanded", "false");
    });
    // Every install pill follows the same choice, and it's remembered.
    const applyAgent = (agent) => {
        for (const p of $$("[data-install]")) {
            const it = $(`[data-agent="${agent}"]`, p);
            if (!it)
                continue;
            $$("[role=menuitemradio]", p).forEach((x) => x.setAttribute("aria-checked", String(x === it)));
            $("[data-name]", p).textContent = it.dataset.name || "";
            $("[data-cmd]", p).textContent = it.dataset.cmd || "";
            $(".cmd [data-copy]", p).dataset.copy = it.dataset.cmd || "";
        }
    };
    on("click", (e) => {
        const btn = closest(e, "[data-install] .pick, [data-plugin-picker] .sel");
        if (btn) {
            const menu = btn.parentElement.querySelector(".w-install-menu") || btn.closest("[data-install]")?.querySelector(".w-install-menu");
            if (!menu)
                return;
            const open = menu.hidden;
            closePops(menu);
            menu.hidden = !open;
            btn.setAttribute("aria-expanded", String(open));
            return;
        }
        const it = closest(e, ".w-install-menu [role=menuitemradio]");
        if (it) {
            const menu = it.closest(".w-install-menu");
            $$("[role=menuitemradio]", menu).forEach((x) => x.setAttribute("aria-checked", String(x === it)));
            if (it.dataset.agent) {
                applyAgent(it.dataset.agent);
                store.set("dlv_agent", it.dataset.agent);
            }
            const w = it.closest("[data-plugin-picker]");
            if (w && it.dataset.plugin) {
                $("[data-plugin-name]", w).textContent = it.dataset.plugin;
                $$("[data-plugin-pane]", w).forEach((p) => { p.hidden = p.dataset.pluginPane !== it.dataset.plugin; });
            }
            closePops();
            menu.parentElement?.querySelector("[aria-haspopup=menu]")?.focus();
            return;
        }
        if (!closest(e, ".w-install-menu"))
            closePops();
    });
    const saved = store.get("dlv_agent");
    if (saved && saved !== "claude") {
        applyAgent(saved);
        let n = $$("[data-install]").length; // pills the docs app renders later pick up the choice too
        new MutationObserver(() => { const k = $$("[data-install]").length; if (k !== n) {
            n = k;
            applyAgent(saved);
        } }).observe(document.body, { childList: true, subtree: true });
    }
    // ---------------------------------------------------------------- nav menus: open on hover (with a short grace period) or click,
    // close on Escape, an outside click or leaving both the trigger and the panel.
    let openId = "", hideT = 0, openedAt = 0;
    const panel = (id) => document.getElementById(`w-menu-${id}`);
    const closeMenus = () => {
        openId = "";
        $$("[data-menu]").forEach((t) => t.setAttribute("aria-expanded", "false"));
        $$("[data-menu-panel]").forEach((p) => { p.hidden = true; });
    };
    const openMenu = (id) => {
        clearTimeout(hideT);
        if (openId === id)
            return;
        closeMenus();
        openId = id;
        openedAt = Date.now();
        const p = panel(id);
        if (p)
            p.hidden = false;
        $$("[data-menu]").forEach((t) => t.setAttribute("aria-expanded", String(t.dataset.menu === id)));
    };
    const later = () => { clearTimeout(hideT); hideT = window.setTimeout(closeMenus, 160); };
    const hover = matchMedia("(hover: hover) and (pointer: fine)");
    const zone = (el) => el?.closest?.("[data-menu], [data-menu-panel]");
    on("click", (e) => {
        const t = closest(e, "[data-menu]");
        if (t) {
            e.preventDefault();
            const id = t.dataset.menu;
            if (openId === id && Date.now() - openedAt > 400)
                closeMenus();
            else
                openMenu(id);
            return;
        }
        if (openId && !panel(openId)?.contains(e.target))
            closeMenus();
    });
    on("pointerover", (e) => {
        if (!hover.matches || e.pointerType !== "mouse")
            return;
        const z = zone(e.target);
        if (!z)
            return;
        if (z.dataset.menu)
            openMenu(z.dataset.menu);
        else
            clearTimeout(hideT);
    });
    on("pointerout", (e) => {
        if (!hover.matches || e.pointerType !== "mouse" || !openId)
            return;
        const from = zone(e.target), to = zone(e.relatedTarget);
        if (from && from !== to)
            later();
        else if (from && to)
            clearTimeout(hideT);
    });
    on("keydown", (e) => {
        const t = closest(e, "[data-menu]");
        if (t && e.key === "ArrowDown") {
            e.preventDefault();
            openMenu(t.dataset.menu);
            $("a", panel(t.dataset.menu))?.focus();
            return;
        }
        if (e.key === "Escape") {
            if (openId) {
                const tr = $(`[data-menu="${openId}"]`);
                closeMenus();
                tr?.focus();
            }
            const m = $$(".w-install-menu").find((x) => !x.hidden);
            if (m) {
                closePops();
                m.parentElement?.querySelector("[aria-haspopup=menu]")?.focus();
            }
        }
    });
    on("focusout", (e) => {
        if (!openId)
            return;
        const p = panel(openId), to = e.relatedTarget;
        if (p?.contains(e.target) && to && !p.contains(to) && !zone(to))
            closeMenus();
    });
    // ---------------------------------------------------------------- mobile sheet (838:7914)
    const setSheet = (show) => {
        const sheet = document.getElementById("w-sheet"), burger = $(".w-burger");
        if (!sheet)
            return;
        sheet.hidden = !show;
        burger?.setAttribute("aria-expanded", String(show));
        document.documentElement.classList.toggle("w-lock", show);
        if (show)
            $("a,button", sheet)?.focus({ focusVisible: false, preventScroll: true });
        else
            burger?.focus({ focusVisible: false });
    };
    on("click", (e) => {
        if (closest(e, ".w-burger")) {
            setSheet(!!document.getElementById("w-sheet")?.hidden);
            return;
        }
        if (closest(e, "#w-sheet a")) {
            setSheet(false);
            return;
        }
        const g = closest(e, "[data-sheet-group]");
        if (g) {
            const l = document.getElementById(g.getAttribute("aria-controls"));
            if (!l)
                return;
            const show = l.hidden;
            l.hidden = !show;
            g.setAttribute("aria-expanded", String(show));
        }
    });
    on("keydown", (e) => { if (e.key === "Escape" && document.getElementById("w-sheet")?.hidden === false)
        setSheet(false); });
    // ---------------------------------------------------------------- pricing: Monthly / Yearly
    const setPeriod = (y) => {
        $$("[data-billing] [data-period]").forEach((b) => b.setAttribute("aria-checked", String((b.dataset.period === "y") === y)));
        $$("[data-m][data-y]").forEach((el) => { el.textContent = (y ? el.dataset.y : el.dataset.m) || ""; });
        $$("[data-href-m]").forEach((a) => { a.href = (y ? a.dataset.hrefY : a.dataset.hrefM) || a.href; });
        try {
            history.replaceState(null, "", y ? "#yearly" : location.pathname + location.search);
        }
        catch { /* ignore */ }
    };
    on("click", (e) => { const b = closest(e, "[data-billing] [data-period]"); if (b)
        setPeriod(b.dataset.period === "y"); });
    on("keydown", (e) => {
        if (!closest(e, "[data-billing]") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight"))
            return;
        const y = e.key === "ArrowRight";
        setPeriod(y);
        $(`[data-billing] [data-period="${y ? "y" : "m"}"]`)?.focus();
    });
    if (/yearly/.test(location.hash) && $("[data-billing]"))
        setPeriod(true);
    // ---------------------------------------------------------------- pricing: Plans / Compare with Resend, Brevo, AgentMail
    const setView = (v, focus = false) => {
        if (!$("[data-views]"))
            return;
        $$("[data-views] [data-view]").forEach((b) => {
            const on = b.dataset.view === v;
            b.setAttribute("aria-selected", String(on));
            b.tabIndex = on ? 0 : -1;
            if (on && focus)
                b.focus();
        });
        $$("[data-view-panel]").forEach((p) => { p.hidden = p.dataset.viewPanel !== v; });
        $("[data-billing]")?.toggleAttribute("hidden", v === "vs"); // billing period only matters for plans
        // The address reads /compare while the comparison is showing (reloading it opens the full compare page), and
        // /pricing for the plans. Old #vs links still open this view.
        try {
            history.replaceState(null, "", (v === "vs" ? "/compare" : "/pricing") + location.search);
        }
        catch { /* ignore */ }
    };
    on("click", (e) => { const b = closest(e, "[data-views] [data-view]"); if (b)
        setView(b.dataset.view || "plans"); });
    on("keydown", (e) => {
        if (!closest(e, "[data-views]") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight"))
            return;
        setView(e.key === "ArrowRight" ? "vs" : "plans", true);
    });
    if (/^#(vs|versus|competitors)$/.test(location.hash) && $("[data-views]"))
        setView("vs");
    // ---------------------------------------------------------------- pricing: emails a month slider (1054:320)
    // Moves the highlight (and the yellow button) to the plan that includes that many emails.
    const vol = $("[data-volume]");
    if (vol) {
        const stops = JSON.parse(vol.dataset.volume || "[]");
        const input = $("input[type=range]", vol), out = $("[data-vol-out]", vol);
        const sync = () => {
            const i = +input.value, s = stops[i];
            if (!s)
                return;
            out.textContent = s.label;
            input.setAttribute("aria-valuetext", s.label);
            input.style.setProperty("--fill", `${(i / (stops.length - 1)) * 100}%`);
            $$("[data-tick]", vol).forEach((t) => t.classList.toggle("on", +t.dataset.tick === i));
            $$("[data-plan]").forEach((c) => {
                const on = c.dataset.plan === s.plan;
                c.classList.toggle("rec", on);
                const b = $(".w-btn", c);
                b?.classList.toggle("primary", on);
                b?.classList.toggle("secondary", !on);
            });
            $(".pr-ent")?.classList.toggle("rec", s.plan === "enterprise");
        };
        input.addEventListener("input", sync);
    }
    // ---------------------------------------------------------------- Talk to sales dialog (748:380, 748:528)
    on("click", (e) => {
        const a = closest(e, "[data-sales]");
        const dlg = document.getElementById("w-sales");
        if (!a || !dlg || typeof dlg.showModal !== "function" || e.metaKey || e.ctrlKey)
            return;
        e.preventDefault();
        closeMenus();
        setSheet(false);
        const form = $("[data-sales-form]", dlg);
        form.hidden = false;
        $(".done", dlg).hidden = true;
        $(".err", form).hidden = true;
        dlg.showModal();
        $("input[name=name]", form)?.focus();
    });
    on("click", (e) => {
        const dlg = closest(e, "dialog.w-dlg");
        if (!dlg)
            return;
        if (e.target === dlg || closest(e, "[data-close]"))
            dlg.close(); // backdrop or close button
    });
    on("submit", async (e) => {
        const form = closest(e, "[data-sales-form]");
        if (!form)
            return;
        e.preventDefault();
        const dlg = form.closest("dialog, .w-dlg"), done = $(".done", dlg), err = $(".err", form);
        const fd = new FormData(form), name = String(fd.get("name") || "").trim(), email = String(fd.get("email") || "").trim();
        if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            err.textContent = "Please add your name and work email.";
            err.hidden = false;
            return;
        }
        const btn = $("button[type=submit]", form), label = btn.dataset.label || "Send";
        btn.disabled = true;
        btn.textContent = "Sending…";
        try {
            const r = await fetch("https://delivrie.io/api/public/sales-lead", { method: "POST", headers: { "content-type": "application/json" },
                body: JSON.stringify({ name, email, company: fd.get("company") || undefined, country: fd.get("country") || undefined, volume: fd.get("volume"), message: fd.get("message"), website: fd.get("website") }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok)
                throw new Error(j.error || "Couldn't send your message. Email sales@delivrie.io.");
            $("[data-thanks]", done).textContent = `Thanks, ${name.split(/\s+/)[0]}`;
            $("[data-thanks-line]", done).textContent = `We’ll email ${email} within one working day. Meanwhile, you can start free and upgrade later.`;
            form.reset();
            form.hidden = true;
            done.hidden = false;
            $(".w-btn", done)?.focus();
        }
        catch (x) {
            err.textContent = x.message;
            err.hidden = false;
        }
        finally {
            btn.disabled = false;
            btn.textContent = label;
        }
    });
    // ---------------------------------------------------------------- compare tables: "Explain" rows
    on("click", (e) => {
        const b = closest(e, "[data-explain]");
        if (!b)
            return;
        const row = document.getElementById(b.getAttribute("aria-controls") || "");
        if (!row)
            return;
        const open = row.hidden;
        row.hidden = !open;
        b.setAttribute("aria-expanded", String(open));
    });
    // ---------------------------------------------------------------- status page (/status), from /api/public/status
    const stRoot = $(".w-status[data-status]");
    if (stRoot && window.fetch) {
        const LABEL = { operational: "Operational", degraded: "Degraded", down: "Outage" };
        const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
        const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
        const when = (iso) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        const dur = (a, b) => { const m = Math.max(1, Math.round((new Date(b || Date.now()).getTime() - new Date(a).getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
        const banner = $("#st-banner");
        const render = (s) => {
            const overall = s.status === "operational" ? "ok" : s.status === "degraded" ? "warn" : "bad";
            banner.className = `banner ${overall}`;
            $("b", banner).textContent = overall === "ok" ? "All systems operational" : overall === "warn" ? "Some systems are degraded" : "We’re having a service disruption";
            $("#st-time").textContent = `${s.checked_at ? `Last checked ${ago(s.checked_at)}` : "Waiting for the first check"} · refreshes every minute`;
            const comps = s.components || [], incs = s.incidents || [];
            const ups = comps.map((c) => c.uptime_90d).filter((u) => u != null);
            const avg = ups.length ? ups.reduce((a, b) => a + b, 0) / ups.length : null;
            const api = comps.find((c) => c.id === "api");
            $("#st-stats").innerHTML = [
                ["Uptime, last 90 days", avg == null ? "—" : `${(Math.floor(avg * 100) / 100).toFixed(2)}%`],
                ["API response time", api && api.latency_ms != null ? `${api.latency_ms} ms` : "—"],
                ["Components monitored", comps.length || "—"],
                ["Open incidents", incs.filter((i) => !i.resolved_at).length],
            ].map(([k, v]) => `<div class="s"><span>${k}</span><b>${v}</b></div>`).join("");
            const today = new Date();
            today.setUTCHours(0, 0, 0, 0);
            $("#st-list").innerHTML = comps.map((c) => {
                const byDay = {};
                (c.days || []).forEach((d) => { byDay[String(d.day).slice(0, 10)] = d; });
                let bars = "";
                for (let i = 89; i >= 0; i--) {
                    const d = new Date(today.getTime() - i * 86400000), v = byDay[d.toISOString().slice(0, 10)];
                    const cls = !v ? "none" : v.worst === "operational" ? "ok" : v.worst;
                    const tip = `${d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}: ${v ? `${v.uptime}% uptime${v.worst !== "operational" ? `, ${(LABEL[v.worst] || "").toLowerCase()} at times` : ""}` : "no data"}`;
                    bars += `<i class="b ${cls}" title="${esc(tip)}"></i>`;
                }
                return `<div class="row"><div class="top"><div class="nm"><b>${esc(c.name)}</b><span>${esc(c.about)}</span></div><span class="pill ${esc(c.state)}">${LABEL[c.state] || "No data"}</span></div>`
                    + (c.detail ? `<p class="detail">${esc(c.detail)}</p>` : "")
                    + `<div class="bars" aria-label="Daily status for the last 90 days">${bars}</div>`
                    + `<div class="axis"><span>90 days ago</span><span>${c.uptime_90d == null ? "No data yet" : `${c.uptime_90d.toFixed(2)}% uptime`}</span><span>Today</span></div></div>`;
            }).join("") || '<div class="row"><span class="dim">No checks yet. The first one runs within five minutes.</span></div>';
            $("#st-inc").innerHTML = incs.length ? incs.map((i) => `<div class="i"><span class="pill ${esc(i.severity)}">${i.resolved_at ? "Resolved" : LABEL[i.severity]}</span><div><b>${esc(i.component_name)}${i.detail ? `: ${esc(i.detail)}` : ""}</b>`
                + `<span class="dim">${when(i.started_at)}${i.resolved_at ? ` · lasted ${dur(i.started_at, i.resolved_at)}` : ` · ongoing for ${dur(i.started_at)}`}</span></div></div>`).join("")
                : '<p class="dim">No incidents in the last 90 days.</p>';
        };
        const load = () => fetch("https://delivrie.io/api/public/status", { cache: "no-store" }).then((r) => r.json()).then(render).catch(() => {
            banner.className = "banner warn";
            $("b", banner).textContent = "We couldn’t load the status right now";
            $("#st-time").textContent = "Trying again shortly";
        });
        load();
        setInterval(load, 60000);
    }
    // ---------------------------------------------------------------- incident banner + footer status, on every page
    if (window.fetch) {
        const bar = $("[data-incident]");
        const foot = $("a.status[data-status]");
        if (bar || foot) {
            fetch("https://delivrie.io/api/public/status", { cache: "no-store" }).then((r) => r.json()).then((s) => {
                const sending = (s.components || []).find((c) => c.id === "sending");
                const sendingDown = !!sending && sending.state === "down";
                const disrupted = !!s.status && s.status !== "operational";
                if (foot)
                    foot.textContent = s.status === "operational" ? "All systems normal" : s.status === "degraded" ? "Some systems degraded" : "Service disruption";
                if (bar && (sendingDown || disrupted)) {
                    const t = bar.querySelector("[data-incident-text]");
                    if (t)
                        t.textContent = sendingDown ? "Email sending is temporarily unavailable — we’re working to restore it." : "We’re currently having a service disruption.";
                    bar.hidden = false;
                }
            }).catch(() => { });
        }
    }
    // ---------------------------------------------------------------- customers: filter chips
    on("click", (e) => {
        const c = closest(e, "[data-filter]");
        if (!c)
            return;
        const k = c.dataset.filter, wrap = c.closest("section");
        $$("[data-filter]", wrap).forEach((x) => { const sel = x === c; x.classList.toggle("on", sel); x.setAttribute("aria-pressed", String(sel)); });
        $$("[data-kind]", wrap).forEach((x) => { x.hidden = k !== "all" && x.dataset.kind !== k; });
    });
    // ---------------------------------------------------------------- changelog: older entries
    on("click", (e) => {
        const b = closest(e, "[data-more-updates]");
        if (!b)
            return;
        const first = $("[data-older][hidden]");
        $$("[data-older]").forEach((x) => { x.hidden = false; });
        b.remove();
        first?.querySelector("h2")?.setAttribute("tabindex", "-1");
        first?.querySelector("h2")?.focus();
    });
    // ---------------------------------------------------------------- legal pages: highlight the section in view
    const toc = $$(".w-legal .toc nav a");
    if (toc.length && "IntersectionObserver" in window) {
        const io = new IntersectionObserver((es) => {
            for (const en of es)
                if (en.isIntersecting)
                    toc.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + en.target.id));
        }, { rootMargin: "0px 0px -70% 0px" });
        $$(".w-legal section[id]").forEach((s) => io.observe(s));
    }
    // ---------------------------------------------------------------- tabs (hero product tabs, code boxes)
    const selectTab = (t) => {
        const list = t.closest("[role=tablist]");
        $$("[role=tab]", list).forEach((x) => {
            const sel = x === t;
            x.classList.toggle("on", sel);
            x.setAttribute("aria-selected", String(sel));
            x.tabIndex = sel ? 0 : -1;
            const id = x.getAttribute("aria-controls");
            if (id) {
                const p = document.getElementById(id);
                if (p)
                    p.hidden = !sel;
            }
        });
    };
    on("click", (e) => { const t = closest(e, ".w-site [role=tab], .w-docs [role=tab]"); if (t && t.closest("[role=tablist]"))
        selectTab(t); });
    on("keydown", (e) => {
        const t = closest(e, ".w-site [role=tab], .w-docs [role=tab]");
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!t || !d)
            return;
        const tabs = $$("[role=tab]", t.closest("[role=tablist]")), i = tabs.indexOf(t);
        e.preventDefault();
        const n = tabs[(i + d + tabs.length) % tabs.length];
        selectTab(n);
        n.focus();
    });
    $$("[role=tablist] [role=tab]").forEach((t) => { t.tabIndex = t.classList.contains("on") ? 0 : -1; });
    // ---------------------------------------------------------------- What's new (834:4304) for returning visitors
    // Shown once per release, only to people who have been here before (or are signed in). Under 480px it's a slim
    // banner instead of a dialog. "Maybe later" leaves a short toast (834:5569) pointing at the Changelog.
    const RELEASE = "agents-2026-12";
    const seenBefore = !!store.get("dlv_seen") || (() => { try {
        return Object.keys(localStorage).some((k) => /-auth-token$/.test(k));
    }
    catch {
        return false;
    } })();
    store.set("dlv_seen", "1");
    const toastNew = () => {
        const t = document.createElement("div");
        t.className = "w-wn-toast";
        t.setAttribute("role", "status");
        t.innerHTML = `<svg class="w-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3L13.8 9.2L20 11L13.8 12.8L12 19L10.2 12.8L4 11L10.2 9.2L12 3Z"/></svg><span>See what’s new any time in the Changelog</span><a href="/changelog">Open</a>`;
        document.body.appendChild(t);
        setTimeout(() => t.classList.add("out"), 5200);
        setTimeout(() => t.remove(), 5600);
    };
    const showWhatsNew = () => {
        const tpl = document.getElementById("w-whatsnew");
        if (!tpl)
            return;
        store.set("dlv_whatsnew", RELEASE);
        const node = tpl.content.firstElementChild.cloneNode(true);
        const slim = matchMedia("(max-width: 480px)").matches;
        if (slim)
            node.classList.add("slim");
        document.body.appendChild(node);
        const card = $(".card", node), before = document.activeElement;
        const close = (later) => { node.remove(); document.removeEventListener("keydown", key, true); before?.focus?.(); if (later)
            toastNew(); };
        const key = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                close(true);
                return;
            }
            if (e.key !== "Tab" || slim)
                return; // focus stays inside the dialog
            const f = $$("a[href], button", card), first = f[0], last = f[f.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            }
            else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", key, true);
        node.addEventListener("click", (e) => {
            if (e.target === node || closest(e, "[data-wn-later]") || closest(e, "[data-wn-close]"))
                close(!!closest(e, "[data-wn-later]") || e.target === node);
        });
        if (!slim)
            $("[data-wn-go]", card)?.focus();
    };
    if (seenBefore && store.get("dlv_whatsnew") !== RELEASE && !/^\/(login|signup)/.test(location.pathname))
        setTimeout(showWhatsNew, 1200);
    // ---------------------------------------------------------------- support chat launcher (837:5476): "Chat with us" opens the support
    // chat (/app/js/lib/chat.js, the same widget as the dashboard), which loads on the first click.
    (function chat() {
        if (window.__dlvSupport || window.DLV_V)
            return; // the dashboard and docs app have their own
        window.__dlvSupport = 1;
        const INBOX = '<svg class="w-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13H8L9.5 15.5H14.5L16 13H21"/><path d="M5.5 5.5H18.5L21 13V18.5H3V13L5.5 5.5Z"/></svg>';
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "https://delivrie.io/app/css/chat.css";
        document.head.appendChild(css);
        document.documentElement.classList.add("sc-site");
        const root = document.createElement("div");
        root.className = "sc site";
        root.innerHTML = `<button class="sc-tab w-chat-tab" aria-label="Chat with us" aria-expanded="false"><span class="sc-tab-av">${INBOX}</span><span class="lbl">Chat with us</span></button>`;
        const tab = root.querySelector(".sc-tab");
        let loading = null, want = false;
        const shell = (show) => {
            let p = root.querySelector(".sc-shell");
            if (show && !p) {
                p = document.createElement("section");
                p.className = "sc-panel v-home sc-shell";
                p.setAttribute("aria-label", "Delivrie support");
                p.setAttribute("aria-busy", "true");
                p.innerHTML = '<header class="sc-hero"><div class="sc-hero-top"><div class="sc-brand"><b>Delivrie support</b></div><div class="sc-acts"><button class="sc-ib" aria-label="Close">×</button></div></div><h2></h2></header><div class="sc-scroll"><div class="sc-skel"></div><div class="sc-skel"></div></div>';
                p.querySelector("button").addEventListener("click", () => { want = false; shell(false); });
                root.insertBefore(p, tab);
            }
            else if (!show && p)
                p.remove();
            root.classList.toggle("on", show);
            document.documentElement.classList.toggle("sc-open", show);
            tab.setAttribute("aria-expanded", String(show));
        };
        const load = (open) => {
            if (open) {
                want = !want || open === "force";
                shell(want);
            }
            if (loading)
                return;
            loading = import("https://delivrie.io/app/js/lib/chat.js").then((m) => m.mountSite({ root, open: want }));
            loading.catch(() => { loading = null; const w = want; shell(false); want = false; if (w)
                location.href = "mailto:support@delivrie.io"; });
        };
        tab.addEventListener("click", () => load(true));
        const start = () => {
            document.body.appendChild(root);
            if (/[?&]support=/.test(location.search))
                load("force");
            else if (store.get("dlv_support_active"))
                (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => load(false));
        };
        if (document.body)
            start();
        else
            document.addEventListener("DOMContentLoaded", start);
    })();
    // ---------------------------------------------------------------- motion
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Hero (landing): the last word types itself through agents → team → customers → business.
    $$(".w-rot[data-words]").forEach((el) => {
        const words = el.dataset.words.split(",");
        let i = 0;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        (async () => {
            for (;;) {
                await wait(2400);
                const next = words[(i + 1) % words.length];
                if (still) {
                    el.textContent = next;
                    i++;
                    continue;
                }
                for (let n = el.textContent.length; n > 0; n--) {
                    el.textContent = el.textContent.slice(0, -1);
                    await wait(45);
                }
                await wait(180);
                for (const ch of next) {
                    el.textContent += ch;
                    await wait(85);
                }
                i++;
            }
        })();
    });
    // Only the home page hero headline ends in a blinking caret. Any other heading that ends in "_" just loses it.
    $$(".w-site h1, .w-site h2, .w-site h3").forEach((h) => {
        const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        let last = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode())
            if ((n.nodeValue || "").trim())
                last = n;
        if (!last || !/_\s*$/.test(last.nodeValue))
            return;
        last.nodeValue = last.nodeValue.replace(/_\s*$/, "");
        if (!h.closest(".w-hero"))
            return;
        const c = document.createElement("span");
        c.className = "w-caret";
        c.textContent = "_";
        c.setAttribute("aria-hidden", "true");
        last.parentNode.insertBefore(c, last.nextSibling);
    });
    if (!calm && "IntersectionObserver" in window) {
        // Sections rise in as they scroll into view; siblings follow each other by a beat.
        const sel = [".w-works .w-eyebrow", ".w-works .row", ".w-sec > h2", ".w-sec > .head", ".w-sec > .top", ".w-sec > .l", ".w-sec > .w-sub", ".w-sec > .w-link",
            ".w-skill", ".w-skills .prompts", ".w-deliv .card", ".w-guard .card", ".w-guard .st", ".w-stack .c", ".w-teams .frame", ".w-cards .c", ".w-askills .w-skill",
            ".w-term", ".w-code", ".w-mailprev", ".w-nums .s", ".w-plan", ".w-ent", ".w-compare table", ".w-faq .l", ".w-faq details", ".w-feat-story .story",
            ".w-stories .chips", ".w-stories .c", ".w-entries .e", ".w-lhub .c", ".w-lhub .ask", ".w-legal .art > *", ".w-cta h2", ".w-cta .logos", ".w-cta .l", ".w-cta .r",
            ".w-mtrust > *", ".w-mcta > *", ".w-foot .cols > *", ".w-blk > .hd", ".w-split .r", ".w-ask", ".w-lcards .c", ".w-assets .a", ".w-swatches .sw", ".w-type .c",
            ".w-dodont .c", ".w-vs", ".w-better .c", ".w-pick", ".w-switch > *", ".w-blog .feat", ".w-post > *", ".w-status > *"].join(",");
        const els = $$(sel).filter((el) => el.getBoundingClientRect().top > innerHeight * 0.9);
        const seen = new Map();
        els.forEach((el) => { const k = seen.get(el.parentElement) || 0; seen.set(el.parentElement, k + 1); el.style.setProperty("--d", `${Math.min(k, 6) * 70}ms`); el.classList.add("w-rv"); });
        const io = new IntersectionObserver((es) => es.forEach((e) => {
            if (!e.isIntersecting)
                return;
            e.target.classList.add("in");
            io.unobserve(e.target);
            if (e.target.classList.contains("w-term"))
                playTerm(e.target);
        }), { rootMargin: "0px 0px -8% 0px" });
        els.forEach((el) => io.observe(el));
        // The terminal types itself out, line by line.
        const playTerm = (t) => {
            t.classList.add("play");
            $$(".ln, .tool", t).forEach((x, i) => { x.style.animationDelay = `${0.25 + i * 0.45}s`; });
        };
        $$(".w-term").forEach((t) => { if (!t.classList.contains("w-rv"))
            playTerm(t); });
    }
    // The hero's email list is live: every few seconds a new email arrives at the top.
    const rows = $(".w-shot .rows");
    if (rows && !calm) {
        const NEW = [["maya@lumen.dev", "Your sign-in code is 482 913", "auth", "Delivered", "green"], ["olu@paystack.co", "Invoice INV-0043 is ready", "billing", "Opened", "green"],
            ["sam@quill.app", "Welcome to Haven", "onboarding", "Delivered", "green"], ["ines@atlas.io", "Reset your password", "auth", "Clicked", "green"],
            ["1,204 recipients", "December product updates", "broadcast", "Held", "amber"], ["kai@orbit.so", "Your order KR-20947 is confirmed", "order", "Delivered", "green"]];
        let i = 0;
        const tick = () => {
            if (document.hidden || rows.getBoundingClientRect().bottom < 0)
                return;
            const [to, subj, tag, st, c] = NEW[i++ % NEW.length];
            const first = rows.firstElementChild;
            if (!first)
                return;
            const r = first.cloneNode(true);
            r.classList.add("new");
            r.style.animationDelay = "0s";
            $(".to", r).textContent = to;
            $(".subj", r).textContent = subj;
            $(".tag", r).lastChild.textContent = tag;
            $(".when", r).textContent = "just now";
            const s = $(".st", r);
            s.textContent = st;
            s.className = `st ${c}`;
            rows.insertBefore(r, first);
            $$(".when", rows).slice(1).forEach((w) => { if (w.textContent === "just now")
                w.textContent = "1 min ago"; });
            rows.lastElementChild?.remove();
        };
        setInterval(tick, 3800);
    }
})();
// "Print or save as PDF" on the legal pages (no inline onclick: the Content-Security-Policy forbids it).
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-print]"))
    print(); });
// "Talk to a human" in the Still wondering section opens the chat when it's on the page (the link goes to Contact otherwise).
document.addEventListener("click", (e) => {
    const a = e.target?.closest?.("[data-chat-human]");
    const tab = document.querySelector(".w-chat-tab");
    if (a && tab) {
        e.preventDefault();
        tab.click();
    }
});
