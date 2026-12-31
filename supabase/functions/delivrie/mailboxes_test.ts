// SUPABASE_URL=http://127.0.0.1:9 SUPABASE_SERVICE_ROLE_KEY=x deno test --allow-env --allow-net=127.0.0.1 supabase/functions/delivrie/mailboxes_test.ts
const assertEquals = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const assert = (v: unknown, m = "") => { if (!v) throw new Error(`expected truthy ${m}`); };
import { localProblem, mailboxLimit, nextPlan, slugFrom, slugProblem } from "./mailboxes.ts";
import { checkPlan } from "./mailbox_agent.ts";

Deno.test("mailbox limits by plan", () => {
  assertEquals([mailboxLimit("free"), mailboxLimit("basic"), mailboxLimit("starter"), mailboxLimit("pro"), mailboxLimit("scale")], [1, 4, 6, 15, 50]);
  assertEquals(mailboxLimit("enterprise"), 0); // no limit
  assertEquals(mailboxLimit(null), 1);
  assertEquals(mailboxLimit("something-new"), 1);
});

Deno.test("next plan up", () => {
  assertEquals(nextPlan("basic"), { plan: "starter", name: "Starter", mailboxes: 6 });
  assertEquals(nextPlan("pro")?.mailboxes, 50);
  assertEquals(nextPlan("enterprise"), null);
});

Deno.test("sign-in page names", () => {
  assertEquals(slugProblem("acme"), null);
  assertEquals(slugProblem("acme-labs"), null);
  assert(slugProblem("ab"));          // too short
  assert(slugProblem("Acme"));        // capitals
  assert(slugProblem("acme--labs"));  // double dash
  assert(slugProblem("-acme"));
  assert(slugProblem("inbox"));       // the app's own page
  assert(slugProblem("surce"));       // an existing organisation
  assertEquals(slugFrom("Acme Labs, Inc."), "acme-labs-inc");
  assertEquals(slugFrom("  Ö Café  "), "o-cafe");
});

Deno.test("mailbox addresses", () => {
  for (const ok of ["ada", "ada.okafor", "sales", "tom_b", "a1"]) assertEquals(localProblem(ok), null, ok);
  for (const no of ["", "Ada", ".ada", "ada.", "ada..b", "ada okafor", "ada@x", "postmaster", "abuse"]) assert(localProblem(no), no);
});

const setup = (over: Record<string, unknown> = {}) => ({
  plan: "basic", plan_name: "Basic", limit: 4, used: 1, available: 3, next_plan: { plan: "starter", name: "Starter", mailboxes: 6 },
  company: { name: "Acme", slug: "acme", domain: "acme.com" },
  domains: [{ id: "d1", name: "acme.com", ready: true }],
  mailboxes: [{ id: "m1", address: "ada@acme.com", name: "Ada Okafor", status: "active", is_admin: true }],
  ...over,
});

Deno.test("agent plan: a valid plan passes and is cleaned", async () => {
  const { plan, problems } = await checkPlan({ summary: "Two people", mailboxes: [{ local: "Tom", name: "Tom Baker", send_setup_to: "TOM@GMAIL.COM" }, { local: "sales", name: "Sales", forward_to: ["ada@acme.com"] }] }, setup());
  // "Tom" has a capital: localProblem lowercases first, so it's accepted as tom.
  assertEquals(problems, []);
  assertEquals(plan.mailboxes.map((m) => m.local), ["tom", "sales"]);
  assertEquals(plan.mailboxes[0].send_setup_to, "tom@gmail.com");
});

Deno.test("agent plan: over the limit, duplicates, taken and bad links are caught", async () => {
  const { problems } = await checkPlan({ mailboxes: [
    { local: "ada", name: "Ada again" },                       // already exists
    { local: "tom", name: "Tom", send_setup_to: "tom@acme.com" }, // link to the new mailbox itself
    { local: "tom", name: "Tom twice" },                       // twice in the plan
    { local: "zoe", name: "" },                                // no name
  ] }, setup());
  const all = problems.join(" | ");
  assert(all.includes("ada@acme.com already exists"), all);
  assert(all.includes("address the person can already read"), all);
  assert(all.includes("tom is in the plan twice"), all);
  assert(all.includes("zoe: name is missing"), all);
  assert(all.includes("room for 3 more mailboxes"), all); // 4 proposed, 3 free on Basic
});

Deno.test("agent plan: no company yet needs one with a ready domain", async () => {
  const none = setup({ company: null, mailboxes: [], used: 0, available: 4, domains: [{ id: "d1", name: "acme.com", ready: false, problem: "acme.com doesn't receive mail yet" }] });
  const { problems } = await checkPlan({ mailboxes: [{ local: "ada", name: "Ada" }] }, none);
  assert(problems.some((p) => p.includes("no company yet")), problems.join(" | "));
});
