// Remote MCP server (Streamable HTTP, JSON responses). Every tool maps onto a REST route, so it follows the
// same permissions as the API key or connected app (OAuth scopes) that calls it.
import { CORS, HttpError, type Any } from "./util.ts";

type Call = (method: string, path: string, body: Any) => Promise<unknown>;
const s = (props: Record<string, Any>, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (d: string) => ({ type: "string", description: d });
const num = (d: string) => ({ type: "number", description: d });
const bool = (d: string) => ({ type: "boolean", description: d });
const arr = (d: string) => ({ type: "array", items: { type: "string" }, description: d });
const obj = (d: string) => ({ type: "object", description: d, additionalProperties: true });
const q = (params: Record<string, unknown>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v)); const t = u.toString(); return t ? `?${t}` : ""; };
const enc = encodeURIComponent;
// Every tool sets all three hints explicitly (ChatGPT and Claude directory review both check them).
// Per the MCP spec, destructiveHint: false means the tool only adds things. Anything that changes or overwrites
// existing data or settings (an upsert, an edit, a status change) is destructive, even when it can be undone.
// RO:      reads only
// WRITE:   only adds new things (a new domain, segment, draft, key, suppression)
// EDIT:    changes or overwrites something that already exists
// DESTROY: deletes, cancels or moves something away
// openWorldHint: true for anything that reaches a system outside Delivrie: people's inboxes (emails, automations
// that send), webhook endpoints, public DNS (domain and claim verification look records up there) and Amazon SES
// (adding, changing and removing a domain registers or updates it with SES).
// EXTERNAL:      reaches an outside system and only adds
// EXTERNAL_EDIT: reaches an outside system and changes something that already exists
const RO = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const EDIT = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const EXTERNAL = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const EXTERNAL_EDIT = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
const DESTROY = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

interface Tool { name: string; title: string; description: string; inputSchema: Any; annotations: Any; run: (a: Any, call: Call) => Promise<unknown> }
const T = (name: string, title: string, description: string, inputSchema: Any, annotations: Any, run: Tool["run"]): Tool => ({ name, title, description, inputSchema, annotations, run });

const email = { from: str("Sender on a verified domain, e.g. \"Acme <orders@acme.com>\""), to: arr("Recipients (up to 50)"), subject: str("Subject line"), html: str("HTML body"), text: str("Plain-text body (generated from html if left out)"), cc: arr("Cc recipients"), bcc: arr("Bcc recipients"), reply_to: arr("Reply-to addresses"), tags: { type: "array", items: { type: "object", properties: { name: { type: "string" }, value: { type: "string" } }, required: ["name", "value"] }, description: "Tags for filtering, e.g. [{name:\"category\",value:\"welcome\"}]" }, template: { type: "object", properties: { id: str("Template id or alias"), variables: obj("Variables for the template") }, required: ["id"], description: "Send a published template instead of html/text" } };

