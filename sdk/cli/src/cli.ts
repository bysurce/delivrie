// The Delivrie CLI. `run(argv, io)` returns an exit code; io carries stdout/stderr/stdin/env/fetch so tests can drive it.
import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { parseArgs, UsageError, type Flags } from "./args.js";
import { createClient, ApiError, type Client } from "./api.js";
import { readConfig, writeConfig, clearConfig, configPath } from "./config.js";
import { makeOut, when, list } from "./format.js";
import { VERSION } from "./version.js";

const DEFAULT_BASE = "https://delivrie.io/api";
const BOOLEANS = ["json", "yes", "help", "version", "sending", "received", "quiet", "publish", "force"];
const REPEATABLE = ["to", "cc", "bcc", "reply-to", "attach", "tag", "header", "var", "events"];
const ALIASES: Record<string, string> = { h: "help", v: "version", y: "yes", q: "quiet", f: "from", t: "to", s: "subject", n: "limit" };

const HELP: Record<string, string> = {
  main: `Delivrie CLI ${VERSION}

Usage: delivrie <command> [options]

Account
  login                 Save an API key (or set DELIVRIE_API_KEY)
  logout                Forget the saved key
  whoami                Show which key and account the CLI is using
  usage                 Plan, emails sent this month and today

Sending
  send                  Send an email (see delivrie send --help)
  emails list|get|cancel|reschedule

Agent skills
  init                  Install Delivrie's skills for your coding agent in this project
  skills list|status|update

Setup
  domains list|add|get|verify|delete
  keys list|create|delete
  webhooks list|create|test|deliveries
  templates list|get|import|create|update|publish|delete

Audience and logs
  contacts list|add|get|delete
  suppressions list|add|remove
  logs list|get

Options for every command
  --json                Print the raw JSON response
  --api-key <key>       Use this key instead of the saved one
  --base-url <url>      API address (default ${DEFAULT_BASE})
  -h, --help            Help for a command
  -v, --version         Print the version

Docs: https://delivrie.io/docs/cli`,
  login: `Usage: delivrie login [--api-key <key>]

Saves an API key to ${"~/.config/delivrie/config.json"} (readable only by you). Without --api-key it asks for it.
Create a key at https://delivrie.io/api-keys. In CI, set DELIVRIE_API_KEY instead of logging in.`,
  send: `Usage: delivrie send --from <sender> --to <address> --subject <text> (--html <html> | --text <text> | --template <id>)

  -f, --from <sender>        "Acme <hi@acme.com>" on a verified domain
  -t, --to <address>         Repeat or comma-separate for several (up to 50)
      --cc, --bcc <address>  Repeatable
      --reply-to <address>   Repeatable
  -s, --subject <text>
      --html <html>          HTML body
      --html-file <path>     HTML body from a file ("-" reads stdin)
      --text <text>          Plain-text body (made from the HTML when left out)
      --text-file <path>     Plain-text body from a file ("-" reads stdin)
      --template <id|alias>  Send a published template
      --var key=value        Template variable, repeatable
      --attach <path>        Attach a file, repeatable
      --tag name=value       Repeatable
      --header Name:value    Custom header, repeatable
      --schedule <when>      ISO time or "in 1 hour", "tomorrow at 9am" (UTC)
      --idempotency-key <k>  Retrying with the same key never sends twice (one is made for you if left out)
  -q, --quiet                Print only the email id

Examples
  delivrie send -f "Acme <hi@acme.com>" -t ada@example.com -s "Hello" --text "It works"
  cat welcome.html | delivrie send -f hi@acme.com -t ada@example.com -s Welcome --html-file -
  delivrie send -t ada@example.com --template welcome --var name=Ada`,
  emails: `Usage:
  delivrie emails list [--limit 20] [--offset 0] [--received]
  delivrie emails get <id>
  delivrie emails cancel <id>                  Cancel a scheduled email
  delivrie emails reschedule <id> --at <when>  Move a scheduled email`,
  domains: `Usage:
  delivrie domains list
  delivrie domains add <name> [--region eu-west-1] [--return-path send]
  delivrie domains get <id|name>               Shows the DNS records to add
  delivrie domains verify <id|name>            Check DNS now
  delivrie domains delete <id|name> [--yes]`,
  keys: `Usage:
  delivrie keys list
  delivrie keys create <name> [--sending] [--domain <id|name>] [--inbox <id|address>]   The key is shown once; --inbox limits it to one inbox
  delivrie inboxes list [--pod <id|client_id>]
  delivrie inboxes create [username] [--address <addr>] [--name <name>] [--pod <id|client_id>]   No address: an instant name@agents.delivrie.io
  delivrie pods list
  delivrie pods create <name> [--client-id <id>]   A group of inboxes, e.g. one per customer
  delivrie keys create <name> --pod <id|client_id>   A key limited to one pod
  delivrie keys delete <id> [--yes]`,
  webhooks: `Usage:
  delivrie webhooks list
  delivrie webhooks create <https-url> --events email.delivered,email.bounced   ("*" for all)
  delivrie webhooks test <id>
  delivrie webhooks deliveries <id>`,
  templates: `Usage:
  delivrie templates list
  delivrie templates get <id|alias>
  delivrie templates import <file.html|-> [--name <name>] [--alias <alias>] [--subject <text>] [--from <sender>] [--publish]
  delivrie templates create --name <name> [--html-file <file|->] [--alias <alias>] [--subject <text>] [--from <sender>]
  delivrie templates update <id|alias> [--html-file <file|->] [--name ..] [--alias ..] [--subject ..] [--from ..]
  delivrie templates publish <id|alias>
  delivrie templates delete <id|alias> [--yes]

import keeps your HTML exactly as written. The name comes from the file (or its <title>), the alias from the file name,
and every {{variable}} in it is listed on the template. Changes stay a draft until you publish.
  delivrie templates import emails/order-shipped.html --publish
  cat welcome.html | delivrie templates import - --name Welcome --alias welcome`,
  contacts: `Usage:
  delivrie contacts list [--limit 50] [--offset 0]
  delivrie contacts add <email> [--first-name Ada] [--last-name Lovelace]
  delivrie contacts get <id|email>
  delivrie contacts delete <id|email> [--yes]`,
  suppressions: `Usage:
  delivrie suppressions list
  delivrie suppressions add <email> [<email>...]
  delivrie suppressions remove <email>`,
  init: `Usage: delivrie init [--dir <path>] [--force]

Installs Delivrie's agent skills (send-email, inbox-triage, broadcasts, domain-setup, deliverability-check, automations
and more) into .claude/skills/ in this project, where Claude Code picks them up. Other agents: point --dir at their
skills folder. Then connect the MCP server so the skills can act on your account: https://delivrie.io/docs/mcp

  --dir <path>   Where to install (default .claude/skills)
  --force        Overwrite skills you've edited

Keep them current with \`delivrie skills status\` and \`delivrie skills update\`.`,
  skills: `Usage:
  delivrie skills list                     Every published skill
  delivrie skills status [--dir <path>]    Installed skills: up to date, out of date, edited or missing
  delivrie skills update [<name>...] [--dir <path>] [--force]

update leaves skills you've edited alone unless you add --force. Skills come from https://delivrie.io/skills/index.json.`,
  logs: `Usage:
  delivrie logs list [--limit 20] [--offset 0]
  delivrie logs get <id>`,
};

