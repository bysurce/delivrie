-- Staff mail (mail.delivrie.io): an internal web mail app for Delivrie employees, on top of the Inbox.
-- Each mailbox is an inbox in Delivrie's own team (name@delivrie.io) with its own password. Signing in creates an
-- API key limited to that inbox (api_keys.mail_session), so the existing inbox routes do the rest.
create table if not exists public.staff_mailboxes (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  inbox_id uuid not null unique references public.inboxes(id) on delete cascade,
  address text not null unique,
  password_hash text,
  password_set_at timestamptz,
  must_change boolean not null default true,
  disabled_at timestamptz,
  forward_to text[] not null default '{}',
  last_login_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
-- Only the API (service role) reads this table: no policies, so nobody signed in to Supabase can see the hashes.
alter table public.staff_mailboxes enable row level security;

-- Sign-in sessions are inbox keys marked as mail sessions, hidden from the team's API keys page.
alter table public.api_keys add column if not exists mail_session boolean not null default false;
create index if not exists api_keys_mail_session_idx on public.api_keys(team_id) where mail_session;