const TOOLS: Tool[] = [
  // emails
  T("send_email", "Send email", "Send one email from a verified domain. Use a template, or html/text. Returns the email id.", s({ ...email, scheduled_at: str("Optional: ISO 8601 date or a phrase like \"in 1 hour\" / \"tomorrow at 9am\" (UTC), up to 30 days ahead") }, ["from", "to"]), EXTERNAL, (a, c) => c("POST", "/emails", a)),
  T("send_batch", "Send batch", "Send up to 100 emails in one call. Pass `emails` (array of send_email inputs), or `template` + `to` + `from` to send one template to many recipients.", s({ emails: { type: "array", items: { type: "object" }, description: "Array of email objects (from, to, subject, html/text or template)" }, template: str("Template id or alias"), to: arr("Recipients, one email each, when using template"), from: str("Sender when using template"), variables: obj("Template variables shared by every recipient") }), EXTERNAL, (a, c) => c("POST", "/emails/batch", a.emails ?? (a.to || []).map((t: string) => ({ from: a.from, to: t, template: { id: a.template, variables: a.variables || {} } })))),
  T("list_emails", "List sent emails", "Recent sent emails with their latest status (delivered, opened, bounced…).", s({ limit: num("1-100, default 20"), offset: num("Skip this many") }), RO, (a, c) => c("GET", `/emails${q({ limit: a.limit || 20, offset: a.offset })}`, null)),
  T("get_email", "Get email", "One email (sent or received) with its content and every delivery event.", s({ id: str("Email id") }, ["id"]), RO, (a, c) => c("GET", `/emails/${enc(a.id)}`, null)),
  T("reschedule_email", "Reschedule email", "Change when a scheduled email goes out.", s({ id: str("Email id"), scheduled_at: str("ISO 8601 date or a phrase like \"in 2 hours\"") }, ["id", "scheduled_at"]), EDIT, (a, c) => c("PATCH", `/emails/${enc(a.id)}`, { scheduled_at: a.scheduled_at })),
  T("cancel_email", "Cancel scheduled email", "Cancel an email that is scheduled and not yet sent.", s({ id: str("Email id") }, ["id"]), DESTROY, (a, c) => c("POST", `/emails/${enc(a.id)}/cancel`, {})),
  T("list_received_emails", "List received emails", "Emails that arrived on your receiving domains, newest first.", s({ limit: num("1-100, default 20"), to: str("Only mail sent to this address") }), RO, (a, c) => c("GET", `/emails/received${q({ limit: a.limit, to: a.to })}`, null)),
  T("forward_email", "Forward email", "Forward an email (usually a received one) to other people, with an optional note. Attachments aren't included.", s({ id: str("Email id"), to: arr("Recipients"), from: str("Sender on a verified domain"), note: str("Optional note above the forwarded message") }, ["id", "to", "from"]), EXTERNAL, (a, c) => c("POST", `/emails/${enc(a.id)}/forward`, { to: a.to, from: a.from, note: a.note })),

  // inboxes and the Inbox
  T("list_inboxes", "List inboxes", "Inboxes on your receiving domains (support@, sales@…), with open, unread and needs-reply counts and each inbox's agent settings.", s({}), RO, (_a, c) => c("GET", "/inboxes", null)),
  T("create_inbox", "Create inbox", "Create an inbox. With no address, it gets an instant address on agents.delivrie.io (pass username for name@agents.delivrie.io, or leave it out for a random one) that receives straight away and can send up to 100 emails a day, with no DNS. Or pass an address on your own receiving domain, e.g. support@in.acme.com. Mail to the address lands in the inbox.", s({ address: str("Address on your receiving domain; leave out for an agents.delivrie.io address"), username: str("For an agents.delivrie.io address: the part before the @ (3-40 lowercase letters, numbers, . _ -)"), name: str("Display name, e.g. Support"), description: str("Optional") }), WRITE, (a, c) => c("POST", "/inboxes", { address: a.address, username: a.username, name: a.name, description: a.description })),
  T("update_inbox", "Update inbox", "Rename an inbox or set up its agent. The agent runs on new mail and can draft replies (never sends them), label, archive, mark spam, assign, add notes, and forward only to the listed addresses.", s({ id: str("Inbox id or address"), name: str("New name"), description: str("Description"), agent: { type: "object", description: "{ enabled, instructions, tone (friendly|professional|concise or your own), actions: [draft_reply, add_labels, archive, mark_spam, assign, add_note, forward], forward_to: [addresses], signature }", additionalProperties: true } }, ["id"]), EXTERNAL_EDIT, (a, c) => c("PATCH", `/inboxes/${enc(a.id)}`, { name: a.name, description: a.description, agent: a.agent })),
  T("list_inbox_threads", "List inbox threads", "Conversations in the Inbox. Filter by inbox, folder, unread, needs reply, assignee or label, or search with Gmail-style syntax: from:ada subject:refund label:billing is:unread has:attachment after:2026-11-01.", s({ inbox: str("Inbox id or address; \"none\" for mail outside any inbox"), status: { type: "string", enum: ["open", "archived", "spam", "trash", "all"], description: "Folder, default open" }, unread: bool("Only unread"), needs_reply: bool("Only threads whose last message is from the customer"), assignee: str("me, a team member's email, or none"), label: str("Label name"), q: str("Search: words, \"phrases\", from: to: subject: label: is: in: has: before: after:"), limit: num("1-100, default 20") }), RO, (a, c) => c("GET", `/inbox/threads${q({ inbox: a.inbox, status: a.status, unread: a.unread, needs_reply: a.needs_reply, assignee: a.assignee, label: a.label, q: a.q, limit: a.limit })}`, null)),
  T("get_inbox_thread", "Get inbox thread", "A conversation with every message as plain text (oldest first), internal notes, open drafts and the agent's recent runs.", s({ id: str("Thread id") }, ["id"]), RO, (a, c) => c("GET", `/inbox/threads/${enc(a.id)}`, null)),
  T("reply_to_thread", "Reply to thread", "Reply in an Inbox conversation. Threads correctly with In-Reply-To and References. Sends from the address the mail arrived at unless `from` is given.", s({ id: str("Thread id"), text: str("Reply as plain text"), html: str("Reply as HTML (optional)"), from: str("Optional sender, e.g. \"Acme Support <support@acme.com>\""), cc: arr("Optional Cc") }, ["id", "text"]), EXTERNAL, (a, c) => c("POST", `/inbox/threads/${enc(a.id)}/reply`, { text: a.text, html: a.html, from: a.from, cc: a.cc })),
  T("update_thread", "Update thread", "Move a thread between folders (open, archived, spam, trash), mark it read or unread, assign it, or set its labels. labels replaces the thread's labels (new ones are created).", s({ id: str("Thread id"), status: { type: "string", enum: ["open", "archived", "spam", "trash"] }, unread: bool("Mark unread (true) or read (false)"), assignee: str("me, a team member's email, or none to unassign"), labels: arr("Label names; replaces the thread's labels") }, ["id"]), EDIT, (a, c) => c("PATCH", `/inbox/threads/${enc(a.id)}`, { status: a.status, unread: a.unread, assignee: a.assignee, labels: a.labels })),
  T("list_inbox_labels", "List inbox labels", "Labels you can put on inbox threads.", s({}), RO, (_a, c) => c("GET", "/inbox/labels", null)),
  T("add_thread_note", "Add note to thread", "Leave an internal note on a conversation for the team. Notes are never emailed.", s({ id: str("Thread id"), body: str("The note") }, ["id", "body"]), WRITE, (a, c) => c("POST", `/inbox/threads/${enc(a.id)}/notes`, { body: a.body })),
  T("list_drafts", "List drafts", "Open drafts in the Inbox, including the ones the inbox agent wrote.", s({ thread_id: str("Only drafts in this thread"), inbox: str("Inbox id or address"), source: { type: "string", enum: ["user", "agent"] }, limit: num("1-100, default 20") }), RO, (a, c) => c("GET", `/inbox/drafts${q({ thread_id: a.thread_id, inbox: a.inbox, source: a.source, limit: a.limit })}`, null)),
  T("create_draft", "Create draft", "Save a draft for the team to review: a reply in a thread (thread_id) or a new email from an inbox. Nothing is sent.", s({ thread_id: str("Reply in this thread"), inbox: str("Or start a new email from this inbox (id or address)"), to: arr("Recipients (defaults to the contact for replies)"), cc: arr("Cc"), subject: str("Subject (defaults to Re: … for replies)"), text: str("Body as plain text"), html: str("Body as HTML (optional)") }), WRITE, (a, c) => c("POST", "/inbox/drafts", { thread_id: a.thread_id, inbox: a.inbox, to: a.to, cc: a.cc, subject: a.subject, text: a.text, html: a.html })),
  T("update_draft", "Update draft", "Edit a draft's recipients, subject or body.", s({ id: str("Draft id"), to: arr("Recipients"), cc: arr("Cc"), subject: str("Subject"), text: str("Body as plain text"), html: str("Body as HTML") }, ["id"]), EDIT, (a, c) => c("PATCH", `/inbox/drafts/${enc(a.id)}`, { to: a.to, cc: a.cc, subject: a.subject, text: a.text, html: a.html })),
  T("send_draft", "Send draft", "Send a draft. Replies keep Message-ID threading.", s({ id: str("Draft id") }, ["id"]), EXTERNAL, (a, c) => c("POST", `/inbox/drafts/${enc(a.id)}/send`, {})),
  T("discard_draft", "Discard draft", "Discard a draft without sending it.", s({ id: str("Draft id") }, ["id"]), DESTROY, (a, c) => c("DELETE", `/inbox/drafts/${enc(a.id)}`, null)),
  T("run_inbox_agent", "Run inbox agent", "Run the inbox's AI agent on one conversation now, using the inbox's agent settings. It can draft a reply (never sends it), add labels, archive, mark spam, assign and add notes, and, if the inbox owner allowed it, forward the email to the addresses listed in those settings.", s({ id: str("Thread id") }, ["id"]), EXTERNAL_EDIT, (a, c) => c("POST", `/inbox/threads/${enc(a.id)}/agent`, {})),

  // domains
  T("list_domains", "List domains", "Sending domains with status, region, tracking and receiving settings.", s({}), RO, (_a, c) => c("GET", "/domains", null)),
  T("get_domain", "Get domain", "A domain and the DNS records to add, with each record's status.", s({ domain: str("Domain id or name") }, ["domain"]), RO, (a, c) => c("GET", `/domains/${enc(a.domain)}`, null)),
  T("create_domain", "Add domain", "Add a sending domain and get its DNS records. Prefer a subdomain like mail.example.com.", s({ name: str("Domain, e.g. mail.example.com"), region: str("Sending region, default eu-west-1"), receiving_enabled: bool("Also receive email on it") }, ["name"]), EXTERNAL, (a, c) => c("POST", "/domains", a)),
  T("verify_domain", "Verify domain", "Look up the domain's DNS records now (public DNS) and update its verification status.", s({ domain: str("Domain id or name") }, ["domain"]), EXTERNAL_EDIT, (a, c) => c("POST", `/domains/${enc(a.domain)}/verify`, {})),
  T("update_domain", "Update domain", "Change tracking, TLS or receiving. For receiving, use a subdomain (receiving_subdomain: \"in\") and optionally only accept listed addresses. receiving_forward_to sends a copy of every received email on to other inboxes.", s({ domain: str("Domain id or name"), open_tracking: bool("Track opens"), click_tracking: bool("Track clicks"), tls: { type: "string", enum: ["opportunistic", "enforced"] }, receiving_enabled: bool("Receive email"), receiving_subdomain: str("e.g. in (mail to anything@in.example.com)"), receiving_mode: { type: "string", enum: ["all", "specific"] }, receiving_addresses: arr("Addresses or local parts to accept when mode is specific"), receiving_forward_to: arr("Up to 5 addresses outside this domain that get a copy of every received email, e.g. a Gmail inbox. Empty list turns forwarding off") }, ["domain"]), EXTERNAL_EDIT, (a, c) => { const { domain, ...rest } = a; return c("PATCH", `/domains/${enc(domain)}`, rest); }),
  T("delete_domain", "Delete domain", "Remove a domain. Sending from it stops immediately.", s({ domain: str("Domain id or name") }, ["domain"]), EXTERNAL_EDIT, (a, c) => c("DELETE", `/domains/${enc(a.domain)}`, {})),
  T("claim_domain", "Claim domain", "Start claiming a domain another Delivrie team added. Returns a TXT record to add; then call verify_domain_claim.", s({ name: str("Domain name"), region: str("Region, default eu-west-1") }, ["name"]), WRITE, (a, c) => c("POST", "/domains/claims", a)),
  T("verify_domain_claim", "Verify domain claim", "Look up the claim TXT record in public DNS and, when it's found, move the domain to this team (the other team loses it).", s({ id: str("Claim id from claim_domain") }, ["id"]), EXTERNAL_EDIT, (a, c) => c("POST", `/domains/claims/${enc(a.id)}/verify`, {})),

  // contacts, segments, topics
  T("list_contacts", "List contacts", "Contacts, newest first. created_after accepts an ISO date or 'today'.", s({ created_after: str("ISO date or 'today'"), limit: num("1-100, default 50"), offset: num("Skip this many") }), RO, (a, c) => c("GET", `/contacts${q({ limit: a.limit || 50, offset: a.offset, created_after: a.created_after })}`, null)),
  T("get_contact", "Get contact", "A contact by id or email.", s({ contact: str("Contact id or email") }, ["contact"]), RO, (a, c) => c("GET", `/contacts/${enc(a.contact)}`, null)),
  T("create_contact", "Create contact", "Create a contact, or update it if the email already exists: names and subscription you pass replace the saved ones, properties are merged, and anything you leave out is kept. Optionally adds it to segments.", s({ email: str("Email"), first_name: str("First name"), last_name: str("Last name"), properties: obj("Custom properties, e.g. {plan: \"pro\"}"), segments: arr("Segment ids to add the contact to"), unsubscribed: bool("Unsubscribed from broadcasts") }, ["email"]), EDIT, (a, c) => c("POST", "/contacts", a)),
  T("update_contact", "Update contact", "Change a contact's name, properties or subscription. Names and subscription you pass replace the saved ones; properties are merged. Unsubscribing stops broadcasts to them.", s({ contact: str("Contact id or email"), first_name: str("First name"), last_name: str("Last name"), properties: obj("Properties to merge"), unsubscribed: bool("Unsubscribed from broadcasts") }, ["contact"]), EDIT, (a, c) => { const { contact, ...rest } = a; return c("PATCH", `/contacts/${enc(contact)}`, rest); }),
  T("delete_contact", "Delete contact", "Delete a contact.", s({ contact: str("Contact id or email") }, ["contact"]), DESTROY, (a, c) => c("DELETE", `/contacts/${enc(a.contact)}`, {})),
  T("list_contact_properties", "List contact properties", "Custom contact properties and their fallbacks.", s({}), RO, (_a, c) => c("GET", "/contact-properties", null)),
  T("list_segments", "List segments", "Segments used to target broadcasts and automations.", s({}), RO, (_a, c) => c("GET", "/segments", null)),
  T("create_segment", "Create segment", "Create a segment.", s({ name: str("Name") }, ["name"]), WRITE, (a, c) => c("POST", "/segments", a)),
  T("add_contacts_to_segment", "Add contacts to segment", "Add contacts (by email) to a segment, creating them if needed.", s({ segment_id: str("Segment id"), emails: arr("Emails to add") }, ["segment_id", "emails"]), WRITE, (a, c) => c("POST", `/segments/${enc(a.segment_id)}/contacts`, { contacts: a.emails })),
  T("delete_segment", "Delete segment", "Delete a segment (contacts stay).", s({ segment_id: str("Segment id") }, ["segment_id"]), DESTROY, (a, c) => c("DELETE", `/segments/${enc(a.segment_id)}`, {})),
  T("list_topics", "List topics", "Topics people can opt out of on the unsubscribe page.", s({}), RO, (_a, c) => c("GET", "/topics", null)),

  // broadcasts
  T("list_broadcasts", "List broadcasts", "Broadcasts with status and schedule.", s({}), RO, (_a, c) => c("GET", "/broadcasts", null)),
  T("get_broadcast", "Get broadcast", "A broadcast with delivery stats.", s({ id: str("Broadcast id") }, ["id"]), RO, (a, c) => c("GET", `/broadcasts/${enc(a.id)}`, null)),
  T("create_broadcast", "Create broadcast", "Create a broadcast draft for a segment. Include an unsubscribe link ({{{unsubscribe_url}}}) in html.", s({ name: str("Name"), from: str("Sender"), subject: str("Subject"), segment_id: str("Segment id"), html: str("HTML content"), text: str("Text content"), topic_id: str("Topic id"), preview_text: str("Inbox preview text"), reply_to: str("Reply-to address") }, ["from", "subject", "segment_id"]), WRITE, (a, c) => c("POST", "/broadcasts", a)),
  T("send_broadcast", "Send broadcast", "Send a broadcast now, or schedule it with scheduled_at.", s({ id: str("Broadcast id"), scheduled_at: str("Optional ISO 8601 date") }, ["id"]), EXTERNAL, (a, c) => c("POST", `/broadcasts/${enc(a.id)}/send`, { scheduled_at: a.scheduled_at })),
  T("cancel_broadcast", "Cancel broadcast", "Cancel a scheduled broadcast (it goes back to draft).", s({ id: str("Broadcast id") }, ["id"]), EDIT, (a, c) => c("POST", `/broadcasts/${enc(a.id)}/cancel`, {})),

  // templates
  T("list_templates", "List templates", "Templates with alias and published version.", s({}), RO, (_a, c) => c("GET", "/templates", null)),
  T("get_template", "Get template", "A template by id or alias, with its content and variables.", s({ template: str("Template id or alias") }, ["template"]), RO, (a, c) => c("GET", `/templates/${enc(a.template)}`, null)),
  T("create_template", "Create template", "Create a template. Use {{{variable}}} placeholders and list them in variables with fallbacks, then publish_template.", s({ name: str("Name"), alias: str("Alias for the API, e.g. welcome"), subject: str("Subject"), from: str("Default sender"), html: str("HTML with {{{variables}}}"), variables: { type: "array", items: { type: "object", properties: { name: { type: "string" }, type: { type: "string" }, fallback: { type: "string" } }, required: ["name"] }, description: "Variables with optional fallbacks" } }, ["name"]), WRITE, (a, c) => c("POST", "/templates", a)),
  T("publish_template", "Publish template", "Publish the current draft so API sends and automations use it.", s({ id: str("Template id") }, ["id"]), EDIT, (a, c) => c("POST", `/templates/${enc(a.id)}/publish`, {})),

  // automations & events
  T("list_automations", "List automations", "Automations with trigger and status (draft, live, paused).", s({}), RO, (_a, c) => c("GET", "/automations", null)),
  T("get_automation", "Get automation", "An automation's trigger, steps and run counts.", s({ id: str("Automation id") }, ["id"]), RO, (a, c) => c("GET", `/automations/${enc(a.id)}`, null)),
  T("create_automation", "Create automation", "Create a simple automation: a trigger (an event name or a segment) and a list of send/wait steps. Set publish to start it. Build branches in the dashboard.", s({ name: str("Name"), trigger: { type: "object", properties: { event: str("Event name, e.g. user.created"), segment_id: str("Or: start when a contact joins this segment") }, description: "What starts it" }, steps: { type: "array", items: { type: "object", properties: { type: { type: "string", enum: ["send", "wait"] }, template_id: str("Template id or alias (send)"), from: str("Override sender (send)"), subject: str("Override subject (send)"), amount: num("How long (wait)"), unit: { type: "string", enum: ["minutes", "hours", "days", "weeks"] } }, required: ["type"] }, description: "Steps in order" }, reentry: { type: "string", enum: ["once", "always"], description: "Can a contact go through it more than once" }, publish: bool("Publish right away") }, ["name", "trigger", "steps"]), EXTERNAL, (a, c) => c("POST", "/automations", a)),
  T("publish_automation", "Publish automation", "Publish (or republish) an automation so it starts running.", s({ id: str("Automation id") }, ["id"]), EXTERNAL_EDIT, (a, c) => c("POST", `/automations/${enc(a.id)}/publish`, {})),
  T("pause_automation", "Pause automation", "Pause a live automation. Runs in progress wait until it's resumed.", s({ id: str("Automation id") }, ["id"]), EDIT, (a, c) => c("POST", `/automations/${enc(a.id)}/pause`, {})),
  T("resume_automation", "Resume automation", "Resume a paused automation.", s({ id: str("Automation id") }, ["id"]), EXTERNAL_EDIT, (a, c) => c("POST", `/automations/${enc(a.id)}/resume`, {})),
  T("list_automation_runs", "List automation runs", "Recent runs of an automation, with each step's log.", s({ id: str("Automation id"), status: { type: "string", enum: ["running", "completed", "failed", "canceled"] }, limit: num("1-100, default 20") }, ["id"]), RO, (a, c) => c("GET", `/automations/${enc(a.id)}/runs${q({ status: a.status, limit: a.limit })}`, null)),
  T("send_event", "Send event", "Record an event for a contact (e.g. user.created, order.paid). Live automations listening for it start a run.", s({ event: str("Event name: lowercase letters, numbers, dots, dashes, underscores"), email: str("The contact's email"), data: obj("Event data, usable in templates as {{{data.field}}}") }, ["event", "email"]), EXTERNAL, (a, c) => c("POST", "/events", a)),
  T("list_events", "List events", "Without a name: every event your app has sent, with its fields. With a name: the latest occurrences.", s({ name: str("Event name"), limit: num("1-100, default 20") }), RO, (a, c) => c("GET", `/events${q({ name: a.name, limit: a.limit })}`, null)),

  // webhooks
  T("list_webhooks", "List webhooks", "Webhook endpoints and their events.", s({}), RO, (_a, c) => c("GET", "/webhooks", null)),
  T("create_webhook", "Create webhook", "Create a webhook: Delivrie will POST the chosen events (for example email.delivered or email.received) to this HTTPS endpoint, which you control. Returns the webhook id. The signing secret used to verify those requests is shown only in the Delivrie dashboard, on the webhook's page.", s({ endpoint: str("https URL"), events: arr("Event types, e.g. email.delivered, email.bounced, email.received") }, ["endpoint", "events"]), EXTERNAL, (a, c) => c("POST", "/webhooks", a)),
  T("update_webhook", "Update webhook", "Change a webhook endpoint's URL, events, or status (enabled or disabled).", s({ id: str("Webhook id"), endpoint: str("New https:// URL"), events: arr("Events to send"), status: { type: "string", enum: ["enabled", "disabled"] } }, ["id"]), EXTERNAL_EDIT, ({ id, ...a }, c) => c("PATCH", `/webhooks/${enc(id)}`, a)),
  T("delete_webhook", "Delete webhook", "Delete a webhook endpoint. Events stop going to it straight away.", s({ id: str("Webhook id") }, ["id"]), DESTROY, (a, c) => c("DELETE", `/webhooks/${enc(a.id)}`, {})),
  T("list_webhook_events", "List webhook deliveries", "Recent delivery attempts for a webhook with status codes.", s({ id: str("Webhook id") }, ["id"]), RO, (a, c) => c("GET", `/webhooks/${enc(a.id)}/events`, null)),
  T("test_webhook", "Send test webhook", "Send a test event to a webhook and return the response.", s({ id: str("Webhook id") }, ["id"]), EXTERNAL, (a, c) => c("POST", `/webhooks/${enc(a.id)}/test`, {})),
  T("replay_webhook_delivery", "Replay webhook delivery", "Send a past webhook delivery again.", s({ id: str("Delivery id") }, ["id"]), EXTERNAL, (a, c) => c("POST", `/webhook-deliveries/${enc(a.id)}/replay`, {})),

  // more: duplicates, updates, recipients and links, imports, attachments, share links
  T("update_broadcast", "Update broadcast", "Edit a draft broadcast: name, from, reply_to, subject, preview_text, segment_id, topic_id, or html to replace its content.", s({ id: str("Broadcast id"), name: str("Name"), from: str("Sender"), reply_to: str("Reply-to"), subject: str("Subject"), preview_text: str("Preview text"), segment_id: str("Segment id"), topic_id: str("Topic id"), html: str("New HTML content") }, ["id"]), EDIT, ({ id, ...a }, c) => c("PATCH", `/broadcasts/${enc(id)}`, a)),
  T("duplicate_broadcast", "Duplicate broadcast", "Copy a broadcast as a new draft.", s({ id: str("Broadcast id"), name: str("Optional name for the copy") }, ["id"]), WRITE, (a, c) => c("POST", `/broadcasts/${enc(a.id)}/duplicate`, { name: a.name })),
  T("list_broadcast_recipients", "List broadcast recipients", "Who a broadcast went to, with delivered/opened/clicked/bounced flags per person, or who it will reach before it's sent.", s({ id: str("Broadcast id"), status: str("Only this email status, e.g. bounced"), limit: num("1-100, default 50"), offset: num("Skip this many") }, ["id"]), RO, (a, c) => c("GET", `/broadcasts/${enc(a.id)}/recipients${q({ status: a.status, limit: a.limit, offset: a.offset })}`, null)),
  T("list_broadcast_links", "List clicked links", "Links clicked in a broadcast with total and unique clicks.", s({ id: str("Broadcast id") }, ["id"]), RO, (a, c) => c("GET", `/broadcasts/${enc(a.id)}/links`, null)),
  T("duplicate_automation", "Duplicate automation", "Copy an automation (trigger and steps) as a new draft.", s({ id: str("Automation id"), name: str("Optional name for the copy") }, ["id"]), WRITE, (a, c) => c("POST", `/automations/${enc(a.id)}/duplicate`, { name: a.name })),
  T("update_template", "Update template", "Change a template's name, alias, from, subject, variables or html. Saved as a draft until published again.", s({ id: str("Template id or alias"), name: str("Name"), alias: str("Alias"), from: str("Sender"), subject: str("Subject"), html: str("New HTML content"), variables: { type: "array", items: { type: "object", additionalProperties: true }, description: "{ name, type, fallback } definitions" } }, ["id"]), EDIT, ({ id, ...a }, c) => c("PATCH", `/templates/${enc(id)}`, a)),
  T("duplicate_template", "Duplicate template", "Copy a template as a new draft.", s({ id: str("Template id or alias"), name: str("Optional name"), alias: str("Optional alias") }, ["id"]), WRITE, (a, c) => c("POST", `/templates/${enc(a.id)}/duplicate`, { name: a.name, alias: a.alias })),
  T("update_segment", "Update segment", "Rename a segment.", s({ id: str("Segment id"), name: str("New name") }, ["id", "name"]), EDIT, (a, c) => c("PATCH", `/segments/${enc(a.id)}`, { name: a.name })),
  T("list_segment_contacts", "List segment contacts", "The contacts in a segment.", s({ id: str("Segment id"), limit: num("1-100, default 50"), offset: num("Skip this many") }, ["id"]), RO, (a, c) => c("GET", `/segments/${enc(a.id)}/contacts${q({ limit: a.limit, offset: a.offset })}`, null)),
  T("remove_contacts_from_segment", "Remove from segment", "Take contacts (emails or ids) out of a segment. The contacts aren't deleted.", s({ id: str("Segment id"), contacts: arr("Emails or contact ids") }, ["id", "contacts"]), DESTROY, (a, c) => c("DELETE", `/segments/${enc(a.id)}/contacts`, { contacts: a.contacts })),
  T("import_contacts", "Import contacts", "Import up to 50,000 contacts from CSV text (with an email column) or a list, optionally into segments. Runs in the background; check it with get_contact_import.", s({ csv: str("CSV text with a header row"), contacts: { type: "array", items: { type: "object", additionalProperties: true }, description: "{ email, first_name, last_name, properties } objects" }, segment_ids: arr("Add everyone to these segments"), update_existing: bool("Update contacts that already exist (default true)") }), EDIT, (a, c) => c("POST", "/contacts/imports", a)),
  T("get_contact_import", "Get contact import", "An import's progress: created, updated, skipped and errors.", s({ id: str("Import id") }, ["id"]), RO, (a, c) => c("GET", `/contacts/imports/${enc(a.id)}`, null)),
  T("list_attachments", "List attachments", "The files of a sent or received email with download links (valid for an hour).", s({ email_id: str("Email id"), received: bool("true for a received email") }, ["email_id"]), RO, (a, c) => c("GET", `/emails/${a.received ? "received/" : ""}${enc(a.email_id)}/attachments`, null)),
  T("share_email", "Share email", "Create a public link to an email and its delivery timeline, valid for 1 to 720 hours (default 24).", s({ email_id: str("Email id"), expires_in_hours: num("1-720, default 24") }, ["email_id"]), EXTERNAL, (a, c) => c("POST", `/emails/${enc(a.email_id)}/share`, { expires_in_hours: a.expires_in_hours })),
  T("get_sending_status", "Get sending status", "Whether the team paused all sending, and how many emails are held (waiting for approval or for sending to resume).", s({}), RO, (_a, c) => c("GET", "/sending", null)),
  T("list_held_emails", "List held emails", "Emails waiting for a person to approve them in the dashboard (an API key's approval limit), or held because sending is paused. An agent can't approve them.", s({}), RO, (_a, c) => c("GET", "/emails/held", null)),
  T("pause_sending", "Pause all sending", "Emergency stop: the API refuses new emails and queued ones are held until a person resumes sending in the dashboard. Use it if something is sending what it shouldn't.", s({}), EDIT, (_a, c) => c("POST", "/sending/pause", {})),
  T("update_api_key", "Rename API key", "Rename an API key. Its guardrails can only be changed by a person in the dashboard.", s({ id: str("API key id"), name: str("New name") }, ["id", "name"]), EDIT, (a, c) => c("PATCH", `/api-keys/${enc(a.id)}`, { name: a.name })),

  // live editing: an email open in the Delivrie editor updates as these tools change it
  T("get_email_content", "Get email content", "The blocks of a template or draft broadcast, with block ids and the block types you can write. Use before edit_email_content. Anyone with it open in the Delivrie editor sees your edits live.", s({ type: { type: "string", enum: ["template", "broadcast"] }, id: str("Template id or alias, or broadcast id") }, ["type", "id"]), RO, (a, c) => c("GET", `/${a.type}s/${enc(a.id)}/content`, null)),
  T("edit_email_content", "Edit email content", "Edit a template or draft broadcast block by block. ops: { op: \"replace\", id, block } | { op: \"update\", id, set } | { op: \"insert\", after: id|null, block } | { op: \"delete\", id } | { op: \"move\", id, after|before }. Or pass `blocks` to replace them all. Also `subject`, `preview_text` (broadcasts) and a short `summary` shown to the person editing. Template changes stay a draft until published.", s({ type: { type: "string", enum: ["template", "broadcast"] }, id: str("Template id or alias, or broadcast id"), ops: { type: "array", items: { type: "object", additionalProperties: true }, description: "Block operations, applied in order" }, blocks: { type: "array", items: { type: "object", additionalProperties: true }, description: "Replace every block with these" }, subject: str("New subject"), preview_text: str("New preview text (broadcasts)"), summary: str("One line on what you changed, shown in the editor") }, ["type", "id"]), EDIT, ({ type, id, ...a }, c) => c("POST", `/${type}s/${enc(id)}/content`, a)),
  T("ai_draft_email", "Draft email with AI", "Write an email in the team's brand voice from a web page (url) and/or a brief, using Delivrie's AI writer. Returns subject, preview text and blocks; pass target to write it straight into a template or draft broadcast.", s({ url: str("A page to write from, e.g. a blog post or product page"), brief: str("What the email is for"), kind: { type: "string", enum: ["broadcast", "template"] }, length: { type: "string", enum: ["short", "medium", "long"] }, tone: str("Optional tone for this email"), target: { type: "object", properties: { type: { type: "string", enum: ["template", "broadcast"] }, id: str("Id") }, additionalProperties: false, description: "Write into this template or draft broadcast" } }), EXTERNAL_EDIT, (a, c) => c("POST", "/ai/draft", a)),

  // suppressions
  T("list_suppressions", "List suppressions", "Addresses Delivrie won't send to (bounces, complaints, manual).", s({}), RO, (_a, c) => c("GET", "/suppressions", null)),
  T("add_suppression", "Add suppression", "Stop sending to one or more addresses.", s({ emails: arr("Addresses") }, ["emails"]), WRITE, (a, c) => c("POST", "/suppressions", { emails: a.emails })),
  T("remove_suppression", "Remove suppression", "Allow sending to an address again.", s({ email: str("Address") }, ["email"]), DESTROY, (a, c) => c("DELETE", `/suppressions/${enc(a.email)}`, {})),

  // insight & account
  T("get_metrics", "Get metrics", "Sent, delivered, opened, clicked, bounced and complained totals and rates.", s({ days: num("Look-back window, 1-90, default 15"), domain_id: str("Only this domain") }), RO, (a, c) => c("GET", `/metrics${q({ days: a.days || 15, domain_id: a.domain_id })}`, null)),
  T("list_logs", "List API logs", "Recent API requests with status codes.", s({ limit: num("1-100, default 20") }), RO, (a, c) => c("GET", `/logs${q({ limit: a.limit || 20 })}`, null)),
  T("get_log", "Get API log", "One API request with its request and response bodies.", s({ id: str("Log id") }, ["id"]), RO, (a, c) => c("GET", `/logs/${enc(a.id)}`, null)),
  T("get_usage", "Get usage", "Plan, emails sent this month and today, the allowance, and pay-as-you-go credits. period: \"30d\" adds the last 30 days: emails, busiest day, domains and team members.", s({ period: { type: "string", enum: ["30d"], description: "Optional: \"30d\" adds the last 30 days of sending" } }), RO, (a, c) => c("GET", `/usage${q({ period: a.period })}`, null)),
  T("get_pricing", "Get pricing", "Delivrie's published plans, limits, overage rates, contacts add-ons and credits (the same as delivrie.io/pricing.json).", s({}), RO, (_a, c) => c("GET", "/pricing", null)),
  T("recommend_plan", "Recommend a plan", "Which plan fits, using the team's last 30 days of sending (or the numbers you give): each plan's estimated monthly cost, whether it has room for the domains, members and busiest day, and the cheapest that fits. Never upgrades: a person confirms upgrades in Billing.", s({ emails: num("Optional: emails a month to plan for, instead of the last 30 days"), domains: num("Optional: custom domains needed"), members: num("Optional: team members needed"), peak_day: num("Optional: busiest day's emails") }), RO, (a, c) => c("GET", `/pricing/recommend${q({ emails: a.emails, domains: a.domains, members: a.members, peak_day: a.peak_day })}`, null)),
  T("list_api_keys", "List API keys", "API keys (tokens are never shown).", s({}), RO, (_a, c) => c("GET", "/api-keys", null)),
];