/** Where the CLI reads and writes. Tests pass their own streams, environment and fetch. */
export interface RunIO {
  stdout?: NodeJS.WritableStream & { isTTY?: boolean };
  stderr?: NodeJS.WritableStream & { isTTY?: boolean };
  stdin?: Input;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}
/** Standard input, or a test's stand-in for it. */
type Input = NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => void };

/** Runs one command and resolves with its exit code. */
export async function run(argv: string[], io: RunIO = {}): Promise<number> {
  const stdout = io.stdout || process.stdout, stderr = io.stderr || process.stderr, env = io.env || process.env;
  const out = makeOut(stdout, env), err = makeOut(stderr, env);
  const print = (s: string = "") => stdout.write(s + "\n");
  const fail = (msg: string, code = 1) => { stderr.write(err.red("Error: ") + msg + "\n"); return code; };

  let flags: Flags, pos: string[];
  try { ({ flags, positionals: pos } = parseArgs(argv, { booleans: BOOLEANS, repeatable: REPEATABLE, aliases: ALIASES })); }
  catch (e: any) { return fail(e.message, 2); }
  const [cmd, sub, ...rest] = pos;
  if (flags.version) { print(VERSION); return 0; }
  if (!cmd || cmd === "help") { print(HELP[sub] || HELP.main); return 0; }
  if (flags.help) { print(HELP[cmd] || HELP.main); return 0; }

  const cfg = readConfig(env);
  const baseUrl = flags["base-url"] || env.DELIVRIE_BASE_URL || cfg.base_url || DEFAULT_BASE;
  const keyFrom = flags["api-key"] ? "--api-key" : env.DELIVRIE_API_KEY ? "DELIVRIE_API_KEY" : cfg.api_key ? configPath(env) : null;
  const key = flags["api-key"] || env.DELIVRIE_API_KEY || cfg.api_key;
  const client = (k = key) => createClient({ key: k, baseUrl, fetchImpl: io.fetch || globalThis.fetch });
  const need = () => { if (!key) throw new UsageError("No API key. Run `delivrie login`, or set DELIVRIE_API_KEY. Create one at https://delivrie.io/api-keys"); return client(); };
  const json = (v: unknown) => print(JSON.stringify(v, null, 2));
  const show = <T>(v: T, human: (v: T) => void) => (flags.json ? json(v) : human(v));
  const listOf = (r: any): any[] => (Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : []);
  const empty = (what: string) => print(out.dim(`No ${what} yet.`));
  const confirm = async (q: string) => {
    if (flags.yes) return true;
    const stdin = io.stdin || process.stdin;
    if (!stdin.isTTY) throw new UsageError(`${q} Add --yes to confirm.`);
    stderr.write(`${q} [y/N] `);
    const ans = await readLine(stdin);
    return /^y(es)?$/i.test(ans.trim());
  };
  const resolveDomain = async (api: Client, ref: string | undefined) => {
    if (!ref) throw new UsageError("Give a domain id or name");
    if (!ref.includes(".")) return ref;
    const d = listOf(await api.request("GET", "/domains")).find((x) => x.name === ref.toLowerCase());
    if (!d) throw new ApiError(404, "not_found", `No domain named ${ref} on this account`);
    return d.id;
  };

  try {
    switch (cmd) {
      // ------------------------------------------------------------ account
      case "login": {
        let k = flags["api-key"];
        if (!k) {
          const stdin = io.stdin || process.stdin;
          if (!stdin.isTTY) k = (await readAll(stdin)).trim();
          else { stderr.write("API key (from https://delivrie.io/api-keys): "); k = (await readLine(stdin, { hidden: true })).trim(); stderr.write("\n"); }
        }
        if (!/^dlv_[A-Za-z0-9_-]{8,}$/.test(k || "")) return fail("That doesn't look like a Delivrie API key (they start with dlv_).");
        const who = await checkKey(client(k));
        if (who.permission === "invalid") return fail("Delivrie didn't accept that key. Check it, or create a new one at https://delivrie.io/api-keys");
        const file = writeConfig({ ...cfg, api_key: k, ...(flags["base-url"] ? { base_url: flags["base-url"] } : {}) }, env);
        if (flags.json) return json({ saved: file, permission: who.permission }), 0;
        print(out.green("✓") + ` Logged in with a ${who.permission === "sending" ? "sending-only" : "full-access"} key. Saved to ${file}`);
        if (who.permission === "sending") print(out.dim("  Sending-only keys can send email but can't list or change domains, keys or webhooks."));
        return 0;
      }
      case "logout": {
        const had = clearConfig(env);
        print(had ? "Logged out. The saved key was removed." : "No saved key to remove.");
        if (env.DELIVRIE_API_KEY) print(out.dim("DELIVRIE_API_KEY is still set in this shell."));
        return 0;
      }
      case "whoami": {
        if (!key) return fail("Not logged in. Run `delivrie login`, or set DELIVRIE_API_KEY.");
        const who = await checkKey(client());
        if (flags.json) return json({ key_prefix: key.slice(0, 10), source: keyFrom, base_url: baseUrl, ...who }), 0;
        if (who.permission === "invalid") return fail("The key in use was rejected. Run `delivrie login` with a new one.");
        print(`${out.bold("Key")}       ${key.slice(0, 10)}… (${who.permission === "sending" ? "sending only" : "full access"})`);
        print(`${out.bold("From")}      ${keyFrom}`);
        print(`${out.bold("API")}       ${baseUrl}`);
        if (who.usage) print(`${out.bold("Plan")}      ${who.usage.plan} · ${fmtUsage(who.usage)}`);
        return 0;
      }
      case "usage": {
        const u = await need().request("GET", "/usage");
        return show(u, () => {
          print(`${out.bold("Plan")}         ${u.plan}${u.marketing_plan && u.marketing_plan !== "free" ? ` (marketing: ${u.marketing_plan})` : ""}`);
          print(`${out.bold("This month")}   ${fmtUsage(u)}`);
          print(`${out.bold("Today")}        ${num(u.emails_today)}${u.daily_limit ? ` of ${num(u.daily_limit)}` : ""}`);
          if (u.credits_emails) print(`${out.bold("Credits")}      ${num(u.credits_emails)} emails`);
        }), 0;
      }

      // ------------------------------------------------------------ sending
      case "send": {
        const api = need();
        const stdin = io.stdin || process.stdin;
        const read = async (p: string) => (p === "-" ? readAll(stdin) : fs.readFileSync(p, "utf8"));
        const splitList = (v: string[] | undefined) => (v || []).flatMap((x) => String(x).split(",")).map((x) => x.trim()).filter(Boolean);
        const to = splitList(flags.to).concat(sub && sub.includes("@") ? [sub] : []);
        if (!to.length) throw new UsageError("Add at least one --to address");
        const body: Record<string, any> = { to };
        if (flags.from) body.from = flags.from;
        if (flags.subject) body.subject = flags.subject;
        if (flags.html !== undefined) body.html = flags.html;
        if (flags["html-file"]) body.html = await read(flags["html-file"]);
        if (flags.text !== undefined) body.text = flags.text;
        if (flags["text-file"]) body.text = await read(flags["text-file"]);
        if (flags.cc) body.cc = splitList(flags.cc);
        if (flags.bcc) body.bcc = splitList(flags.bcc);
        if (flags["reply-to"]) body.reply_to = splitList(flags["reply-to"]);
        if (flags.template) body.template = { id: flags.template, ...(flags.var ? { variables: pairs(flags.var, "=", "--var") } : {}) };
        if (flags.tag) body.tags = Object.entries(pairs(flags.tag, "=", "--tag")).map(([name, value]) => ({ name, value }));
        if (flags.header) body.headers = pairs(flags.header, ":", "--header");
        if (flags.schedule) body.scheduled_at = flags.schedule;
        if (flags.attach) body.attachments = flags.attach.map((p: string) => ({ filename: path.basename(p), content: fs.readFileSync(p).toString("base64") }));
        if (!body.template && body.html === undefined && body.text === undefined) throw new UsageError("Add a body: --html, --html-file, --text, --text-file or --template");
        if (!body.template && !body.subject) throw new UsageError("Add a --subject");
        const r = await api.request("POST", "/emails", body, { idempotencyKey: flags["idempotency-key"] || randomUUID() });
        if (flags.json) return json(r), 0;
        if (flags.quiet) return print(r.id), 0;
        print(out.green("✓") + ` ${body.scheduled_at ? "Scheduled" : "Sent"} ${out.bold(r.id)} to ${to.join(", ")}`);
        print(out.dim(`  Track it: delivrie emails get ${r.id}`));
        return 0;
      }
      case "emails": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", flags.received ? "/emails/received" : "/emails", undefined, { query: { limit: flags.limit || 20, offset: flags.offset } });
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty(flags.received ? "received emails" : "emails");
            print(out.table(rows, [
              { label: "ID", get: (e) => e.id },
              { label: "STATUS", get: (e) => out.statusColor(e.last_event || e.status || (flags.received ? "received" : "")) },
              { label: flags.received ? "FROM" : "TO", get: (e) => trunc(flags.received ? e.from : list(e.to), 32) },
              { label: "SUBJECT", get: (e) => trunc(e.subject, 40) },
              { label: "WHEN", get: (e) => when(e.scheduled_at && /scheduled/.test(e.last_event || e.status) ? e.scheduled_at : e.created_at) },
            ]));
          }), 0;
        }
        const id = need1(rest[0], "email id");
        if (sub === "get") {
          const e = await api.request("GET", `/emails/${enc(id)}`);
          return show(e, () => {
            print(`${out.bold(e.subject || "(no subject)")}  ${out.statusColor(e.last_event)}`);
            print(`${out.dim("ID")}       ${e.id}`);
            print(`${out.dim("From")}     ${e.from}`);
            print(`${out.dim("To")}       ${list(e.to)}`);
            if (e.cc?.length) print(`${out.dim("Cc")}       ${list(e.cc)}`);
            print(`${out.dim("Created")}  ${when(e.created_at)}`);
            if (e.scheduled_at) print(`${out.dim("Sends")}    ${e.scheduled_at}`);
            if (e.error) print(`${out.dim("Error")}    ${out.red(e.error)}`);
            if (e.events?.length) { print(""); print(out.dim("Events")); for (const ev of e.events) print(`  ${when(ev.created_at).padEnd(17)} ${out.statusColor(ev.type.replace(/^email\./, ""))}`); }
          }), 0;
        }
        if (sub === "cancel") { const r = await api.request("POST", `/emails/${enc(id)}/cancel`); return show(r, () => print(out.green("✓") + ` Canceled ${id}`)), 0; }
        if (sub === "reschedule") {
          if (!flags.at) throw new UsageError("Add --at <when>, like --at \"in 2 hours\" or an ISO time");
          const r = await api.request("PATCH", `/emails/${enc(id)}`, { scheduled_at: flags.at });
          return show(r, () => print(out.green("✓") + ` ${id} now sends ${flags.at}`)), 0;
        }
        throw new UsageError(`Unknown: emails ${sub}. Try delivrie emails --help`);
      }

      // ------------------------------------------------------------ setup
      case "domains": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/domains");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("domains") || print(out.dim("Add one: delivrie domains add example.com"));
            print(out.table(rows, [{ label: "ID", get: (d) => d.id }, { label: "NAME", get: (d) => d.name }, { label: "STATUS", get: (d) => out.statusColor(d.status) }, { label: "REGION", get: (d) => d.region_label || d.region }, { label: "ADDED", get: (d) => when(d.created_at) }]));
          }), 0;
        }
        if (sub === "add") {
          const name = need1(rest[0], "domain name");
          const d = await api.request("POST", "/domains", { name, ...(flags.region ? { region: flags.region } : {}), ...(flags["return-path"] ? { return_path: flags["return-path"] } : {}) });
          return show(d, () => { print(out.green("✓") + ` Added ${out.bold(d.name)} (${d.id}). Add these DNS records, then run: delivrie domains verify ${d.name}`); print(""); printRecords(d); }), 0;
        }
        const id = await resolveDomain(api, rest[0]);
        if (sub === "get") { const d = await api.request("GET", `/domains/${enc(id)}`); return show(d, () => { print(`${out.bold(d.name)}  ${out.statusColor(d.status)}  ${out.dim(d.id)}`); print(""); printRecords(d); }), 0; }
        if (sub === "verify") {
          const d = await api.request("POST", `/domains/${enc(id)}/verify`);
          return show(d, () => { print(`${out.bold(d.name)}: ${out.statusColor(d.status)}`); if (d.status !== "verified") { print(""); printRecords(d); print(""); print(out.dim("DNS changes can take a few minutes to show up. Run verify again later.")); } }), 0;
        }
        if (sub === "delete") {
          if (!(await confirm(`Delete ${rest[0]}? Emails can't be sent from it afterwards.`))) return print("Kept it."), 0;
          const r = await api.request("DELETE", `/domains/${enc(id)}`);
          return show(r, () => print(out.green("✓") + ` Deleted ${rest[0]}`)), 0;
        }
        throw new UsageError(`Unknown: domains ${sub}. Try delivrie domains --help`);
      }
      case "pods": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/pods");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("pods");
            print(out.table(rows, [{ label: "ID", get: (k) => k.id }, { label: "NAME", get: (k) => k.name }, { label: "CLIENT ID", get: (k) => k.client_id || out.dim("-") }, { label: "INBOXES", get: (k) => String(k.inbox_count ?? 0) }]));
          }), 0;
        }
        if (sub === "create") {
          const name = need1(rest[0], "pod name");
          const r = await api.request("POST", "/pods", { name, ...(flags["client-id"] ? { client_id: String(flags["client-id"]) } : {}) });
          return show(r, () => print(out.green("✓") + ` Created pod ${out.bold(r.name)} (${r.id}).`)), 0;
        }
        throw new Error(`Unknown pods command: ${sub}. Try: delivrie pods list | create <name>`);
      }
      case "inboxes": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/inboxes" + (flags.pod ? `?pod=${encodeURIComponent(String(flags.pod))}` : ""));
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("inboxes");
            print(out.table(rows, [{ label: "ID", get: (k) => k.id }, { label: "ADDRESS", get: (k) => k.address }, { label: "NAME", get: (k) => k.name }]));
          }), 0;
        }
        if (sub === "create") {
          const body: Record<string, any> = {};
          if (flags.address) body.address = String(flags.address); else if (rest[0]) body.username = rest[0];
          if (flags.name) body.name = String(flags.name);
          if (flags.pod) body.pod = String(flags.pod);
          const r = await api.request("POST", "/inboxes", body);
          return show(r, () => print(out.green("✓") + ` Created ${out.bold(r.address)} (${r.id}). Mail to it lands in the inbox.`)), 0;
        }
        throw new Error(`Unknown inboxes command: ${sub}. Try: delivrie inboxes list | create [username]`);
      }
      case "keys": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/api-keys");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("API keys");
            print(out.table(rows, [{ label: "ID", get: (k) => k.id }, { label: "NAME", get: (k) => k.name }, { label: "KEY", get: (k) => (k.prefix || "") + "…" }, { label: "ACCESS", get: (k) => k.permission }, { label: "LAST USED", get: (k) => (k.last_used_at ? when(k.last_used_at) : out.dim("never")) }]));
          }), 0;
        }
        if (sub === "create") {
          const name = need1(rest[0], "key name");
          const body: Record<string, any> = { name, permission: flags.sending ? "sending_access" : "full_access" };
          if (flags.domain) body.domain_id = await resolveDomain(api, flags.domain);
          if (flags.inbox) body.inbox = String(flags.inbox);
          if (flags.pod) body.pod = String(flags.pod);
          const r = await api.request("POST", "/api-keys", body);
          return show(r, () => { print(out.green("✓") + ` Created ${out.bold(name)} (${r.id}). Copy it now, it's only shown once:`); print(""); print("  " + out.bold(r.token)); print(""); }), 0;
        }
        if (sub === "delete") {
          const id = need1(rest[0], "key id");
          if (!(await confirm(`Delete key ${id}? Anything using it stops working.`))) return print("Kept it."), 0;
          const r = await api.request("DELETE", `/api-keys/${enc(id)}`);
          return show(r, () => print(out.green("✓") + ` Deleted ${id}`)), 0;
        }
        throw new UsageError(`Unknown: keys ${sub}. Try delivrie keys --help`);
      }
      case "webhooks": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/webhooks");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("webhooks");
            print(out.table(rows, [{ label: "ID", get: (w) => w.id }, { label: "ENDPOINT", get: (w) => trunc(w.endpoint, 44) }, { label: "EVENTS", get: (w) => trunc(list(w.events), 40) }, { label: "STATUS", get: (w) => out.statusColor(w.status) }]));
          }), 0;
        }
        if (sub === "create") {
          const endpoint = need1(rest[0], "endpoint URL");
          const events = (flags.events as string[] || []).flatMap((e) => e.split(",")).map((e) => e.trim()).filter(Boolean);
          if (!events.length) throw new UsageError("Add --events, like --events email.delivered,email.bounced (or \"*\" for all)");
          const r = await api.request("POST", "/webhooks", { endpoint, events });
          return show(r, () => { print(out.green("✓") + ` Created ${r.id}. Its signing secret (shown once):`); print(""); print("  " + out.bold(r.signing_secret)); print(""); print(out.dim("  Verify requests with it: https://delivrie.io/docs/webhooks")); }), 0;
        }
        const id = need1(rest[0], "webhook id");
        if (sub === "test") { const r = await api.request("POST", `/webhooks/${enc(id)}/test`); return show(r, () => print(out.green("✓") + ` Sent a test event to ${id}${r?.status_code ? ` (endpoint answered ${r.status_code})` : ""}`)), 0; }
        if (sub === "deliveries") {
          const r = await api.request("GET", `/webhooks/${enc(id)}/events`);
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("deliveries");
            print(out.table(rows, [{ label: "ID", get: (d) => d.id }, { label: "EVENT", get: (d) => d.event_type }, { label: "RESULT", get: (d) => (d.delivered ? out.green("delivered") : out.red("failing")) }, { label: "HTTP", get: (d) => d.status_code ?? "" }, { label: "TRIES", get: (d) => d.attempts }, { label: "WHEN", get: (d) => when(d.created_at) }]));
          }), 0;
        }
        throw new UsageError(`Unknown: webhooks ${sub}. Try delivrie webhooks --help`);
      }
      case "templates": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/templates");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("templates");
            print(out.table(rows, [{ label: "ID", get: (t) => t.id }, { label: "NAME", get: (t) => trunc(t.name, 36) }, { label: "ALIAS", get: (t) => t.alias || "" }, { label: "STATUS", get: (t) => out.statusColor(t.status) }, { label: "UPDATED", get: (t) => when(t.updated_at) }]));
          }), 0;
        }
        const stdin = io.stdin || process.stdin;
        const readHtml = async (p: string) => (p === "-" ? readAll(stdin) : fs.readFileSync(p, "utf8"));
        const varsIn = (html: string) => [...new Set([...html.matchAll(/\{\{\{?\s*([a-zA-Z_]\w*)/g)].map((m) => m[1]))];
        const fields = (body: Record<string, any>) => { for (const k of ["name", "alias", "subject", "from"]) if (typeof flags[k] === "string") body[k] = flags[k]; return body; };
        if (sub === "import" || sub === "create") {
          const file = sub === "import" ? need1(rest[0], "HTML file (or - to read stdin)") : flags["html-file"];
          if (sub === "create" && !flags.name) throw new UsageError("Give the template a --name");
          const html = file ? await readHtml(file) : undefined;
          if (sub === "import" && !html?.trim()) throw new UsageError("That file is empty");
          const base = file && file !== "-" ? path.basename(file).replace(/\.html?$/i, "") : "";
          const title = html?.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
          const body: Record<string, any> = { name: title || base.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) || "Imported template" };
          if (base) body.alias = base.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
          if (title) body.subject = title;
          if (html !== undefined) { body.html = html; body.variables = varsIn(html).map((name) => ({ name, type: "string" })); }
          fields(body);
          const t = await api.request("POST", "/templates", body);
          let pub: any = null;
          if (flags.publish) pub = await api.request("POST", `/templates/${enc(t.id)}/publish`);
          const kb = html ? Math.max(1, Math.round(Buffer.byteLength(html) / 1024)) : 0;
          const warn: string[] = [];
          if (html && /<link\b[^>]*rel=["']?stylesheet/i.test(html)) warn.push("It links an external stylesheet. Gmail and Outlook ignore those, so move the styles inline.");
          if (kb > 102) warn.push(`It's ${kb} KB. Gmail cuts emails off at 102 KB.`);
          return show({ ...t, ...(pub ? { published_version: pub.version } : {}), variables: body.variables?.map((v: any) => v.name) || [] }, () => {
            print(out.green("✓") + ` ${sub === "import" ? "Imported" : "Created"} ${out.bold(body.name)}  ${out.dim(t.id)}`);
            if (body.alias) print(`${out.dim("Alias")}      ${body.alias}`);
            if (body.variables?.length) print(`${out.dim("Variables")}  ${body.variables.map((v: any) => v.name).join(", ")}`);
            for (const w of warn) print(out.yellow("!") + " " + w);
            print(pub ? `${out.green("✓")} Published v${pub.version}. Send it with --template ${body.alias || t.id}` : out.dim(`Draft. Publish with: delivrie templates publish ${body.alias || t.id}`));
          }), 0;
        }
        const id = need1(rest[0], "template id or alias");
        if (sub === "update") {
          const body = fields({});
          if (flags["html-file"]) { body.html = await readHtml(flags["html-file"]); body.variables = varsIn(body.html).map((name) => ({ name, type: "string" })); }
          if (!Object.keys(body).length) throw new UsageError("Nothing to change. Pass --html-file, --name, --alias, --subject or --from");
          const t = await api.request("GET", `/templates/${enc(id)}`);
          const r = await api.request("PATCH", `/templates/${enc(t.id)}`, body);
          return show(r, () => { print(out.green("✓") + ` Updated ${t.name}`); if (r.note) print(out.dim(r.note)); }), 0;
        }
        if (sub === "delete") {
          if (!(await confirm(`Delete template ${id}? API calls that use it will fail.`))) return print("Kept it."), 0;
          const t = await api.request("GET", `/templates/${enc(id)}`);
          const r = await api.request("DELETE", `/templates/${enc(t.id)}`);
          return show(r, () => print(out.green("✓") + ` Deleted ${t.name}`)), 0;
        }
        if (sub === "get") { const t = await api.request("GET", `/templates/${enc(id)}`); return show(t, () => { print(`${out.bold(t.name)}  ${out.statusColor(t.status)}  ${out.dim(t.id)}`); if (t.alias) print(`${out.dim("Alias")}    ${t.alias}`); if (t.subject) print(`${out.dim("Subject")}  ${t.subject}`); if (t.from) print(`${out.dim("From")}     ${t.from}`); if (t.variables?.length) print(`${out.dim("Variables")} ${t.variables.map((v: any) => v.name || v.key).join(", ")}`); if (typeof t.content?.raw === "string") print(`${out.dim("Format")}   HTML, sent as written`); }), 0; }
        if (sub === "publish") { const t = await api.request("POST", `/templates/${enc(id)}/publish`); return show(t, () => print(out.green("✓") + ` Published ${t.name || id}`)), 0; }
        throw new UsageError(`Unknown: templates ${sub}. Try delivrie templates --help`);
      }

      // ------------------------------------------------------------ audience, logs
      case "contacts": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/contacts", undefined, { query: { limit: flags.limit || 50, offset: flags.offset } });
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("contacts");
            print(out.table(rows, [{ label: "EMAIL", get: (c) => c.email }, { label: "NAME", get: (c) => [c.first_name, c.last_name].filter(Boolean).join(" ") }, { label: "SUBSCRIBED", get: (c) => (c.unsubscribed ? out.red("no") : out.green("yes")) }, { label: "ADDED", get: (c) => when(c.created_at) }]));
          }), 0;
        }
        const ref = need1(rest[0], "contact email or id");
        if (sub === "add") { const r = await api.request("POST", "/contacts", { email: ref, ...(flags["first-name"] ? { first_name: flags["first-name"] } : {}), ...(flags["last-name"] ? { last_name: flags["last-name"] } : {}) }); return show(r, () => print(out.green("✓") + ` Added ${ref} (${r.id})`)), 0; }
        if (sub === "get") { const c = await api.request("GET", `/contacts/${enc(ref)}`); return show(c, () => { print(`${out.bold(c.email)}  ${c.unsubscribed ? out.red("unsubscribed") : out.green("subscribed")}`); const name = [c.first_name, c.last_name].filter(Boolean).join(" "); if (name) print(`${out.dim("Name")}     ${name}`); print(`${out.dim("ID")}       ${c.id}`); print(`${out.dim("Added")}    ${when(c.created_at)}`); for (const [k, v] of Object.entries(c.properties || {})) print(`${out.dim(k.padEnd(8))} ${v}`); }), 0; }
        if (sub === "delete") {
          if (!(await confirm(`Delete contact ${ref}?`))) return print("Kept it."), 0;
          const r = await api.request("DELETE", `/contacts/${enc(ref)}`);
          return show(r, () => print(out.green("✓") + ` Deleted ${ref}`)), 0;
        }
        throw new UsageError(`Unknown: contacts ${sub}. Try delivrie contacts --help`);
      }
      case "suppressions": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/suppressions");
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("suppressed addresses");
            print(out.table(rows, [{ label: "EMAIL", get: (s) => s.email }, { label: "REASON", get: (s) => s.reason }, { label: "SINCE", get: (s) => when(s.created_at) }]));
          }), 0;
        }
        if (sub === "add") {
          const emails = rest.flatMap((e) => e.split(",")).map((e) => e.trim()).filter(Boolean);
          if (!emails.length) throw new UsageError("Give one or more email addresses");
          const r = await api.request("POST", "/suppressions", emails.length === 1 ? { email: emails[0] } : { emails });
          return show(r, () => print(out.green("✓") + ` Suppressed ${emails.join(", ")}. Delivrie won't send to ${emails.length === 1 ? "it" : "them"}.`)), 0;
        }
        if (sub === "remove") { const e = need1(rest[0], "email address"); const r = await api.request("DELETE", `/suppressions/${enc(e)}`); return show(r, () => print(out.green("✓") + ` ${e} can receive email again`)), 0; }
        throw new UsageError(`Unknown: suppressions ${sub}. Try delivrie suppressions --help`);
      }
      case "logs": {
        const api = need();
        if (sub === "list" || !sub) {
          const r = await api.request("GET", "/logs", undefined, { query: { limit: flags.limit || 20, offset: flags.offset } });
          return show(r, () => {
            const rows = listOf(r);
            if (!rows.length) return empty("API requests");
            print(out.table(rows, [{ label: "ID", get: (l) => l.id }, { label: "REQUEST", get: (l) => `${l.method} ${l.endpoint}` }, { label: "STATUS", get: (l) => (l.status >= 400 ? out.red(l.status) : out.green(l.status)) }, { label: "CLIENT", get: (l) => trunc(l.user_agent, 24) }, { label: "WHEN", get: (l) => when(l.created_at) }]));
          }), 0;
        }
        if (sub === "get") { const l = await api.request("GET", `/logs/${enc(need1(rest[0], "log id"))}`); return json(l), 0; }
        throw new UsageError(`Unknown: logs ${sub}. Try delivrie logs --help`);
      }
      // ------------------------------------------------------------ agent skills
      case "init":
      case "skills": {
        const action = cmd === "init" ? "init" : sub || "status";
        const dir = path.resolve(flags.dir || ".claude/skills");
        const base = (env.DELIVRIE_SKILLS_URL || "https://delivrie.io/skills").replace(/\/$/, "");
        const fetchImpl = io.fetch || globalThis.fetch;
        const get = async (url: string) => {
          const r = await fetchImpl(url, { headers: { "user-agent": `delivrie-cli/${VERSION}` } });
          if (!r.ok) throw new ApiError(r.status, "skills_unavailable", `Couldn't download ${url} (${r.status})`);
          return r;
        };
        type SkillFile = { path: string; sha256: string; url: string };
        type Skill = { name: string; description: string; sha256: string; url: string; files: (SkillFile | string)[] };
        const index: { version: string; skills: Skill[] } = (await (await get(`${base}/index.json`)).json()) as any;
        // Older indexes listed file names only (SKILL.md); newer ones list every file with its hash.
        const filesOf = (s: Skill): SkillFile[] => s.files.map((f) => typeof f === "string" ? { path: f, sha256: s.sha256, url: f === "SKILL.md" ? s.url : `${base}/${s.name}/${f}` } : f);
        const manifestPath = path.join(dir, ".delivrie.json");
        type Entry = { sha256: string; files: string[] };
        const manifest: { version?: string; skills: Record<string, Entry | string> } = (() => { try { return JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch { return { skills: {} }; } })();
        manifest.skills ||= {};
        const entry = (n: string): Entry | null => { const e = manifest.skills[n]; return !e ? null : typeof e === "string" ? { sha256: e, files: ["SKILL.md"] } : e; };
        const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
        const safe = (n: string, rel: string) => {
          const p = path.resolve(dir, n, rel);
          if (!p.startsWith(path.resolve(dir, n) + path.sep)) throw new UsageError(`Refusing to write outside ${dir}: ${rel}`);
          return p;
        };
        const combinedOf = (files: { path: string; sha256: string }[]) => sha(files.map((f) => `${f.path}:${f.sha256}\n`).join(""));
        // The hash of what's on disk for these files (missing files count as changed).
        const localHash = (n: string, files: string[], legacy: boolean) => {
          if (legacy) return fs.existsSync(safe(n, "SKILL.md")) ? sha(fs.readFileSync(safe(n, "SKILL.md"))) : "";
          return combinedOf(files.map((f) => ({ path: f, sha256: fs.existsSync(safe(n, f)) ? sha(fs.readFileSync(safe(n, f))) : "missing" })));
        };
        // Each installed skill: missing, current, outdated (Delivrie published a newer one), edited (changed locally).
        const state = (s: Skill) => {
          if (!fs.existsSync(safe(s.name, "SKILL.md"))) return "missing";
          const e = entry(s.name), legacy = !!e && typeof manifest.skills[s.name] === "string";
          if (e && localHash(s.name, e.files, legacy) !== e.sha256) return "edited";
          const remote = filesOf(s);
          return localHash(s.name, remote.map((f) => f.path), false) === combinedOf(remote) ? "current" : "outdated";
        };
        const install = async (names: string[]) => {
          const done: string[] = [], kept: string[] = [];
          for (const s of index.skills.filter((x) => names.includes(x.name))) {
            const st = state(s), files = filesOf(s);
            if (st === "current") { manifest.skills[s.name] = { sha256: combinedOf(files), files: files.map((f) => f.path) }; continue; }
            if (st === "edited" && !flags.force) { kept.push(s.name); continue; }
            // Download every file first (8 at a time), so a failed download leaves the installed copy untouched.
            const bodies: [SkillFile, Buffer][] = new Array(files.length);
            let next = 0;
            await Promise.all(Array.from({ length: Math.min(8, files.length) }, async () => {
              while (next < files.length) { const i = next++; bodies[i] = [files[i], Buffer.from(await (await get(files[i].url)).arrayBuffer())]; }
            }));
            // Remove files an older version had that this one doesn't.
            for (const old of entry(s.name)?.files || []) if (!files.some((f) => f.path === old)) fs.rmSync(safe(s.name, old), { force: true });
            for (const [f, body] of bodies) { const p = safe(s.name, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); }
            manifest.skills[s.name] = { sha256: combinedOf(bodies.map(([f, b]) => ({ path: f.path, sha256: sha(b) }))), files: files.map((f) => f.path) };
            done.push(s.name);
          }
          manifest.version = index.version;
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
          return { done, kept };
        };
        const rel = path.relative(process.cwd(), dir) || ".";

        if (action === "list") {
          return show(index, () => { print(out.table(index.skills, [{ label: "SKILL", get: (s) => s.name }, { label: "WHAT IT DOES", get: (s) => trunc(s.description.split(". Use when")[0], 90) }])); }), 0;
        }
        if (action === "init" || action === "update") {
          const want = action === "update" && rest.length ? rest : action === "update" ? Object.keys(manifest.skills).filter((n) => index.skills.some((s) => s.name === n)) : index.skills.map((s) => s.name);
          const unknown = want.filter((n) => !index.skills.some((s) => s.name === n));
          if (unknown.length) throw new UsageError(`No skill named ${unknown.join(", ")}. Run delivrie skills list`);
          if (action === "update" && !want.length) return fail("No Delivrie skills installed here. Run `delivrie init` first.");
          const r = await install(want);
          if (flags.json) return json({ dir, version: index.version, installed: r.done, kept_edited: r.kept }), 0;
          if (r.done.length) print(out.green("✓") + ` ${action === "init" ? "Installed" : "Updated"} ${r.done.length} skill${r.done.length === 1 ? "" : "s"} in ${rel}: ${r.done.join(", ")}`);
          else print(out.green("✓") + ` Skills in ${rel} are up to date (${index.version}).`);
          if (r.kept.length) print(out.yellow("!") + ` Kept your edits to ${r.kept.join(", ")}. Add --force to replace them.`);
          if (action === "init") {
            print("");
            print("Next: connect the MCP server so the skills can work with your account.");
            print(out.dim("  Claude Code:  claude mcp add --transport http delivrie https://delivrie.io/api/mcp"));
            print(out.dim("  Or the plugin, which includes both:  /plugin marketplace add bysurce/delivrie"));
            print(out.dim("  Then try: \"Why are emails to Outlook bouncing this week?\""));
          }
          return 0;
        }
        if (action === "status") {
          const rows = index.skills.map((s) => ({ name: s.name, status: state(s), tracked: !!manifest.skills[s.name] }))
            .filter((r) => r.status !== "missing" || Object.keys(manifest.skills).length);
          if (flags.json) return json({ dir, latest: index.version, installed: manifest.version || null, skills: rows }), 0;
          if (!rows.length) { print(`No Delivrie skills in ${rel}. Run ${out.bold("delivrie init")} to install them.`); return 0; }
          const label: Record<string, string> = { current: out.green("up to date"), outdated: out.yellow("update available"), edited: out.yellow("edited locally"), missing: out.dim("not installed") };
          print(out.table(rows, [{ label: "SKILL", get: (r) => r.name }, { label: "STATUS", get: (r) => label[r.status] }]));
          const n = rows.filter((r) => r.status === "outdated" || r.status === "missing").length;
          print(n ? `\n${n} to install or update. Run ${out.bold("delivrie skills update")}${rows.some((r) => r.status === "missing") ? ` (or ${out.bold("delivrie init")} for new ones)` : ""}.` : `\nAll up to date (${index.version}).`);
          return 0;
        }
        throw new UsageError(`Unknown: skills ${action}. Try delivrie skills --help`);
      }
      default:
        return fail(`Unknown command "${cmd}". Run delivrie --help to see them all.`, 2);
    }
  } catch (e: any) {
    if (e instanceof UsageError) return fail(e.message, 2);
    if (e instanceof ApiError) {
      if (flags.json) { stdout.write(JSON.stringify({ error: { statusCode: e.status, name: e.code, message: e.message } }, null, 2) + "\n"); return 1; }
      const hint = e.status === 401 ? " Run `delivrie login` with a valid key." : e.code === "restricted_api_key" ? " This needs a full-access key." : "";
      return fail(`${e.message}${hint}`);
    }
    if (e?.code === "ENOENT") return fail(`File not found: ${e.path}`);
    return fail(e?.message || String(e));
  }

  function printRecords(d: any) {
    const recs: any[] = d.records || [];
    if (!recs.length) return;
    print(out.table(recs, [{ label: "TYPE", get: (r) => r.type }, { label: "NAME", get: (r) => r.name }, { label: "VALUE", get: (r) => (r.priority != null ? `${r.priority} ` : "") + r.value }, { label: "STATUS", get: (r) => out.statusColor(r.status) }]));
  }
}

