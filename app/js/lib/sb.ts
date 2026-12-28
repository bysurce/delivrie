import { createClient } from "../../vendor/supabase-js.js"; // self-hosted @supabase/supabase-js 2.49.1 (see .github/workflows/vendor-supabase.yml)

// Supabase's own address. auth.delivrie.io (the custom domain add-on) stopped answering on 28 Dec 2026 with
// Cloudflare error 1014, which broke every sign-in.
export const SUPABASE_URL = "https://hnjejflinvaoxbduxeiu.supabase.co";
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhuamVqZmxpbnZhb3hiZHV4ZWl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ0MjMyOTMsImV4cCI6MjEwOTk5OTI5M30.f0HGnl7_UsEyUBKnyWVyxuC9q1l7nKum0XFokyoKM-8";
export const API_BASE = `${location.origin}/api`;
export const sb = createClient(SUPABASE_URL, ANON, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storageKey: "sb-hnjejflinvaoxbduxeiu-auth-token" } });

/** A team the signed-in user belongs to (a teams row, plus their role in it). */
export interface Team { id: string; name?: string; role?: string; plan?: string; joined_at?: string; [column: string]: any }
/** The signed-in user's session, profile and current team, shared by every page. */
export interface AppState {
  session: any; user: any; profile: any; teams: Team[]; team: Team | null; role: string | null; status: any;
  [extra: string]: any;
}
export const state: AppState = { session: null, user: null, profile: null, teams: [], team: null, role: null, status: null };

export async function loadSession() {
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  state.user = data.session?.user || null;
  return state.session;
}

// View as customer (Admin → Workspaces): Delivrie staff open a workspace read-only for up to 2 hours.
export function viewAs(): { id: string; name: string; until: string } | null {
  try { const v = JSON.parse(localStorage.getItem("dlv_view_as") || "null"); return v && Date.parse(v.until) > Date.now() ? v : null; } catch { return null; }
}
export function exitViewAs() {
  try { localStorage.removeItem("dlv_view_as"); } catch { /* ignore */ }
}
export async function loadTeams() {
  if (!state.user) return [];
  const va = viewAs();
  if (va) {
    const { data: t } = await sb.from("teams").select("*").eq("id", va.id).maybeSingle();
    if (t) {
      (state as any).viewAs = va;
      state.teams = [{ ...t, role: "member" }];
      state.team = state.teams[0]; state.role = "member";
      const { data: prof } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
      state.profile = prof;
      return state.teams;
    }
    exitViewAs();
  }
  (state as any).viewAs = null;
  const { data: mem } = await sb.from("team_members").select("role, team_id, created_at, teams(*)").eq("user_id", state.user.id).order("created_at");
  state.teams = (mem || []).filter((m) => m.teams).map((m) => ({ ...m.teams, role: m.role, joined_at: m.created_at }));
  const { data: prof } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
  state.profile = prof;
  const saved = localStorage.getItem("dlv_team") || prof?.last_team_id;
  state.team = state.teams.find((t) => t.id === saved) || state.teams[0] || null;
  state.role = state.team?.role || null;
  return state.teams;
}

// While viewing as a customer, direct table writes are refused in the browser too (the API refuses its own).
const rawFrom = sb.from.bind(sb);
(sb as any).from = (table: string) => {
  const q: any = rawFrom(table);
  if ((state as any).viewAs) for (const m of ["insert", "update", "upsert", "delete"]) q[m] = () => { throw new ApiError(403, "view_only", "You're viewing this workspace as Delivrie staff. It's read-only."); };
  return q;
};

export function setTeam(id: string): void {
  const t = state.teams.find((x) => x.id === id);
  if (!t) return;
  state.team = t; state.role = t.role;
  try { localStorage.setItem("dlv_team", id); } catch {}
  sb.from("profiles").update({ last_team_id: id }).eq("id", state.user.id).then(() => {});
}

export class ApiError extends Error { declare status: number; constructor(status: number, name: string, message: string) { super(message); this.status = status; this.name = name; } }

/** Call the Delivrie API as the signed-in user, scoped to the current team. */
// A random id for this browser, kept in storage and a long-lived cookie. It lets Delivrie keep a banned person from
// coming back under a new email (abuse_guard.ts). It identifies the browser only, nothing else.
export function deviceId(): string {
  let id = "";
  try { id = localStorage.getItem("dlv_device") || ""; } catch { /* storage blocked */ }
  if (!id) id = (document.cookie.match(/(?:^|; )dlv_device=([a-z0-9-]+)/i) || [])[1] || "";
  if (!/^[a-z0-9-]{16,80}$/i.test(id)) id = (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
  try { localStorage.setItem("dlv_device", id); } catch { /* ignore */ }
  document.cookie = `dlv_device=${id}; path=/; max-age=${60 * 60 * 24 * 730}; samesite=lax; secure`;
  return id;
}

export async function api(method: string, path: string, body?: unknown): Promise<any> {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(API_BASE + path, {
    method,
    headers: { "content-type": "application/json", "x-device-id": deviceId(), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(state.team ? { "x-team-id": state.team.id } : {}) },
    // Send "{}" for body-less POST/PUT/PATCH (verify, cancel, send…) so the API never sees an empty body.
    body: body === undefined ? (["POST", "PUT", "PATCH"].includes(method) ? "{}" : undefined) : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { message: text }; }
  if (res.status === 403 && (json?.name === "account_suspended" || json?.name === "access_blocked") && !(state as any).viewAs) suspended(json?.message);
  if (res.status === 429 && json?.name === "new_account_limit") import("../pages/limit-request.js").then((m) => m.offerLimitRequest(json?.message)).catch(() => {});
  if (!res.ok) throw new ApiError(res.status, json?.name || "error", json?.message || `Request failed (${res.status})`);
  return json;
}
// A suspended account (abuse_guard.ts) is signed out and sees only the notice.
function suspended(msg?: string) {
  sb.auth.signOut().catch(() => {});
  try { localStorage.clear(); } catch { /* ignore */ }
  document.body.innerHTML = `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;background:#0b0b0b;color:#eee;text-align:center"><div style="max-width:420px"><h1 style="font-size:20px;margin:0 0 10px">Account suspended</h1><p style="color:#aaa;margin:0">${String(msg || "This account has been suspended.").replace(/</g, "&lt;")}</p><p style="margin:18px 0 0"><a href="/review" style="color:#fff;background:#2a2b33;padding:10px 16px;border-radius:8px;text-decoration:none;display:inline-block">Ask for a review</a></p></div></div>`;
}

/** Throws a readable error from a Supabase response. */
export function must<T = any>(r: { data: T; error: any }): T {
  if (r.error) throw new ApiError(400, r.error.code || "db_error", r.error.message);
  return r.data;
}
