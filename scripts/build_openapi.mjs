// Writes out/openapi.json (OpenAPI 3.1) from the API reference data (app/js/lib/apiref.ts, compiled to out/ by
// scripts/build.mjs), so other tools can generate clients and connectors. Run by scripts/build.mjs after compiling (it lives in scripts/ because Vercel builds without tools/).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { API } = await import(pathToFileURL(path.join(root, "out/app/js/lib/apiref.js")).href);

function schemaOf(type, desc) {
  const one = (t) => {
    t = t.trim();
    if (t.endsWith("[]")) return { type: "array", items: one(t.slice(0, -2)) };
    if (t === "number") return { type: "number" };
    if (t === "boolean") return { type: "boolean" };
    if (t === "object") return { type: "object", additionalProperties: true };
    if (t === "array") return { type: "array", items: {} };
    if (t === "null") return { type: "null" };
    return { type: "string" };
  };
  const parts = String(type || "string").split("|").map((x) => x.trim());
  const s = parts.length > 1 ? { anyOf: parts.map(one) } : one(parts[0]);
  return desc ? { ...s, description: desc } : s;
}
const params = (list, where) => (list || []).map(([name, type, required, description, def]) => ({
  name, in: where, required: where === "path" ? true : !!required, description,
  schema: def != null ? { ...schemaOf(type), default: isNaN(+def) ? def : +def } : schemaOf(type),
}));

const paths = {};
const tags = [];
for (const g of API) {
  tags.push({ name: g.group });
  for (const e of g.items) {
    const p = e.path.replace(/:([a-z_]+)/g, "{$1}");
    const op = {
      operationId: e.slug.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()),
      summary: e.title, description: [e.desc, e.scope].filter(Boolean).join("\n\n"), tags: [g.group],
      parameters: [...params(e.params, "path"), ...params(e.query, "query")],
      responses: { 200: { description: "Success", content: { "application/json": { ...(e.response ? { example: e.response } : {}), schema: { type: "object" } } } } },
      ...(e.tool ? { "x-mcp-tool": e.tool } : {}),
    };
    // Path ids the reference doesn't list still need declaring.
    for (const m of p.matchAll(/\{([a-z_]+)\}/g)) if (!op.parameters.some((x) => x.in === "path" && x.name === m[1])) op.parameters.push({ name: m[1], in: "path", required: true, schema: { type: "string" } });
    if (e.body?.length) {
      const properties = {}, required = [];
      for (const [name, type, req, desc] of e.body) { properties[name] = schemaOf(type, desc); if (req) required.push(name); }
      op.requestBody = { required: required.length > 0, content: { "application/json": { schema: { type: "object", properties, ...(required.length ? { required } : {}) }, ...(e.example ? { example: e.example } : {}) } } };
    }
    for (const [status, name, desc] of e.errors || []) op.responses[status] = { description: `${name}: ${desc}`, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
    if (!op.parameters.length) delete op.parameters;
    (paths[p] ||= {})[e.m.toLowerCase()] = op;
  }
}

const spec = {
  openapi: "3.1.0",
  info: { title: "Delivrie API", version: "1.0.0", description: "Email API for apps and AI agents: transactional email, broadcasts, automations, inboxes for agents, contacts, templates and webhooks. Docs: https://delivrie.io/docs", contact: { email: "support@delivrie.io", url: "https://delivrie.io/docs" } },
  servers: [{ url: "https://delivrie.io/api" }],
  security: [{ bearer: [] }],
  tags,
  paths,
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API key (dlv_…) from Developers → API keys" } },
    schemas: { Error: { type: "object", properties: { name: { type: "string" }, message: { type: "string" } }, required: ["name", "message"] } },
  },
};
fs.writeFileSync(path.join(root, "out/openapi.json"), JSON.stringify(spec, null, 2));
console.log(`openapi: ${Object.values(paths).reduce((n, p) => n + Object.keys(p).length, 0)} operations`);
