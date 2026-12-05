// "Ask AI" on the home and pricing pages: the same panel as the docs (lib/docs-ai.ts), answering from the docs and
// pricing. Loaded as a module by those pages only (tools/build_web.py).
import { mountDocsAI } from "./lib/docs-ai.js";

mountDocsAI(document.body);
