-- Step 1 of 2. Safe to apply at any time; apply it BEFORE deploying the site and functions that use it.
--
-- Network addresses that Supabase Auth reports (the before-user-created hook and auth.sessions.ip) aren't proof of
-- where a request came from, so they're no longer used to decide which addresses a ban blocks. The API records the
-- address it saw instead: just before an email sign-up (signup_tickets) and whenever someone uses the dashboard or
-- API (account_ips, through note_ip).
create table if not exists public.signup_tickets (
  email text primary key,
  ip text not null,
  at timestamptz not null default now()
);
alter table public.signup_tickets enable row level security;
revoke all on public.signup_tickets from public, anon, authenticated;
grant select, insert, update, delete on public.signup_tickets to service_role;

alter table public.signup_ips add column if not exists verified boolean not null default false;

drop trigger if exists note_session_ip on auth.sessions;
drop function if exists public.note_session_ip();

create or replace function public.ips_of_user(p_user uuid) returns setof text
language sql stable security definer set search_path = public, auth as $$
  select distinct ip from (
    select ip from public.account_ips where user_id = p_user
    union all
    select si.ip from public.signup_ips si join auth.users u on lower(u.email) = si.email where u.id = p_user and si.verified
  ) x where ip is not null and ip <> '';
$$;
revoke all on function public.ips_of_user(uuid) from public, anon, authenticated;
