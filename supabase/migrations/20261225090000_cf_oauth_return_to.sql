-- "Sign in with Cloudflare" started by a partner app (Encirco sets up its customers' domains through Delivrie):
-- after Cloudflare, the browser goes back to the partner's page instead of the Delivrie dashboard.
-- Only https addresses on hosts in CLOUDFLARE_RETURN_HOSTS are accepted (cf_oauth.ts).
alter table public.cf_oauth_requests add column if not exists return_to text;
