// Fails if any edge function file can't be parsed (the deploy tool doesn't catch this; the function then won't boot).
// Run: node tools/check-functions.mjs   (needs the "typescript" package)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let ts;
try { ts = require("typescript"); } catch { ts = require(path.join(spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim(), "typescript")); }

const root = new URL("../supabase/functions/", import.meta.url).pathname;
const files = fs.readdirSync(root, { recursive: true }).filter((f) => /\.(ts|js)$/.test(f)).map((f) => path.join(root, f));
const tmp = fs.mkdtempSync(path.join((await import("node:os")).tmpdir(), "fn-check-"));
let bad = 0;
for (const f of files) {
  const out = ts.transpileModule(fs.readFileSync(f, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const t = path.join(tmp, "x.mjs"); fs.writeFileSync(t, out);
  const r = spawnSync(process.execPath, ["--check", t], { encoding: "utf8" });
  if (r.status) { bad++; console.log(`FAIL ${path.relative(root, f)}\n${r.stderr.split("\n").slice(0, 5).join("\n")}`); }
}
console.log(bad ? `${bad} file(s) won't parse` : `${files.length} function files parse`);

// Every yellow part of the system emails needs its picture (tools/build_email_art.mjs), or Gmail on iPhone recolours it.
const art = fs.readFileSync(path.join(root, "_shared/email-art.ts"), "utf8");
const emails = files.map((f) => fs.readFileSync(f, "utf8")).join("\n");
const cl = fs.readFileSync(path.join(root, "delivrie/changelog-data.ts"), "utf8");
const need = [
  ...[...emails.matchAll(/button\("([^"]+)"/g)].map((m) => `btn:${m[1]}`),
  ...[...cl.matchAll(/"tags": \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => `tag:${x[1].toUpperCase()}`)),
  "tick:", "great:", "fill:", "step:1", "tag:NEW",
];
const missing = [...new Set(need)].filter((k) => !art.includes(JSON.stringify(k) + ":"));
if (missing.length) { bad++; console.log(`Email pictures missing (run node tools/build_email_art.mjs): ${missing.join(", ")}`); }
process.exit(bad ? 1 : 0);
