// Delivrie Wrapped: a developer's year on GitHub, told as a story (delivrie.io/wrapped).
// The developer signs in with GitHub; their browser passes us the GitHub token from that sign-in once. We read their
// public year with it, work out the story, and keep only the result (never the token) as a small JSON file in storage,
// so their share page (delivrie.io/wrapped/<login>) and its thumbnail load without asking GitHub again.
import { db, Any, HttpError, bad, hmacUrl, setting } from "./util.ts";

// The story (JSON) sits in the private bucket, read only through the API; the share card is a public image.
const DATA = "attachments", BUCKET = "email-assets";
const GH = "https://api.github.com";
export const WRAPPED_YEAR = 2026;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const path = (login: string, ext = "json") => `wrapped/${WRAPPED_YEAR}/${login.toLowerCase()}.${ext}`;

// Agents leave their name in the commit message ("Co-Authored-By: Claude", "Co-authored-by: Cursor Agent", …).
// Each is one commit search, counted by GitHub. A commit naming two tools counts for both, which is rare.
export const AI_TOOLS: { id: string; name: string; q: string; re: RegExp }[] = [
  { id: "claude", name: "Claude", q: '"Claude"', re: /\bclaude\b/i },
  { id: "cursor", name: "Cursor", q: '"cursoragent"', re: /cursoragent|cursor agent/i },
  { id: "copilot", name: "Copilot", q: '"Copilot"', re: /\bcopilot\b/i },
  { id: "codex", name: "Codex", q: '"Codex"', re: /\bcodex\b/i },
  { id: "devin", name: "Devin", q: '"devin-ai-integration"', re: /devin-ai-integration|\bdevin ai\b/i },
  { id: "aider", name: "Aider", q: '"aider:"', re: /^aider:|\baider\b/im },
];