const INSTRUCTIONS = `Delivrie: email API for transactional email, broadcasts, automations and an inbox.
- Send only from verified domains. Call list_domains first if you're unsure which sender to use.
- Prefer published templates (send_email with template) for repeat emails; list_templates shows aliases.
- Test addresses: delivered@test.delivrie.io, bounced@test.delivrie.io, complained@test.delivrie.io.
- For support work: list_inbox_threads (needs_reply: true), get_inbox_thread, then reply_to_thread, or create_draft when a person should review first. list_inboxes shows each inbox and its agent.
- Events (send_event) start live automations listening for that event name.
- What you can call depends on the API key or the scopes approved for this app (send, read, manage).`;

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

// Secrets never go back to the assistant: API key tokens, webhook signing secrets and the like are replaced with a
// pointer to the dashboard, where a person can copy them. (Assistant platforms forbid passing authentication
// secrets through a conversation, and a secret in a chat log is a leaked secret.)
const SECRET_KEY = /^(token|secret|signing_secret|api_token|password|client_secret|access_token|refresh_token)$/i;
const SECRET_VALUE = /^(dlv_|dlvo_|whsec_)[A-Za-z0-9_-]{8,}/;
export function redactSecrets(v: Any): Any {
  if (Array.isArray(v)) return v.map(redactSecrets);
  if (typeof v === "string") return SECRET_VALUE.test(v) ? "[hidden: copy it in the Delivrie dashboard]" : v;
  if (!v || typeof v !== "object") return v;
  const out: Any = {};
  for (const [k, x] of Object.entries(v)) out[k] = SECRET_KEY.test(k) && x != null ? "[hidden: copy it in the Delivrie dashboard]" : redactSecrets(x);
  return out;
}

