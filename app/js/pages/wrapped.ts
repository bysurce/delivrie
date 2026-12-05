// Delivrie Wrapped (delivrie.io/wrapped): a developer's year on GitHub as a story, with a share page and card.
// Sign in with GitHub → the browser hands the GitHub token from that sign-in to /public/wrapped once → the story.
import { sb } from "../lib/sb.js";
import { esc, icon, toast, errToast } from "../lib/ui.js";
import { rememberNext } from "../lib/intent.js";

const API = "/api/public/wrapped";
const YEAR = 2026;
const LOGO_D = "M0 90.85L37 16.85H74C93.626 16.85 112.448 24.6464 126.326 38.5241C140.204 52.4018 148 71.224 148 90.85C148 110.476 140.204 129.298 126.326 143.176C112.448 157.054 93.626 164.85 74 164.85H0L37 90.85H74L55.5 127.85H74C83.813 127.85 93.2241 123.952 100.163 117.013C107.102 110.074 111 100.663 111 90.85C111 81.037 107.102 71.6259 100.163 64.687C93.2241 57.7482 83.813 53.85 74 53.85H55.5L37 90.85H0Z";
const MARK = `<svg viewBox="-6 10.85 160 160" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="${LOGO_D}"/></svg>`;
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const dayName = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const hourName = (h) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
const ticketKey = (login) => `dlv_wrapped_${YEAR}_${String(login).toLowerCase()}`;
const ownTicket = (login) => { try { return localStorage.getItem(ticketKey(login)); } catch { return null; } };

async function getJson(url, init?) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `Request failed (${r.status})`), { status: r.status });
  return j;
}

function shell(root, inner, cls = "") {
  document.body.classList.add("wr-body");
  root.innerHTML = `<div class="wr ${cls}"><header class="wr-top"><a href="/wrapped" class="wr-brand">${MARK}<span>Delivrie <b>Wrapped</b></span></a><span class="grow"></span><a class="wr-link" href="/" data-native>delivrie.io</a></header>${inner}</div>`;
  return root.querySelector(".wr");
}

// ------------------------------------------------------------------ landing: /wrapped
export async function landing(ctx) {
  document.title = `Delivrie Wrapped ${YEAR}: your year in code`;
  const go = ctx.query.go === "1";
  const w = shell(ctx.root, `<main class="wr-hero">
    <div class="wr-kicker">${YEAR} · Wrapped</div>
    <h1>Your year in code<span class="wr-cur">_</span></h1>
    <p>Streaks, late nights, top languages, and how much you built with AI agents. Your ${YEAR} on GitHub, as a story you can share.</p>
    <div class="wr-cta" data-cta><button class="wr-btn" data-gh>${ghIcon()} Make mine with GitHub</button></div>
    <p class="wr-fine">Reads your public GitHub activity only. We never see your code, and we don’t keep your GitHub access.</p>
    <div class="wr-count" data-count></div>
    <div class="wr-peek" aria-hidden="true">${peekCards()}</div>
  </main>`);
  getJson(API).then((r) => { if (r.count >= 25) w.querySelector("[data-count]").textContent = `${fmt(r.count)} developers have made theirs`; }).catch(() => {});
  w.querySelector("[data-gh]").addEventListener("click", () => signIn());
  if (go) await generate(ctx, w);
}

async function signIn() {
  rememberNext("/wrapped?go=1");
  localStorage.setItem("dlv_last_method", "github");
  const { error } = await sb.auth.signInWithOAuth({ provider: "github", options: { redirectTo: `${location.origin}/confirm`, scopes: "read:user" } });
  if (error) errToast(new Error(error.message.includes("not enabled") ? "GitHub sign-in isn’t switched on yet." : error.message));
}

