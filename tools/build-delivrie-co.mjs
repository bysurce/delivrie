// Builds the delivrie.co site: the delivrie.io home page's nav, hero and footer, as a standalone static page.
// Assets it needs are copied next to it; every other link points at https://delivrie.io.
//
//   node scripts/build.mjs && node tools/build-delivrie-co.mjs   → sites/delivrie-co/
//
// The Vercel project for delivrie.co serves sites/delivrie-co as-is (no build step).

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "out");
const DEST = join(ROOT, "sites/delivrie-co");
const MAIN = "https://delivrie.io";

const src = readFileSync(join(OUT, "index.html"), "utf8");
const cut = (from, to, inclusiveTo = true) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`markup changed: couldn't find ${from} … ${to}`);
  return src.slice(a, inclusiveTo ? b + to.length : b);
};

const head = cut("<!doctype html>", "</head>");
const nav = cut('<div class="w-nav-bar">', '<section class="w-hero">', false);
const hero = cut('<section class="w-hero">', "</section>");
const foot = cut('<footer class="w-foot">', "</footer>");

let html = `${head}
<body class="w-site">
${nav}${hero}
${foot}
<script src="/web.js?v=3" defer></script>
</body>
</html>
`;

// Local files this page loads (kept on delivrie.co) vs. pages it links to (sent to delivrie.io).
const isAsset = (p) => /^\/(assets\/|web\.(css|js)|favicon\.ico|site\.webmanifest)/.test(p);
const assets = new Set(["/web.css", "/web.js"]);
html = html.replace(/\b(href|src)="(\/[^"]*)"/g, (_m, attr, url) => {
  const path = url.split(/[?#]/)[0];
  if (isAsset(path)) { assets.add(path); return `${attr}="${url}"`; }
  return `${attr}="${MAIN}${url === "/" ? "" : url}"`;
});
for (const m of readFileSync(join(OUT, "web.css"), "utf8").matchAll(/url\("?(\/[^")]+)"?\)/g)) assets.add(m[1].split(/[?#]/)[0]);

rmSync(DEST, { recursive: true, force: true });
mkdirSync(DEST, { recursive: true });
writeFileSync(join(DEST, "index.html"), html);
const missing = [];
for (const a of assets) {
  const from = join(OUT, a);
  if (!existsSync(from)) { missing.push(a); continue; }
  mkdirSync(dirname(join(DEST, a)), { recursive: true });
  cpSync(from, join(DEST, a));
}
// web.js also loads the chat widget and the status badge from delivrie.io's own paths.
const js = join(DEST, "web.js");
writeFileSync(js, readFileSync(js, "utf8").replace(/"\/(app|api)\//g, `"${MAIN}/$1/`));
writeFileSync(join(DEST, "vercel.json"), JSON.stringify({ cleanUrls: true, trailingSlash: false }, null, 2) + "\n");
console.log(`delivrie.co: index.html + ${assets.size - missing.length} assets → sites/delivrie-co${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
