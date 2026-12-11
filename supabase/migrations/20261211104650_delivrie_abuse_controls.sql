-- Abuse controls: close the holes that let a few cheap paid accounts poison the shared Amazon SES reputation in
-- November 2026. Three pieces, all read by the edge function (see index.ts bounceBreaker / reputationWatch and the
-- new-account send ramp):
--   1. team_recent_complaints(): the complaint twin of team_recent_bounces(), so the realtime breaker can pause a
--      spammy account of ANY age the moment complaints arrive, not only accounts under 14 days or over 1,000 sends.
--   2. disposable_domains + helpers: throwaway signup/sender domains that get held for review, kept apart from the
--      manually curated blocked_domains (hard bans) so the two lists stay readable.
--   3. (the ramp and the tightened thresholds live in the edge function; nothing to migrate for those.)

-- 1. ---------- realtime complaint stats, mirror of public.team_recent_bounces ----------
-- A team's last p_n reputation-counting sends in the past 7 days, and how many drew a spam complaint.
create or replace function public.team_recent_complaints(p_team uuid, p_n integer default 100)
returns table(sent bigint, complained bigint)
language sql stable security definer set search_path = public as $$
  with recent as (
    select e.id, e.status from public.emails e
     where e.team_id = p_team and e.direction = 'outbound' and e.created_at > now() - interval '7 days'
       and e.status in ('sent', 'delivered', 'delivery_delayed', 'opened', 'clicked', 'bounced', 'complained')
       and not (e.tags @> '[{"name":"system"}]'::jsonb)
       and not (array_to_string(e."to", ',') ilike '%@test.delivrie.io%')
     order by e.created_at desc limit greatest(p_n, 1))
  select count(*), count(*) filter (where status = 'complained') from recent
$$;
revoke all on function public.team_recent_complaints(uuid, integer) from public, anon, authenticated;

-- 2. ---------- disposable / throwaway email domains ----------
-- These are NOT hard bans (that's blocked_domains). A brand-new account whose owner signed up with one of these, or
-- that tries to add one as a sending domain, is held for a human review rather than refused outright, because a few
-- are occasionally used by real people. Freemail (gmail.com, outlook.com, …) is deliberately NOT in here.
create table if not exists public.disposable_domains (
  name text primary key check (name = lower(name)),
  created_at timestamptz not null default now()
);
alter table public.disposable_domains enable row level security;
revoke all on public.disposable_domains from anon, authenticated;

create or replace function public.domain_is_disposable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.disposable_domains d where lower(p_name) = d.name or lower(p_name) like '%.' || d.name);
$$;
revoke all on function public.domain_is_disposable(text) from public, anon, authenticated;

-- The domain part of an email address, disposable? (null / malformed address → false.)
create or replace function public.email_is_disposable(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_email is null or position('@' in p_email) = 0 then false
    else public.domain_is_disposable(split_part(lower(p_email), '@', 2))
  end;
$$;
revoke all on function public.email_is_disposable(text) from public, anon, authenticated;

-- A starter list of well-known throwaway-inbox providers. Extend it from Admin as new ones turn up.
insert into public.disposable_domains (name) values
  ('mailinator.com'), ('guerrillamail.com'), ('guerrillamail.net'), ('guerrillamail.org'), ('guerrillamailblock.com'),
  ('sharklasers.com'), ('grr.la'), ('10minutemail.com'), ('10minutemail.net'), ('temp-mail.org'), ('tempmail.com'),
  ('tempmailo.com'), ('tempr.email'), ('throwawaymail.com'), ('getnada.com'), ('nada.email'), ('dispostable.com'),
  ('yopmail.com'), ('yopmail.net'), ('yopmail.fr'), ('maildrop.cc'), ('mailnesia.com'), ('mohmal.com'),
  ('trashmail.com'), ('trashmail.de'), ('mytemp.email'), ('emailondeck.com'), ('fakemail.net'), ('fakeinbox.com'),
  ('mailcatch.com'), ('mintemail.com'), ('spamgourmet.com'), ('spam4.me'), ('tempinbox.com'), ('tmpmail.net'),
  ('tmpmail.org'), ('mail-temp.com'), ('burnermail.io'), ('33mail.com'), ('einrot.com'), ('cuvox.de'),
  ('dayrep.com'), ('gustr.com'), ('jourrapide.com'), ('rhyta.com'), ('superrito.com'), ('teleworm.us'),
  ('wegwerfmail.de'), ('inboxbear.com'), ('1secmail.com'), ('1secmail.org'), ('emailtemporar.com'), ('moakt.com')
on conflict (name) do nothing;
