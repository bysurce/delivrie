-- Risk score (risk.ts): every workspace gets 0–100 from four parts of 25 (sending volume, content, sign-up, domain
-- ownership). 75+ is banned automatically; 50–74 is flagged for a person to look at; below 50 is normal.
alter table public.teams add column if not exists risk_score int;
alter table public.teams add column if not exists risk_parts jsonb;
alter table public.teams add column if not exists risk_at timestamptz;

-- Everything the score needs about a workspace's sending and its people, in one round trip.
create or replace function public.team_risk_stats(p_team uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'auth' as $$
  with t as (select id, name, created_at, created_by from public.teams where id = p_team),
  out as (select created_at, status, screening from public.emails where team_id = p_team and direction = 'outbound' and created_at > now() - interval '30 days'),
  hours as (select date_trunc('hour', created_at) h, count(*) n from out group by 1),
  recent as (select status from public.emails where team_id = p_team and direction = 'outbound' order by created_at desc limit 200),
  mem as (select user_id from public.team_members where team_id = p_team)
  select jsonb_build_object(
    'name', t.name, 'created_at', t.created_at,
    'email', (select email from auth.users where id = t.created_by),
    'sent_total', (select count(*) from public.emails where team_id = p_team and direction = 'outbound'),
    'first_send', (select min(created_at) from public.emails where team_id = p_team and direction = 'outbound'),
    'sent_24h', (select count(*) from out where created_at > now() - interval '24 hours'),
    'peak_hour', (select max(n) from hours),
    'peak_hour_at', (select h from hours order by n desc, h limit 1),
    'usual_hourly', (select count(*)::numeric / 168 from out where created_at between now() - interval '8 days' and now() - interval '1 day'),
    'first_bulk_at', (select min(h) from hours where n >= 50),
    'recent_n', (select count(*) from recent where status not in ('queued','scheduled','canceled','held','suppressed')),
    'recent_bounced', (select count(*) from recent where status = 'bounced'),
    'recent_complained', (select count(*) from recent where status = 'complained'),
    'complaints_week1', (select count(*) from public.email_events v where v.team_id = p_team and v.type = 'complained' and v.created_at < t.created_at + interval '7 days'),
    'max_screen', (select max((screening->>'score')::numeric) from out where screening ? 'score'),
    'held_spam', (select count(*) from public.emails where team_id = p_team and status = 'held' and held_reason = 'spam' and created_at > now() - interval '7 days'),
    'linked_banned', exists (
      select 1 from mem m join public.account_ips a on a.user_id = m.user_id
        join public.account_ips b on b.ip = a.ip and b.user_id <> m.user_id
        join auth.users u on u.id = b.user_id and u.banned_until > now()
      union all
      select 1 from mem m join public.account_devices a on a.user_id = m.user_id
        join public.account_devices b on b.device = a.device and b.user_id <> m.user_id
        join auth.users u on u.id = b.user_id and u.banned_until > now()),
    'domains', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'status', d.status, 'created_at', d.created_at)) from public.domains d where d.team_id = p_team), '[]'::jsonb)
  ) from t;
$$;
revoke all on function public.team_risk_stats(uuid) from public, anon, authenticated;
grant execute on function public.team_risk_stats(uuid) to service_role;

-- Admin: latest score per workspace (Workspaces list).
create or replace function public.admin_team_risks()
returns table (id uuid, risk_score int, risk_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_guard();
  return query select t.id, t.risk_score, t.risk_at from public.teams t where t.risk_score is not null;
end $$;
revoke execute on function public.admin_team_risks() from public, anon;
grant execute on function public.admin_team_risks() to authenticated;
