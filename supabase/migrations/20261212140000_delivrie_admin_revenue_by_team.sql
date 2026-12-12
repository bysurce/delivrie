-- Admin → Overview → Revenue: one row per workspace with who pays, how much, and whether they've sent email.
-- Amounts are US cents (naira converted, as in admin_overview). Emails leave out Delivrie's own notices and test
-- addresses.
create or replace function public.admin_revenue_by_team()
returns table(team_id uuid, team text, owner_email text, owner_banned boolean, plan text, created_at timestamptz,
              paid_30d bigint, paid_all bigint, payments int, failed_payments int, last_paid_at timestamptz,
              emails_30d bigint, emails_all bigint, last_email_at timestamptz, paused boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.admin_guard();
  return query
  with inv as (
    select i.team_id,
           sum(public.invoice_usd(i)) filter (where i.status = 'success' and i.created_at > now() - interval '30 days')::bigint p30,
           sum(public.invoice_usd(i)) filter (where i.status = 'success')::bigint pall,
           count(*) filter (where i.status = 'success')::int n_ok,
           count(*) filter (where i.status <> 'success')::int n_bad,
           max(i.created_at) filter (where i.status = 'success') last_ok
      from public.billing_invoices i group by 1),
  em as (
    select e.team_id,
           count(*) filter (where e.created_at > now() - interval '30 days') n30,
           count(*) nall,
           max(e.created_at) last_at
      from public.emails e
     where e.direction = 'outbound' and not (e.tags @> '[{"name":"system"}]'::jsonb)
       and not (array_to_string(e."to", ',') ilike '%@test.delivrie.io%')
     group by 1),
  own as (
    select distinct on (m.team_id) m.team_id, u.email::text email, (u.banned_until > now()) banned
      from public.team_members m join auth.users u on u.id = m.user_id
     order by m.team_id, (m.role = 'admin') desc, m.created_at)
  select t.id, t.name, own.email, coalesce(own.banned, false), coalesce(t.plan_transactional, 'free'), t.created_at,
         coalesce(inv.p30, 0), coalesce(inv.pall, 0), coalesce(inv.n_ok, 0), coalesce(inv.n_bad, 0), inv.last_ok,
         coalesce(em.n30, 0), coalesce(em.nall, 0), em.last_at, t.sending_paused_at is not null
    from public.teams t
    left join inv on inv.team_id = t.id
    left join em on em.team_id = t.id
    left join own on own.team_id = t.id
   order by coalesce(inv.pall, 0) desc, coalesce(em.nall, 0) desc;
end $$;
revoke all on function public.admin_revenue_by_team() from public, anon;
grant execute on function public.admin_revenue_by_team() to authenticated;
