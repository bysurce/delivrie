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

// delivrie.co has its own look: the same stylesheet recoloured blue (accents, hero glow) on navy-tinted surfaces.
// Status colours (green, red, amber) stay as they are.
const BLUE = [
  ["#fde050", "#5b9bff"], ["#fbc53e", "#3b82f6"], ["#f7a531", "#2563eb"], ["#f28c28", "#1d4ed8"],
  ["#2e2408", "#0b1c3d"], ["#6e5412", "#163a7a"],
  ["#141414", "#06122b"],
  ["#0a0b0d", "#070b14"], ["#0b0c0f", "#090e1a"], ["#0e0f13", "#0b1120"], ["#101116", "#0d1424"], ["#121318", "#0f1524"],
  ["#17181e", "#131b2e"], ["#1c1d24", "#18203a"], ["#1e1f26", "#1a2238"], ["#25262e", "#222c48"], ["#2a2b33", "#28324f"], ["#2a2d38", "#2a3556"],
];
let css = readFileSync(join(OUT, "web.css"), "utf8");
for (const [from, to] of BLUE) css = css.replace(new RegExp(from, "gi"), to);
css = css.replace(/rgba\(\s*253\s*,\s*224\s*,\s*80\s*,/g, "rgba(91,155,255,");
writeFileSync(join(OUT, "co.css"), css);
html = html.replace(/href="\/web\.css(\?[^"]*)?"/, 'href="/co.css?v=1"').replace(/<meta name="theme-color" content="[^"]*">/, '<meta name="theme-color" content="#070b14">');

writeFileSync(join(OUT, "co.html"), html);
console.log("Built out/co.html and out/co.css for delivrie.co");