async function generate(ctx, w) {
  history.replaceState({}, "", "/wrapped");
  const { data } = await sb.auth.getSession();
  const token = data.session?.provider_token;
  const cta = w.querySelector("[data-cta]");
  if (!token) {
    // Signed in another way, or the GitHub sign-in has been refreshed since: GitHub needs to be asked once more.
    cta.innerHTML = `<button class="wr-btn" data-gh>${ghIcon()} Continue with GitHub</button>`;
    cta.querySelector("[data-gh]").addEventListener("click", () => signIn());
    return toast("Sign in with GitHub so we can read your year", "info");
  }
  const steps = ["Counting your contributions", "Finding your longest streak", "Working out when you code", "Checking which agents you coded with", "Wrapping it up"];
  cta.innerHTML = `<div class="wr-loading"><span class="wr-spin"></span><span data-step>${steps[0]}…</span></div>`;
  let i = 0; const tick = setInterval(() => { i = Math.min(i + 1, steps.length - 1); const s = cta.querySelector("[data-step]"); if (s) s.textContent = steps[i] + "…"; }, 2600);
  try {
    const r = await getJson(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    try { localStorage.setItem(ticketKey(r.login), r.ticket); } catch { /* private mode: no owner controls */ }
    const { ticket: _t, ...wrapped } = r;
    // Draw the share card now, so the first share already shows it.
    await uploadCard(wrapped, r.ticket).catch((e) => console.warn("card", e));
    clearInterval(tick);
    ctx.navigate(`/wrapped/${r.login}?new=1`);
  } catch (e) {
    clearInterval(tick);
    cta.innerHTML = `<button class="wr-btn" data-gh>${ghIcon()} Try again</button>`;
    cta.querySelector("[data-gh]").addEventListener("click", () => (e.status === 401 ? signIn() : generate(ctx, w)));
    errToast(e);
  }
}

// ------------------------------------------------------------------ the story: /wrapped/:login
export async function story(ctx) {
  const login = ctx.params.login;
  const w = shell(ctx.root, `<main class="wr-stage" data-stage><div class="wr-loading"><span class="wr-spin"></span></div></main>`, "story");
  let d;
  try { d = await getJson(`${API}?u=${encodeURIComponent(login)}`); }
  catch (e) {
    document.title = "Delivrie Wrapped";
    w.querySelector("[data-stage]").innerHTML = `<div class="wr-miss"><h1>@${esc(login)} hasn’t wrapped ${YEAR} yet</h1><p>${e.status === 404 ? "Is it you? Make it in a few seconds." : esc(e.message)}</p><a class="wr-btn" href="/wrapped">${ghIcon()} Make your Wrapped</a></div>`;
    return;
  }
  document.title = `@${d.login}’s ${d.year} in code · Delivrie Wrapped`;
  const mine = !!ownTicket(d.login);
  const slides = buildSlides(d, mine);
  const stage = w.querySelector("[data-stage]");
  stage.innerHTML = `<div class="wr-phone"><div class="wr-bars">${slides.map(() => `<i><b></b></i>`).join("")}</div>
    <div class="wr-slides">${slides.map((s, i) => `<section class="wr-slide ${s.cls || ""}" data-i="${i}" aria-hidden="true">${s.html}</section>`).join("")}</div>
    <button class="wr-nav prev" aria-label="Previous"></button><button class="wr-nav next" aria-label="Next"></button>
    <button class="wr-pause" data-pause aria-label="Pause">${icon("pause", 14)}</button></div>`;
  play(stage, slides, d, mine, ctx);
  if (ctx.query.new) history.replaceState({}, "", `/wrapped/${d.login}`);
}

function heat(cal: number[]) {
  const max = Math.max(1, ...cal);
  const lv = (n) => (n === 0 ? 0 : n < max * 0.15 ? 1 : n < max * 0.35 ? 2 : n < max * 0.6 ? 3 : 4);
  // Jan 1 sits on its weekday row; one column per week.
  const pad = new Date(Date.UTC(YEAR, 0, 1)).getUTCDay();
  const cells = [...Array(pad).fill(-1), ...cal];
  return `<div class="wr-heat">${cells.map((n, i) => `<i class="l${n < 0 ? "x" : lv(n)}" style="--d:${Math.floor(i / 7) * 14}ms"></i>`).join("")}</div>`;
}

function buildSlides(d, mine) {
  const s = d.stats, out: { html: string; cls?: string; ms?: number }[] = [];
  const count = (n, cls = "") => `<span class="wr-num ${cls}" data-count="${Number(n) || 0}">0</span>`;
  out.push({ cls: "intro", html: `<img class="wr-av" src="${esc(d.avatar)}" alt="" crossorigin="anonymous"><div class="wr-k">@${esc(d.login)}</div><h2>${esc(d.name.split(" ")[0])}, this was<br>your ${d.year} in code<span class="wr-cur">_</span></h2><p class="wr-dim">Tap to begin</p>` });
  out.push({ html: `<div class="wr-k">This year you made</div>${count(s.total, "xl")}<div class="wr-u">contributions</div>${heat(d.calendar || [])}<p class="wr-dim">across <b>${fmt(s.activeDays)}</b> active days${s.private ? ` · ${fmt(s.private)} of them private` : ""}</p>` });
  out.push({ html: `<div class="wr-k">That’s</div><div class="wr-grid">${[["Commits", s.commits], ["Pull requests", s.prs], ["Reviews", s.reviews], ["Issues", s.issues]].map(([k, v]) => `<div><div class="wr-gv">${count(v)}</div><div class="wr-gk">${k}</div></div>`).join("")}</div><p class="wr-dim">in <b>${fmt(s.repos)}</b> repositor${s.repos === 1 ? "y" : "ies"}${d.newRepos ? `, including <b>${d.newRepos}</b> you started this year` : ""}.</p>` });
  if (d.firstCommit?.message) out.push({ html: `<div class="wr-k">It started on ${esc(dayName(d.firstCommit.date.slice(0, 10)))}</div><h3>Your first commit of ${d.year}</h3><pre class="wr-commit"><span class="wr-dim">$ git log --reverse | head -1</span>\n${esc(d.firstCommit.message)}</pre><p class="wr-dim">${d.firstCommit.repo ? `in <b>${esc(d.firstCommit.repo)}</b>` : ""}</p>` });
  out.push({ html: `<div class="wr-k">Longest streak</div>${count(s.longestStreak, "xl")}<div class="wr-u">days in a row</div>${s.bestDay?.n ? `<p>Your biggest day was <b>${esc(dayName(s.bestDay.date))}</b>, with <b>${fmt(s.bestDay.n)}</b> contributions.</p>` : ""}<p class="wr-dim">${esc(s.busiestMonth)} was your busiest month. ${esc(s.busiestWeekday)}s were your day.</p>` });
  if (s.sampled >= 10) {
    const max = Math.max(1, ...s.hours);
    const when = s.night >= 25 ? `<b>${s.night}%</b> of your commits landed after 10pm.` : s.early >= 20 ? `<b>${s.early}%</b> of your commits were in before 9am.` : `Mostly in the daytime, like a reasonable person.`;
    out.push({ html: `<div class="wr-k">You code best at</div><div class="wr-num xl">${hourName(s.peakHour)}</div><div class="wr-hours">${s.hours.map((n, h) => `<i class="${h === s.peakHour ? "on" : ""}" style="--h:${Math.max(3, Math.round((n / max) * 100))}%;--d:${h * 25}ms"></i>`).join("")}</div><div class="wr-axis"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div><p>${when}</p><p class="wr-dim">${s.weekend}% of your work happened at the weekend.</p>` });
  }
  if (d.languages?.length) out.push({ html: `<div class="wr-k">You spoke</div><h3>${esc(d.languages[0].name)}${d.languages.length > 1 ? `<span class="wr-dim">, and ${d.languages.length - 1} more</span>` : ""}</h3><div class="wr-langs">${d.languages.map((l, i) => `<div class="wr-lang"><span>${esc(l.name)}</span><i style="--w:${Math.max(4, l.pct)}%;--c:${esc(l.color)};--d:${i * 120}ms"></i><b>${l.pct}%</b></div>`).join("")}</div>` });
  if (d.topRepos?.length) out.push({ html: `<div class="wr-k">Where you spent your year</div><ol class="wr-repos">${d.topRepos.map((r) => `<li><span class="ellipsis">${esc(r.name)}</span><b>${fmt(r.commits)} commits</b>${r.stars ? `<em>★ ${fmt(r.stars)}</em>` : ""}</li>`).join("")}</ol>${d.privateRepos ? `<p class="wr-dim">Plus ${d.privateRepos} private repo${d.privateRepos === 1 ? "" : "s"} we won’t name.</p>` : ""}` });
  // The slide nobody else has: how much of the year was written with AI agents.
  const ai = d.ai || { pct: 0, tools: [] };
  out.push({ cls: "ai", html: ai.commits ? `<div class="wr-k">Your AI pair programmers</div><div class="wr-big">${count(ai.pct, "xl")}<span class="wr-pct">%</span></div><div class="wr-u">of your commits were written with an AI agent</div><div class="wr-tools">${ai.tools.map((t, i) => `<div class="wr-tool"><span>${esc(t.name)}</span><i style="--w:${Math.max(6, Math.round((t.commits / ai.tools[0].commits) * 100))}%;--d:${i * 120}ms"></i><b>${fmt(t.commits)}</b></div>`).join("")}</div>${ai.first?.date ? `<p class="wr-dim">The first one was on ${esc(dayName(ai.first.date.slice(0, 10)))}.</p>` : ""}`
    : `<div class="wr-k">Your AI pair programmers</div><div class="wr-num xl">0%</div><div class="wr-u">No agent left its name on your commits.</div><p>Every line, by hand. Respect.</p><p class="wr-dim">Next year, give one an inbox: <a href="/" data-native>delivrie.io</a></p>` });
  out.push({ cls: "persona", html: `<div class="wr-k">In ${d.year}, you were</div><h2 class="wr-title">${esc(d.personality.title)}</h2><p>${esc(d.personality.line)}</p>` });
  out.push({ cls: "end", ms: 0, html: `<div class="wr-card-wrap">${cardHtml(d)}</div><div class="wr-actions">
    <button class="wr-btn" data-share-x>${xIcon()} Share on X</button>
    <div class="wr-row"><button class="wr-btn ghost" data-share-in>LinkedIn</button><button class="wr-btn ghost" data-copy>${icon("link", 13)} Copy link</button><button class="wr-btn ghost" data-dl>${icon("download", 13)} Image</button></div>
    ${mine ? `<div class="wr-row"><button class="wr-btn ghost" data-email>${icon("mail", 13)} Email it to me</button><button class="wr-btn ghost" data-redo>${icon("refresh", 13)} Refresh my stats</button></div>` : `<a class="wr-btn alt" href="/wrapped">${ghIcon()} Make your own</a>`}
    <button class="wr-replay" data-replay>${icon("refresh", 12)} Watch again</button></div>` });
  return out;
}

function cardHtml(d) {
  const s = d.stats;
  return `<div class="wr-card"><div class="wr-card-top">${MARK}<span>Delivrie Wrapped ${d.year}</span></div>
    <div class="wr-card-who"><img src="${esc(d.avatar)}" alt=""><div><b>@${esc(d.login)}</b><span>${esc(d.personality.title)}</span></div></div>
    <div class="wr-card-stats"><div><b>${fmt(s.total)}</b><span>contributions</span></div><div><b>${s.longestStreak}</b><span>day streak</span></div><div><b>${esc(d.languages?.[0]?.name || "—")}</b><span>top language</span></div><div><b>${d.ai?.pct || 0}%</b><span>written with AI</span></div></div></div>`;
}

function play(stage, slides, d, mine, ctx) {
  const els = [...stage.querySelectorAll(".wr-slide")] as HTMLElement[], bars = [...stage.querySelectorAll(".wr-bars b")] as HTMLElement[];
  let i = -1, timer = 0, start = 0, left = 0, paused = false;
  const DUR = 6000;
  const countUp = (el) => el.querySelectorAll("[data-count]").forEach((n: HTMLElement) => {
    const to = +n.dataset.count, t0 = performance.now(), dur = Math.min(1400, 400 + to * 2);
    const step = (t) => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); n.textContent = fmt(Math.round(to * e)); if (p < 1 && n.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const show = (n) => {
    if (n < 0) n = 0;
    if (n >= els.length) n = els.length - 1;
    i = n; clearTimeout(timer);
    els.forEach((e, k) => { e.classList.toggle("on", k === i); e.setAttribute("aria-hidden", String(k !== i)); });
    bars.forEach((b, k) => { b.style.transition = "none"; b.style.width = k < i ? "100%" : "0%"; });
    countUp(els[i]);
    const last = i === els.length - 1;
    stage.classList.toggle("last", last);
    if (last) { bars[i].style.width = "100%"; return; }
    left = DUR; run();
  };
  const run = () => {
    start = performance.now();
    requestAnimationFrame(() => { bars[i].style.transition = `width ${left}ms linear`; bars[i].style.width = "100%"; });
    timer = setTimeout(() => show(i + 1), left);
  };
  const pause = (on) => {
    if (i === els.length - 1 || on === paused) return;
    paused = on;
    if (on) { clearTimeout(timer); left -= performance.now() - start; const w = getComputedStyle(bars[i]).width; bars[i].style.transition = "none"; bars[i].style.width = w; }
    else run();
    stage.querySelector("[data-pause]").innerHTML = icon(on ? "play" : "pause", 14);
  };
  stage.querySelector(".wr-nav.next").addEventListener("click", () => show(i + 1));
  stage.querySelector(".wr-nav.prev").addEventListener("click", () => show(i - 1));
  stage.querySelector("[data-pause]").addEventListener("click", () => pause(!paused));
  const key = (e: KeyboardEvent) => {
    if (!stage.isConnected) return document.removeEventListener("keydown", key);
    if (e.key === "ArrowRight" || (e.key === " " && i < els.length - 1)) { e.preventDefault(); show(i + 1); }
    if (e.key === "ArrowLeft") show(i - 1);
  };
  document.addEventListener("keydown", key);
  // Hold to pause, like a story.
  const phone = stage.querySelector(".wr-phone");
  let held = 0;
  phone.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("button,a")) return; held = window.setTimeout(() => pause(true), 220); });
  phone.addEventListener("pointerup", () => { clearTimeout(held); if (paused) pause(false); });

  // The last slide's buttons.
  const url = `${location.origin}/wrapped/${d.login}`;
  const text = mine ? `My ${d.year} in code: ${d.personality.title}. ${fmt(d.stats.total)} contributions, a ${d.stats.longestStreak}-day streak and ${d.ai?.pct || 0}% written with AI.` : `@${d.login}’s ${d.year} in code: ${d.personality.title}.`;
  stage.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    if (b.matches("[data-replay]")) return show(0);
    if (b.matches("[data-share-x]")) return window.open(`https://x.com/intent/post?text=${encodeURIComponent(text + " Make yours →")}&url=${encodeURIComponent(url)}`, "_blank", "noopener");
    if (b.matches("[data-share-in]")) return window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`, "_blank", "noopener");
    if (b.matches("[data-copy]")) { await navigator.clipboard.writeText(url).catch(() => {}); return toast("Link copied", "ok"); }
    if (b.matches("[data-dl]")) {
      try { const blob = await drawCard(d); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `delivrie-wrapped-${d.year}-${d.login}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
      catch (err) { errToast(err); }
      return;
    }
    if (b.matches("[data-email]")) {
      const { data } = await sb.auth.getSession();
      if (!data.session) return toast("Sign in with GitHub again to have it emailed to you", "info");
      b.disabled = true;
      try { const r = await getJson(`${API}/email`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ login: d.login, ticket: ownTicket(d.login) }) }); toast(`Sent to ${r.to}`, "ok"); }
      catch (err) { errToast(err); b.disabled = false; }
      return;
    }
    if (b.matches("[data-redo]")) { rememberNext("/wrapped?go=1"); return ctx.navigate("/wrapped?go=1"); }
  });
  show(0);
}