export async function handleMcp(req: Request, call: Call): Promise<Response> {
  const headers = { "content-type": "application/json", ...CORS };
  if (req.method === "GET" || req.method === "HEAD") return new Response(req.method === "HEAD" ? null : JSON.stringify({ error: "This server answers POST requests (Streamable HTTP with JSON responses)." }), { status: 405, headers: { ...headers, allow: "POST, DELETE" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { ...CORS, allow: "POST, DELETE" } });
  const msg = await req.json().catch(() => null);
  if (!msg) return new Response(JSON.stringify(rpcErr(null, -32700, "Parse error")), { status: 400, headers });
  const handle = async (m: Any) => {
    if (m.id === undefined) return null; // notification
    switch (m.method) {
      case "initialize": {
        const want = m.params?.protocolVersion;
        return rpc(m.id, { protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "delivrie", title: "Delivrie", version: "1.1.1", websiteUrl: "https://delivrie.io" }, instructions: INSTRUCTIONS });
      }
      case "ping": return rpc(m.id, {});
      case "tools/list": return rpc(m.id, { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations: { title, ...annotations } })) });
      case "resources/list": return rpc(m.id, { resources: [] });
      case "prompts/list": return rpc(m.id, { prompts: [] });
      case "tools/call": {
        const tool = TOOLS.find((t) => t.name === m.params?.name);
        if (!tool) return rpcErr(m.id, -32602, `Unknown tool ${m.params?.name}`);
        try {
          const out = redactSecrets(await tool.run(m.params?.arguments || {}, call));
          return rpc(m.id, { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: out && typeof out === "object" && !Array.isArray(out) ? out : { result: out } });
        } catch (e) {
          if (e instanceof HttpError && e.status === 401) throw e;
          const err = e as HttpError;
          return rpc(m.id, { isError: true, content: [{ type: "text", text: err.name && err.name !== "Error" ? `${err.name}: ${err.message}` : err.message }] });
        }
      }
      default: return rpcErr(m.id, -32601, `Method not found: ${m.method}`);
    }
  };
  try {
    if (Array.isArray(msg)) {
      const out = (await Promise.all(msg.map(handle))).filter(Boolean);
      return out.length ? new Response(JSON.stringify(out), { headers }) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await handle(msg);
    return out ? new Response(JSON.stringify(out), { headers }) : new Response(null, { status: 202, headers: CORS });
  } catch (e) {
    if (e instanceof HttpError) return new Response(JSON.stringify({ statusCode: e.status, name: e.name, message: e.message }), { status: e.status, headers: { ...headers, "www-authenticate": 'Bearer realm="delivrie", resource_metadata="https://delivrie.io/.well-known/oauth-protected-resource"' } });
    throw e;
  }
}

