-- The abuse monitor (index.ts abuseMonitor) runs these every minute.

-- Workspaces that suddenly send far more than usual: over 300 emails in the last hour and more than 6x their average
-- hourly volume over the previous 7 days. Leaves out paused workspaces, Delivrie's own notices and test addresses.
create or replace function public.monitor_volume_spikes()
returns table(team_id uuid, last_hour bigint, usual_hourly numeric)
language sql stable security definer set search_path = public as $$
  with e as (
    select e.team_id, e.created_at from public.emails e
     where e.direction = 'outbound' and e.created_at > now() - interval '7 days 1 hour'
       and not (e.tags @> '[{"name":"system"}]'::jsonb) and not (array_to_string(e."to", ',') ilike '%@test.delivrie.io%')
  ), s as (
    select team_id,
           count(*) filter (where created_at > now() - interval '1 hour') last_hour,
           count(*) filter (where created_at <= now() - interval '1 hour') / 168.0 usual
      from e group by 1)
  select s.team_id, s.last_hour, s.usual from s join public.teams t on t.id = s.team_id
   where t.sending_paused_at is null and s.last_hour > 300 and s.last_hour > 6 * s.usual;
$$;
revoke all on function public.monitor_volume_spikes() from public, anon, authenticated;

-- Accounts not banned yet that used a browser or network address of a banned account (ban evasion). Delivrie staff
-- and addresses staff use are never matched.
create or replace function public.monitor_linked_to_banned()
returns table(user_id uuid, why text)
language sql stable security definer set search_path = public, auth as $$
  select distinct on (u.id) u.id,
         case when d.device is not null then 'Same browser as a banned account' else 'Same network address as a banned account' end
    from auth.users u
    left join public.account_devices d on d.user_id = u.id and d.device in (select value from public.banned_identities where kind = 'device')
    left join public.account_ips a on a.user_id = u.id and a.ip in (select ip from public.blocked_ips where expires_at is null or expires_at > now())
   where (u.banned_until is null or u.banned_until <= now())
     and u.id not in (select user_id from public.platform_admins)
     and (d.device is not null or (a.ip is not null and a.ip not in (select a2.ip from public.account_ips a2 where a2.user_id in (select user_id from public.platform_admins))))
   order by u.id, (d.device is not null) desc;
$$;
revoke all on function public.monitor_linked_to_banned() from public, anon, authenticated;
