-- From 1 January 2027, broadcast emails count toward a plan's monthly emails (API sends always have).
-- Keep the date in step with BROADCASTS_COUNT_FROM in supabase/functions/delivrie/util.ts.
create or replace function public.team_usage(p_team uuid, p_from timestamptz, p_to timestamptz default now()) returns bigint
language sql stable security definer set search_path = public as $$
  select count(*) from public.emails
   where team_id = p_team and direction = 'outbound'
     and (broadcast_id is null or created_at >= '2027-01-01T00:00:00Z')
     and created_at >= p_from and created_at < p_to
     and not (tags @> '[{"name":"system"}]'::jsonb);
$$;
revoke execute on function public.team_usage(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.team_daily_usage(p_team uuid, p_from timestamptz, p_to timestamptz default now())
returns table(day date, n bigint)
language sql stable security definer set search_path = public as $$
  select (created_at at time zone 'utc')::date as day, count(*) as n from public.emails
   where team_id = p_team and direction = 'outbound'
     and (broadcast_id is null or created_at >= '2027-01-01T00:00:00Z')
     and created_at >= p_from and created_at < p_to
     and not (tags @> '[{"name":"system"}]'::jsonb)
   group by 1 order by 1;
$$;
revoke execute on function public.team_daily_usage(uuid, timestamptz, timestamptz) from public, anon, authenticated;
