// Run: deno test supabase/functions/delivrie/shared_sender_test.ts
import { sharedSenderMessage, sharedSenders } from "./shared_sender.ts";

const same = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };

Deno.test("allows onboarding@ and the platform sender only", () => {
  const list = sharedSenders("Delivrie <Notifications@delivrie.io>");
  same(list, ["onboarding@delivrie.io", "notifications@delivrie.io"]);
  for (const local of ["security", "support", "billing", "ceo", "noreply"]) same(list.includes(`${local}@delivrie.io`), false);
});
Deno.test("works with a bare address and lists it once", () => same(sharedSenders("onboarding@delivrie.io"), ["onboarding@delivrie.io"]));
Deno.test("no platform sender means no shared sender", () => same(sharedSenders(""), []));
Deno.test("the message names an address that works", () => same(sharedSenderMessage("Delivrie <notifications@delivrie.io>").includes("onboarding@delivrie.io"), true));
