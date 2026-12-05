-- Meeting invites received in the Inbox (see supabase/functions/delivrie/calendar.ts): one row per event per inbox
-- address, updated by later invites with the same UID and cancelled by a CANCEL.
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  inbox_id uuid,
  thread_id uuid,
  email_id uuid references public.emails(id) on delete set null,
  address text not null,
  uid text not null,
  sequence int not null default 0,
  method text,
  summary text,
  description text,
  location text,
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  timezone text,
  organizer text,
  attendees jsonb not null default '[]'::jsonb,
  status text not null default 'needs_action',
  response_email_id uuid,
  responded_at timestamptz,
  raw text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, address, uid)
);
create index if not exists calendar_events_team_start on public.calendar_events (team_id, starts_at);
alter table public.calendar_events enable row level security;
create policy "team members read their calendar events" on public.calendar_events for select using (team_id in (select team_id from public.team_members where user_id = auth.uid()));
