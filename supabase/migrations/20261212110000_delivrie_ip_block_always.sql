-- A banned person's network addresses are always blocked. The only exception left is an address Delivrie's own staff
-- have used, so a ban can never lock the team out of the admin area.
create or replace function public.block_user_ips(p_user uuid, p_email text, p_reason text) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  insert into public.blocked_ips (ip, reason, user_id, user_email, expires_at)
  select ip, coalesce(p_reason, 'Account banned'), p_user, p_email, now() + interval '90 days'
    from public.ips_of_user(p_user) ip
   where not exists (select 1 from public.account_ips a where a.ip = ip.ip and a.user_id in (select user_id from public.platform_admins))
  on conflict (ip) do update set expires_at = excluded.expires_at, reason = excluded.reason, user_id = excluded.user_id, user_email = excluded.user_email;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.block_user_ips(uuid, text, text) from public, anon, authenticated;
