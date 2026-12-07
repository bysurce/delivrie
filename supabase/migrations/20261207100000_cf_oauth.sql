-- "Sign in with Cloudflare" for domain DNS setup (supabase/functions/delivrie/cf_oauth.ts).
--
-- One short-lived row per authorization attempt: it holds the PKCE verifier and which team, user and domain the
-- attempt is for, keyed by an unguessable state. Cloudflare's callback is unauthenticated, so the state is the only
-- thing tying the returned code back to a team; the dashboard reads the result only for its own team.
-- Rows are read and written only by the API (service role): RLS on, no policies. Rows older than an hour are dead.

create table if not exists public.cf_oauth_requests (
  state text primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  domain_id uuid not null references public.domains (id) on delete cascade,
  code_verifier text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'error')),
  result jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists cf_oauth_requests_domain on public.cf_oauth_requests (domain_id);
alter table public.cf_oauth_requests enable row level security;