// A sending-only key gets 403 from /usage; a bad key gets 401.
async function checkKey(api: Client): Promise<{ permission: "full" | "sending" | "invalid"; usage?: any }> {
  try { const usage = await api.request("GET", "/usage"); return { permission: "full", usage }; }
  catch (e) {
    if (e instanceof ApiError && e.status === 403) return { permission: "sending" };
    if (e instanceof ApiError && e.status === 401) return { permission: "invalid" };
    throw e;
  }
}

const enc = encodeURIComponent;
const num = (n: unknown) => Number(n || 0).toLocaleString("en-US");
const trunc = (v: unknown, n: number) => { const s = String(v ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const fmtUsage = (u: any) => `${num(u.emails_this_month)}${u.monthly_allowance ? ` of ${num(u.monthly_allowance)}` : ""} emails this month`;
function need1<T>(v: T | undefined, what: string): T { if (!v) throw new UsageError(`Give the ${what}`); return v; }
function pairs(items: string[], sep: string, flag: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const it of items) { const i = it.indexOf(sep); if (i < 1) throw new UsageError(`${flag} expects name${sep}value, got "${it}"`); o[it.slice(0, i).trim()] = it.slice(i + 1).trim(); }
  return o;
}
function readAll(stream: Input): Promise<string> {
  return new Promise((resolve, reject) => { let s = ""; stream.setEncoding?.("utf8"); stream.on("data", (c: string) => (s += c)); stream.on("end", () => resolve(s)); stream.on("error", reject); });
}
function readLine(stream: Input, { hidden = false }: { hidden?: boolean } = {}): Promise<string> {
  return new Promise((resolve) => {
    let s = "";
    const raw = hidden && typeof stream.setRawMode === "function";
    if (raw) stream.setRawMode!(true);
    stream.resume(); stream.setEncoding?.("utf8");
    const onData = (chunk: string | Buffer) => {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n") { done(); return; }
        if (ch === "\u0003") { done(); process.exit(130); }
        if (ch === "\u007f") s = s.slice(0, -1); else s += ch;
      }
    };
    const done = () => { stream.off("data", onData); if (raw) stream.setRawMode!(false); stream.pause(); resolve(s); };
    stream.on("data", onData);
  });
}
