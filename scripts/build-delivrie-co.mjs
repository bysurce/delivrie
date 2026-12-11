// Builds out/co.html, the page delivrie.co shows: the delivrie.io home page's nav, hero and footer.
// Runs after scripts/build.mjs (npm run build). middleware.ts serves it at delivrie.co/ and sends every other
// delivrie.co page to delivrie.io. Assets and /api load from the same deployment, so their paths stay relative;
// page links point at https://delivrie.io.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(new URL("..", import.meta.url).pathname, "out");
const MAIN = "https://delivrie.io";

const src = readFileSync(join(OUT, "index.html"), "utf8");
const cut = (from, to, inclusiveTo = true) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`delivrie.co: home page markup changed, couldn't find ${from} … ${to}`);
  return src.slice(a, inclusiveTo ? b + to.length : b);
};

let html = `${cut("<!doctype html>", "</head>")}
<body class="w-site">
${cut('<div class="w-nav-bar">', '<section class="w-hero">', false)}${cut('<section class="w-hero">', "</section>")}
${cut('<footer class="w-foot">', "</footer>")}
<script src="/web.js?v=3" defer></script>
</body>
</html>
`;

// Files the page loads stay relative (served from this deployment on delivrie.co); page links go to delivrie.io.
const isAsset = (p) => /^\/(assets\/|web\.(css|js)|favicon\.ico|site\.webmanifest)/.test(p);
html = html.replace(/\b(href|src)="(\/[^"]*)"/g, (m, attr, url) =>
  isAsset(url.split(/[?#]/)[0]) ? m : `${attr}="${MAIN}${url === "/" ? "" : url}"`);

writeFileSync(join(OUT, "co.html"), html);
console.log("Built out/co.html for delivrie.co");
