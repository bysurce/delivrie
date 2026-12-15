-- Trusted senders: workspaces Delivrie staff have vetted. Delivrie's automatic checks never screen, hold, pause or ban
-- them (abuse_guard.ts teamHasStaff). Staff can still ban by hand. Set from Admin, Workspaces, the workspace, "Mark as trusted sender".
alter table public.teams add column if not exists trusted_at timestamptz;

-- Admin: which workspaces are trusted senders (badge and filter on Admin, Workspaces).
create or replace function public.admin_trusted_teams()
returns table (id uuid, name text, plan text, created_at timestamptz, trusted_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_guard();
  return query select t.id, t.name, t.plan_transactional, t.created_at, t.trusted_at from public.teams t where t.trusted_at is not null order by t.trusted_at desc;
end $$;
revoke execute on function public.admin_trusted_teams() from public, anon;
grant execute on function public.admin_trusted_teams() to authenticated;
