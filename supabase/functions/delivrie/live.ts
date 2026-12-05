// Live events over a WebSocket (and the same feed over plain HTTP for polling): every event Delivrie would send to a
// webhook (email.received, inbox.email.received, email.delivered, inbox.created...) as it happens, no public URL
// needed, so it works behind firewalls and NAT.
//
//   wss://…/functions/v1/delivrie/events/live            Authorization: Bearer dlv_…   (or send {"type":"auth","api_key":"dlv_…"})
//   → {"type":"ready","last_event_id":123}
//   → {"type":"event","id":124,"event":"inbox.email.received","created_at":"…","data":{…}}
//   ← {"type":"subscribe","events":["inbox.email.received"],"inboxes":["…"]}   optional filters
//   → {"type":"reconnect","since":124}   before the server closes a long connection; reconnect with ?since=124
//
// GET /events/live?since=123 (no upgrade) returns the events after 123 as JSON, for polling.
import { type Any, db, HttpError } from "./util.ts";

const POLL_MS = 600;
const MAX_CONN_MS = 120_000; // edge functions have a wall-clock limit; clients reconnect with ?since= and miss nothing
const AUTH_WAIT_MS = 10_000;

interface Scope { teamId: string; inboxId: string | null; podId: string | null; scopes?: string[] | null; permission?: string }
const scopeOf = (c: Any): Scope => ({ teamId: c.teamId, inboxId: c.apiKey?.inbox_id || null, podId: c.podId || null, scopes: c.scopes, permission: c.permission });
function allowed(s: Scope) {
  if (s.permission && s.permission !== "full") throw new HttpError(403, "restricted_api_key", "Live events need a full access key, or a key limited to an inbox or pod");
  if (s.scopes && !s.scopes.includes("read")) throw new HttpError(403, "insufficient_scope", "This connected app wasn't given the read scope");
}

interface Filter { events: string[] | null; inboxes: string[] | null }
async function fetchAfter(s: Scope, after: number, f: Filter, limit = 100) {
  let q = db.from("live_events").select("id,type,data,inbox_id,pod_id,created_at").eq("team_id", s.teamId).gt("id", after).order("id").limit(limit);
  if (s.inboxId) q = q.eq("inbox_id", s.inboxId);
  else if (s.podId) q = q.eq("pod_id", s.podId);
  if (f.inboxes?.length) q = q.in("inbox_id", f.inboxes);
  if (f.events?.length) q = q.in("type", f.events);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as Any[];
}
async function latestId(teamId: string) {
  const { data } = await db.from("live_events").select("id").eq("team_id", teamId).order("id", { ascending: false }).limit(1);
  return data?.[0]?.id || 0;
}
const eventOut = (r: Any) => ({ type: "event", id: r.id, event: r.type, inbox_id: r.inbox_id, pod_id: r.pod_id, created_at: r.created_at, data: r.data });
function filterFrom(sp: URLSearchParams | Any): Filter {
  const list = (v: Any) => (Array.isArray(v) ? v : String(v || "").split(",")).map((x: Any) => String(x).trim()).filter(Boolean).slice(0, 100);
  const get = (k: string) => sp instanceof URLSearchParams ? sp.get(k) : sp?.[k];
  const ev = list(get("events")), ib = list(get("inboxes"));
  return { events: ev.length ? ev : null, inboxes: ib.length ? ib : null };
}

/** GET /events/live without a WebSocket: the events after ?since= (or the latest few) as JSON, for polling. */
export async function liveList(c: Any, url: URL) {
  const s = scopeOf(c); allowed(s);
  const since = Number(url.searchParams.get("since"));
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 500);
  // No since: the most recent events, so a first call shows something and gives a point to carry on from.
  const after = Number.isFinite(since) && since > 0 ? since : Math.max(0, (await latestId(s.teamId)) - limit);
  const rows = await fetchAfter(s, after, filterFrom(url.searchParams), limit);
  return { object: "list", data: rows.map(eventOut), last_event_id: rows.length ? rows[rows.length - 1].id : after };
}

/** GET /events/live as a WebSocket (index.ts sends plain GETs to liveList through the normal routes). */
export function liveRoute(req: Request, url: URL, authenticate: (r: Request) => Promise<Any>): Response {

  // A browser that passes the key as a subprotocol must get "delivrie" echoed back, or it drops the connection.
  const offered = (req.headers.get("sec-websocket-protocol") || "").split(",").map((x) => x.trim());
  const { socket, response } = Deno.upgradeWebSocket(req, offered.includes("delivrie") ? { protocol: "delivrie" } : {});
  let scope: Scope | null = null, last = 0, filter = filterFrom(url.searchParams), timer: number | undefined, closed = false;
  const started = Date.now();
  const since = Number(url.searchParams.get("since"));
  const send = (m: Any) => { if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); };
  const fail = (code: number, name: string, message: string) => { send({ type: "error", name, message }); closed = true; try { socket.close(code, name); } catch { /* already closed */ } };

  const tick = async () => {
    if (closed || !scope) return;
    try {
      // Drain everything new (in pages), then wait.
      for (let i = 0; i < 10; i++) {
        const rows = await fetchAfter(scope, last, filter);
        for (const r of rows) { send(eventOut(r)); last = r.id; }
        if (rows.length < 100) break;
      }
    } catch (e) { console.error("live poll", e); }
    if (Date.now() - started > MAX_CONN_MS) {
      send({ type: "reconnect", since: last, message: "Reconnect with ?since=" + last + " to carry on without missing events." });
      closed = true; try { socket.close(4000, "reconnect"); } catch { /* already closed */ }
      return;
    }
    timer = setTimeout(tick, POLL_MS);
  };
  const start = async (token: string) => {
    try {
      const headers = new Headers(req.headers); headers.set("authorization", `Bearer ${token}`);
      scope = scopeOf(await authenticate(new Request(req.url, { headers }))); allowed(scope);
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(401, "invalid_api_key", "Authentication failed");
      return fail(4001, err.name, err.message);
    }
    last = Number.isFinite(since) && since > 0 ? since : await latestId(scope.teamId);
    send({ type: "ready", last_event_id: last, poll_ms: POLL_MS, reconnect_after_ms: MAX_CONN_MS });
    tick();
  };

  socket.onopen = () => {
    const h = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    // Browsers can't set headers on a WebSocket: they can pass the key as a subprotocol ("delivrie", "dlv_…") or send it first.
    const proto = (req.headers.get("sec-websocket-protocol") || "").split(",").map((x) => x.trim()).find((x) => x.startsWith("dlv_"));
    if (h || proto) start(h || proto!);
    else setTimeout(() => { if (!scope && !closed) fail(4001, "missing_api_key", "Send {\"type\":\"auth\",\"api_key\":\"dlv_…\"} or an Authorization header within 10 seconds"); }, AUTH_WAIT_MS);
  };
  socket.onmessage = (ev) => {
    let m: Any; try { m = JSON.parse(String(ev.data)); } catch { return send({ type: "error", name: "validation_error", message: "Messages must be JSON" }); }
    if (m?.type === "auth" && !scope && m.api_key) return void start(String(m.api_key));
    if (m?.type === "subscribe") { filter = filterFrom(m); return send({ type: "subscribed", events: filter.events, inboxes: filter.inboxes }); }
    if (m?.type === "ping") return send({ type: "pong" });
  };
  socket.onclose = () => { closed = true; if (timer) clearTimeout(timer); };
  socket.onerror = () => { closed = true; if (timer) clearTimeout(timer); };
  return response;
}