async function gh(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url.startsWith("http") ? url : GH + url, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "Delivrie-Wrapped", ...(init.headers || {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) throw new HttpError(401, "github_token", "GitHub didn’t accept the sign-in. Sign in with GitHub again.");
  if (res.status === 403 || res.status === 429) throw new HttpError(429, "github_busy", "GitHub is asking us to slow down. Try again in a minute.");
  if (!res.ok) throw new HttpError(502, "github_error", `GitHub answered ${res.status}. Try again in a minute.`);
  return res.json();
}

const QUERY = `query($from: DateTime!, $to: DateTime!) { viewer {
  login name avatarUrl(size: 240) createdAt followers { totalCount }
  repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: STARGAZERS, direction: DESC }) { totalCount nodes { name stargazerCount createdAt } }
  contributionsCollection(from: $from, to: $to) {
    totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions
    restrictedContributionsCount totalRepositoriesWithContributedCommits
    contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    commitContributionsByRepository(maxRepositories: 25) { repository { nameWithOwner isPrivate stargazerCount primaryLanguage { name color } } contributions { totalCount } }
  } } }`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Reads the year from GitHub with the developer's token and works out the story. */
export async function computeWrapped(token: string) {
  const from = `${WRAPPED_YEAR}-01-01T00:00:00Z`, to = `${WRAPPED_YEAR}-12-31T23:59:59Z`;
  const g = await gh(token, "/graphql", { method: "POST", body: JSON.stringify({ query: QUERY, variables: { from, to } }) });
  if (g.errors?.length || !g.data?.viewer) throw bad(g.errors?.[0]?.message || "GitHub didn’t return your profile");
  const v = g.data.viewer, cc = v.contributionsCollection;
  const login: string = v.login;

  // Calendar: streaks, best day, weekdays, months.
  const today = new Date().toISOString().slice(0, 10);
  const days: { date: string; n: number }[] = cc.contributionCalendar.weeks.flatMap((w: Any) => w.contributionDays)
    .filter((d: Any) => d.date.startsWith(String(WRAPPED_YEAR)) && d.date <= today).map((d: Any) => ({ date: d.date, n: d.contributionCount }));
  let longest = 0, run = 0, longestEnd = "";
  for (const d of days) { run = d.n > 0 ? run + 1 : 0; if (run > longest) { longest = run; longestEnd = d.date; } }
  const best = days.reduce((a, d) => (d.n > a.n ? d : a), { date: "", n: 0 });
  const byWeekday = Array(7).fill(0), byMonth = Array(12).fill(0);
  for (const d of days) { const dt = new Date(d.date + "T12:00:00Z"); byWeekday[dt.getUTCDay()] += d.n; byMonth[dt.getUTCMonth()] += d.n; }
  const total = cc.contributionCalendar.totalContributions;
  const weekend = total ? Math.round(((byWeekday[0] + byWeekday[6]) / total) * 100) : 0;

  // Repositories and languages (public ones by name; private work is counted, not named).
  const repos = (cc.commitContributionsByRepository || []).map((r: Any) => ({ name: r.repository.isPrivate ? null : r.repository.nameWithOwner, private: r.repository.isPrivate, commits: r.contributions.totalCount, stars: r.repository.stargazerCount, lang: r.repository.primaryLanguage }));
  const langs = new Map<string, { name: string; color: string; n: number }>();
  for (const r of repos) if (r.lang?.name) { const l = langs.get(r.lang.name) || { name: r.lang.name, color: r.lang.color || "#8b8e99", n: 0 }; l.n += r.commits; langs.set(r.lang.name, l); }
  const langTotal = [...langs.values()].reduce((a, l) => a + l.n, 0) || 1;
  const languages = [...langs.values()].sort((a, b) => b.n - a.n).slice(0, 5).map((l) => ({ name: l.name, color: l.color, pct: Math.round((l.n / langTotal) * 100) }));

  // Commits: time of day from a sample of the year's public commits, the first commit, and what agents co-wrote.
  const range = `author:${login} author-date:${WRAPPED_YEAR}-01-01..${WRAPPED_YEAR}-12-31`;
  const search = (q: string, extra = "") => gh(token, `/search/commits?q=${encodeURIComponent(q)}&per_page=100${extra}`);
  const first = await search(range, "&sort=author-date&order=desc");
  const sample: Any[] = [...(first.items || [])];
  for (let page = 2; page <= 5 && sample.length < Math.min(first.total_count || 0, 500); page++) {
    const r = await search(range, `&sort=author-date&order=desc&page=${page}`).catch(() => null);
    if (!r?.items?.length) break;
    sample.push(...r.items);
  }
  const oldest = (first.total_count || 0) > sample.length ? (await search(range, "&sort=author-date&order=asc&per_page=1").catch(() => null))?.items?.[0] : sample[sample.length - 1];
  // "2026-03-02T23:14:05.000+01:00": the hour as the developer saw it.
  const hours = Array(24).fill(0);
  for (const c of sample) { const m = /T(\d{2}):/.exec(c.commit?.author?.date || ""); if (m) hours[+m[1]]++; }
  const sampled = sample.length || 1;
  const night = Math.round(((hours.slice(22).reduce((a, b) => a + b, 0) + hours.slice(0, 5).reduce((a, b) => a + b, 0)) / sampled) * 100);
  const early = Math.round((hours.slice(5, 9).reduce((a, b) => a + b, 0) / sampled) * 100);
  const peakHour = hours.indexOf(Math.max(...hours));

  const tools: { id: string; name: string; commits: number }[] = [];
  for (const t of AI_TOOLS) {
    const r = await search(`${range} ${t.q}`, "&per_page=1").catch(() => null);
    const n = r?.total_count || 0;
    if (n) tools.push({ id: t.id, name: t.name, commits: n });
  }
  tools.sort((a, b) => b.commits - a.commits);
  const publicCommits = first.total_count || 0;
  const aiCommits = Math.min(publicCommits, tools.reduce((a, t) => a + t.commits, 0));
  const aiPct = publicCommits ? Math.round((aiCommits / publicCommits) * 100) : 0;
  // The first commit an agent co-wrote this year, from the sample (oldest first).
  const firstAi = [...sample].reverse().find((c) => AI_TOOLS.some((t) => t.re.test(c.commit?.message || "")));

  const stats = {
    commits: cc.totalCommitContributions, prs: cc.totalPullRequestContributions, reviews: cc.totalPullRequestReviewContributions, issues: cc.totalIssueContributions,
    private: cc.restrictedContributionsCount, repos: cc.totalRepositoriesWithContributedCommits, total, activeDays: days.filter((d) => d.n > 0).length,
    longestStreak: longest, longestStreakEnd: longestEnd, bestDay: best,
    busiestWeekday: DAYS[byWeekday.indexOf(Math.max(...byWeekday))], busiestMonth: MONTHS[byMonth.indexOf(Math.max(...byMonth))], byMonth, weekend,
    hours, peakHour, night, early, sampled: sample.length, publicCommits,
  };
  const personality = personalityOf(stats, aiPct, languages.length);
  return {
    year: WRAPPED_YEAR, login, name: v.name || login, avatar: v.avatarUrl, joined: v.createdAt, followers: v.followers.totalCount,
    publicRepos: v.repositories.totalCount, stars: v.repositories.nodes.reduce((a: number, r: Any) => a + r.stargazerCount, 0),
    newRepos: v.repositories.nodes.filter((r: Any) => r.createdAt.startsWith(String(WRAPPED_YEAR))).length,
    stats, languages, topRepos: repos.filter((r: Any) => r.name).slice(0, 5).map(({ name, commits, stars }: Any) => ({ name, commits, stars })),
    privateRepos: repos.filter((r: Any) => r.private).length,
    calendar: days.map((d) => d.n),
    firstCommit: oldest ? { repo: oldest.repository?.full_name, message: String(oldest.commit?.message || "").split("\n")[0].slice(0, 120), date: oldest.commit?.author?.date } : null,
    ai: { pct: aiPct, commits: aiCommits, tools, first: firstAi ? { date: firstAi.commit?.author?.date, repo: firstAi.repository?.full_name } : null },
    personality, generated_at: new Date().toISOString(),
  };
}

// One title per developer, from what stood out most.
function personalityOf(s: Any, aiPct: number, langCount: number) {
  const P = (id: string, title: string, line: string) => ({ id, title, line });
  if (aiPct >= 40) return P("agent", "The Agent Whisperer", `${aiPct}% of your commits were written with an AI agent. You don’t code alone any more.`);
  if (s.night >= 35) return P("owl", "The Night Owl", `${s.night}% of your commits landed between 10pm and 5am.`);
  if (s.longestStreak >= 45) return P("streak", "The Streak Machine", `${s.longestStreak} days in a row. GitHub’s green squares know your name.`);
  if (s.reviews > s.prs * 1.5 && s.reviews >= 20) return P("reviewer", "The Gatekeeper", `${s.reviews} reviews. Nothing ships without your eyes on it.`);
  if (s.weekend >= 35) return P("weekend", "The Weekend Warrior", `${s.weekend}% of your work happened on Saturdays and Sundays.`);
  if (s.early >= 25) return P("early", "The Early Bird", `${s.early}% of your commits were in before 9am.`);
  if (langCount >= 5) return P("polyglot", "The Polyglot", `${langCount} languages this year. You pick the right tool, every time.`);
  if (s.prs >= 100) return P("shipper", "The Shipper", `${s.prs} pull requests. You don’t just write code, you ship it.`);
  if (aiPct >= 15) return P("pair", "The Pair Programmer", `You and your AI agents shared ${aiPct}% of your commits.`);
  return P("builder", "The Steady Builder", `${s.activeDays} active days. Consistent, quietly prolific.`);
}

export const ticketFor = async (login: string) => hmacUrl(await setting("link_secret"), `wrapped:${WRAPPED_YEAR}:${login.toLowerCase()}`);
export async function checkTicket(login: string, ticket: string) {
  if (!LOGIN.test(login || "") || !ticket || ticket !== (await ticketFor(login))) throw new HttpError(403, "forbidden", "Only the developer can change this Wrapped. Sign in with GitHub to make your own.");
}

export async function saveWrapped(data: Any) {
  const { error } = await db.storage.from(DATA).upload(path(data.login), new TextEncoder().encode(JSON.stringify(data)), { contentType: "application/json", upsert: true });
  if (error) throw bad(`Couldn’t save your Wrapped (${error.message})`);
}
export async function loadWrapped(login: string) {
  if (!LOGIN.test(login || "")) return null;
  const { data } = await db.storage.from(DATA).download(path(login));
  if (!data) return null;
  try { return JSON.parse(await data.text()); } catch { return null; }
}
// The share card is drawn in the developer's browser; each version gets its own file because /media is cached forever.
export async function saveCard(login: string, png: string) {
  const bytes = Uint8Array.from(atob(String(png || "").replace(/^data:image\/png;base64,/, "")), (c) => c.charCodeAt(0));
  if (bytes.length < 1000 || bytes.length > 2_000_000 || bytes[0] !== 0x89 || bytes[1] !== 0x50) throw bad("That isn’t a PNG image under 2 MB");
  const data = await loadWrapped(login);
  if (!data) throw bad("Make your Wrapped first");
  const file = `wrapped/${WRAPPED_YEAR}/${login.toLowerCase()}-${Date.now().toString(36)}.png`;
  const { error } = await db.storage.from(BUCKET).upload(file, bytes, { contentType: "image/png", upsert: false });
  if (error) throw bad(`Couldn’t save the image (${error.message})`);
  if (data.card) await db.storage.from(BUCKET).remove([data.card.replace(/^\/media\//, "")]).then(() => {}, () => {});
  data.card = `/media/${file}`;
  await saveWrapped(data);
  return data.card;
}
/** How many developers have made theirs, for the landing page. Cached for ten minutes. */
let countCache = { at: 0, n: 0 };
export async function wrappedCount() {
  if (Date.now() - countCache.at < 600_000) return countCache.n;
  let n = 0;
  for (let offset = 0; offset < 50_000; offset += 1000) {
    const { data } = await db.storage.from(DATA).list(`wrapped/${WRAPPED_YEAR}`, { limit: 1000, offset });
    n += (data || []).filter((f: Any) => f.name.endsWith(".json")).length;
    if (!data || data.length < 1000) break;
  }
  countCache = { at: Date.now(), n };
  return n;
}