// ------------------------------------------------------------------ the share card (1200×630 PNG for X and LinkedIn)
const loadImg = (src) => new Promise<HTMLImageElement | null>((res) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
export async function drawCard(d): Promise<Blob> {
  const W = 1200, H = 630, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = getComputedStyle(document.body).fontFamily || "Inter, system-ui, sans-serif";
  try { await document.fonts.ready; } catch { /* default fonts */ }
  // Background: near-black with a warm horizon glow, like the site.
  g.fillStyle = "#0b0b0d"; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.72, H * 1.25, 40, W * 0.72, H * 1.25, 720);
  glow.addColorStop(0, "rgba(253,224,80,.55)"); glow.addColorStop(0.35, "rgba(245,165,36,.22)"); glow.addColorStop(1, "rgba(11,11,13,0)");
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  // Contribution calendar, faint, across the back.
  const cal: number[] = d.calendar || [], max = Math.max(1, ...cal), pad = new Date(Date.UTC(d.year, 0, 1)).getUTCDay();
  for (let k = 0; k < cal.length; k++) {
    const idx = k + pad, col = Math.floor(idx / 7), row = idx % 7, n = cal[k];
    g.fillStyle = n === 0 ? "rgba(255,255,255,.035)" : `rgba(253,224,80,${0.12 + 0.5 * Math.min(1, n / max)})`;
    g.fillRect(600 + col * 10.6, 64 + row * 10.6, 8, 8);
  }
  const t = (s, x, y, size, color = "#f2f2f4", weight = 500, align: CanvasTextAlign = "left") => { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  // Brand
  g.save(); g.translate(64, 56); g.scale(34 / 160, 34 / 160); g.translate(6, -10.85); g.fillStyle = "#fad600"; g.fill(new Path2D(LOGO_D)); g.restore();
  t("Delivrie Wrapped " + d.year, 112, 80, 22, "#f2f2f4", 500);
  // Who
  const av = await loadImg(d.avatar);
  g.save(); g.beginPath(); g.arc(104, 200, 40, 0, Math.PI * 2); g.closePath(); g.clip();
  if (av) g.drawImage(av, 64, 160, 80, 80); else { g.fillStyle = "#25262e"; g.fillRect(64, 160, 80, 80); }
  g.restore();
  t("@" + d.login, 164, 192, 34, "#f2f2f4", 600);
  t(d.personality.title, 164, 230, 26, "#fde050", 500);
  // Stats
  const s = d.stats;
  const stats = [[fmt(s.total), "contributions"], [String(s.longestStreak), "day streak"], [d.languages?.[0]?.name || "—", "top language"], [(d.ai?.pct || 0) + "%", "written with AI"]];
  stats.forEach(([v, k], n) => {
    const x = 64 + n * 272, y = 400;
    g.fillStyle = "rgba(255,255,255,.04)"; g.strokeStyle = "rgba(255,255,255,.09)"; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(x, y - 64, 252, 132, 16); g.fill(); g.stroke();
    let size = 46; g.font = `600 ${size}px ${font}`; while (g.measureText(v).width > 220 && size > 22) { size -= 2; g.font = `600 ${size}px ${font}`; }
    t(v, x + 22, y + 4, size, "#f2f2f4", 600);
    t(k, x + 22, y + 44, 20, "#8b8e99", 400);
  });
  t("Make yours at delivrie.io/wrapped", 64, 580, 22, "#c4c6ce", 400);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn’t draw the image"))), "image/png"));
}
async function uploadCard(d, ticket) {
  const blob = await drawCard(d);
  const png = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob); });
  return getJson(`${API}/card`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: d.login, ticket, png }) });
}

function peekCards() {
  return [["2,184", "contributions"], ["41", "day streak"], ["TypeScript", "top language"], ["38%", "written with AI"]].map(([v, k], i) => `<div class="wr-peek-c" style="--i:${i}"><b>${v}</b><span>${k}</span></div>`).join("");
}
const ghIcon = () => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`;
const xIcon = () => `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
