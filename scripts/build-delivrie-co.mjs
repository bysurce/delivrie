// Builds out/co.html and out/co.css, the page delivrie.co shows: its own design (light, postal, post-box blue),
// separate from the delivrie.io site. Sources are scripts/delivrie-co/index.html and style.css. Runs after
// scripts/build.mjs (npm run build). middleware.ts serves it at delivrie.co/ and sends every other delivrie.co page to
// delivrie.io; page links in the HTML already point at https://delivrie.io.

import { copyFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "scripts", "delivrie-co");
const OUT = join(ROOT, "out");

copyFileSync(join(SRC, "index.html"), join(OUT, "co.html"));
copyFileSync(join(SRC, "style.css"), join(OUT, "co.css"));
// delivrie.co's own logo (a postage stamp with an envelope) as its favicon and home-screen icon.
copyFileSync(join(SRC, "mark.svg"), join(OUT, "co-mark.svg"));
copyFileSync(join(SRC, "apple-touch-icon.png"), join(OUT, "co-apple-touch-icon.png"));
console.log("Built out/co.html and out/co.css for delivrie.co");
