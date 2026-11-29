-- Which changelog entries have been emailed to users (see supabase/functions/delivrie/changelog.ts).
create table if not exists public.changelog_emails (
  entry_id text primary key,
  broadcast_id uuid references public.broadcasts(id) on delete set null,
  sent_at timestamptz not null default now()
);
alter table public.changelog_emails enable row level security; -- server only: no policies
