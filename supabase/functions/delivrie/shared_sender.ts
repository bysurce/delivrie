// The addresses on Delivrie's own domain that any workspace can send from before it has verified a domain: the one the
// docs use (onboarding@) and the platform sender the dashboard's first test email uses (SYSTEM_FROM). The rest, such as
// support@, billing@ and security@, are kept for Delivrie's own emails.
const addressIn = (from: string) => (String(from || "").match(/<([^>]+)>/)?.[1] || String(from || "")).trim().toLowerCase();

export function sharedSenders(systemFrom: string): string[] {
  const own = addressIn(systemFrom), domain = own.split("@")[1];
  return domain ? [...new Set([`onboarding@${domain}`, own])] : [];
}

export function sharedSenderMessage(systemFrom: string): string {
  const [first] = sharedSenders(systemFrom);
  return `Send from ${first} until you've verified your own domain in Domains.`;
}
