// Fetching addresses that customers give us (webhooks, brand-voice pages, stylesheets, attachments by URL).
//
// A customer-supplied URL must never reach our own network or the cloud provider's: no loopback, private,
// link-local, carrier-grade NAT, multicast or metadata addresses, whether written as an IP or hidden behind a public
// name (e.g. one that resolves to 127.0.0.1), and not through a redirect either. So every hop is checked: the name is
// resolved first and every address it resolves to must be public, and redirects are followed by hand.

import { HttpError } from "./util.ts";

/** A 422 validation error, so it reaches the caller as a plain explanation wherever it's thrown. */
export class UnsafeUrl extends HttpError {
  constructor(message: string) { super(422, "validation_error", message); }
}

/** Checks a webhook endpoint when it's created or changed: a public https address. */
export async function webhookEndpoint(raw: unknown) {
  const s = String(raw ?? "").trim();
  if (!s) throw new UnsafeUrl("Pass an `endpoint`: the https:// URL that should receive the events");
  await checkUrl(s, { what: "The webhook endpoint" });
  return s;
}

const v4 = (s: string) => {
  const m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.some((n) => n > 255) ? null : p;
};

/** True when an IPv4 address is not on the public internet. */
export function privateV4(s: string) {
  const p = v4(s);
  if (!p) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 // this network, private, loopback, multicast + reserved
    || (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
    || (a === 169 && b === 254) // link-local, cloud metadata (169.254.169.254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) // private
    || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) // IETF, test, benchmarking
    || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113); // documentation
}

/** Expands an IPv6 address to 8 groups, or null when it isn't one. */
function v6groups(s: string): number[] | null {
  let x = s.toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!x.includes(":")) return null;
  const tail = x.match(/(\d+\.\d+\.\d+\.\d+)$/); // ::ffff:1.2.3.4
  if (tail) {
    const p = v4(tail[1]);
    if (!p) return null;
    x = x.slice(0, -tail[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = x.split("::");
  if (halves.length > 2) return null;
  const part = (h: string) => (h ? h.split(":") : []);
  const head = part(halves[0]), back = halves.length === 2 ? part(halves[1]) : [];
  const fill = halves.length === 2 ? 8 - head.length - back.length : 0;
  const all = [...head, ...Array(Math.max(fill, 0)).fill("0"), ...back];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

/** True when an IPv6 address is not on the public internet. */
export function privateV6(s: string) {
  const g = v6groups(s);
  if (!g) return true;
  if (g.every((n) => n === 0) || (g.slice(0, 7).every((n) => n === 0) && g[7] === 1)) return true; // :: and ::1
  const embedded = (hi: number, lo: number) => privateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) return embedded(g[6], g[7]); // v4-mapped, v4-compatible
  if (g[0] === 0x64 && g[1] === 0xff9b) return embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4
  return (g[0] & 0xfe00) === 0xfc00 // unique local (incl. fd00:ec2::254, AWS metadata)
    || (g[0] & 0xffc0) === 0xfe80 // link-local
    || (g[0] & 0xff00) === 0xff00 // multicast
    || (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
    || (g[0] === 0x2001 && g[1] < 0x200 && g[1] !== 0x0001 && g[1] !== 0); // IETF special-purpose (Teredo etc.)
}

export const privateIp = (ip: string) => (ip.includes(":") ? privateV6(ip) : privateV4(ip));

// Resolved names are cached for a minute (webhooks fire often to the same few hosts).
const cache = new Map<string, { at: number; ips: string[] }>();

async function resolve(host: string): Promise<string[]> {
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < 60_000) return hit.ips;
  const ask = async (type: "A" | "AAAA") => {
    try {
      // deno-lint-ignore no-explicit-any
      const r = (Deno as any).resolveDns ? await (Deno as any).resolveDns(host, type) : null;
      if (Array.isArray(r)) return r.map(String);
    } catch (e) {
      if (/NotFound|no record|NXDOMAIN/i.test(String((e as Error)?.name || e))) return [];
    }
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
    const j = await res.json();
    if (j.Status !== 0 && j.Status !== 3) throw new UnsafeUrl(`Couldn't look up ${host}`);
    // Answers can include CNAMEs on the way; keep only the addresses.
    return (j.Answer || []).filter((a: { type: number }) => a.type === (type === "A" ? 1 : 28)).map((a: { data: string }) => String(a.data));
  };
  const [a, aaaa] = await Promise.all([ask("A"), ask("AAAA")]);
  const ips = [...a, ...aaaa];
  cache.set(host, { at: Date.now(), ips });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return ips;
}

/**
 * Throws UnsafeUrl unless `raw` is an http(s) URL on a public host. `https` (the default) also refuses plain http.
 * Hosts written as IP addresses are refused outright; names must resolve, and only to public addresses.
 */
export async function checkUrl(raw: string | URL, opts: { https?: boolean; what?: string } = {}): Promise<URL> {
  const what = opts.what || "That address";
  let u: URL;
  try { u = typeof raw === "string" ? new URL(raw) : raw; } catch { throw new UnsafeUrl(`${what} isn't a valid URL`); }
  const https = opts.https !== false;
  if (https ? u.protocol !== "https:" : !/^https?:$/.test(u.protocol)) throw new UnsafeUrl(`${what} must be a${https ? "n https" : " web"} address`);
  if (u.username || u.password) throw new UnsafeUrl(`${what} can't include a user name or password`);
  if (u.port && !["443", "80", "8443", "8080"].includes(u.port)) throw new UnsafeUrl(`${what} must use a standard web port (443, 80, 8443 or 8080)`);
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (v4(host) || host.includes(":")) throw new UnsafeUrl(`${what} must use a domain name, not an IP address`);
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|arpa)$/.test(host)) throw new UnsafeUrl(`${what} must be on the public internet`);
  const ips = await resolve(host);
  if (!ips.length) throw new UnsafeUrl(`${what} points at ${host}, which doesn't exist in public DNS`);
  if (ips.some(privateIp)) throw new UnsafeUrl(`${what} points at a private or internal network address, which Delivrie can't reach`);
  return u;
}

/**
 * fetch() for customer-supplied URLs: checks the address (above), then follows up to `maxRedirects` redirects by hand,
 * checking each one. With maxRedirects 0 a redirect is returned as it is (webhooks: a 3xx isn't a delivery).
 */
export async function safeFetch(raw: string | URL, init: RequestInit = {}, opts: { https?: boolean; what?: string; maxRedirects?: number } = {}): Promise<Response> {
  let u = await checkUrl(raw, opts);
  const max = opts.maxRedirects ?? 5;
  let method = init.method || "GET", body = init.body;
  for (let hop = 0; ; hop++) {
    const res = await fetch(u, { ...init, method, body, redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc || max === 0) return res;
    await res.body?.cancel();
    if (hop >= max) throw new UnsafeUrl(`${opts.what || "That address"} redirects too many times`);
    let next: URL;
    try { next = new URL(loc, u); } catch { throw new UnsafeUrl(`${opts.what || "That address"} redirects to an invalid address`); }
    u = await checkUrl(next, { ...opts, what: `${opts.what || "That address"} (where it redirects)` });
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) { method = "GET"; body = undefined; }
  }
}
