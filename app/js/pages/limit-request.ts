// New accounts have a daily sending limit for their first week (index.ts assertNewAccountVolume). When someone hits
// it, they can ask for more here; a Delivrie admin approves or declines it in Admin → Spam review.
import { api } from "../lib/sb.js";
import { formModal, toast } from "../lib/ui.js";

let open = false;
export function offerLimitRequest(message?: string) {
  if (open) return;
  open = true;
  formModal({
    title: "Daily limit reached",
    desc: `${message || "New accounts have a daily sending limit for their first week."}<br><br>Tell us what you're sending and how you got the addresses, and we'll review it.`,
    fields: [{ name: "reason", label: "What are you sending, to whom, and how many a day?", type: "textarea", placeholder: "Order confirmations for our online store, about 2,000 a day to customers who bought from us." }],
    submit: "Request a higher limit",
    validate: (v) => (v.reason || "").trim().length >= 20,
    async onSubmit(v) { await api("POST", "/dashboard/limit-request", { reason: v.reason }); toast("Request sent. We'll email you when it's reviewed.", "ok"); },
  }).finally(() => { open = false; });
}
