-- block_user_ips left an address open when "a paying customer" also used it. Scam rings pay for a plan (often with
-- stolen cards) so their shared address counted as a paying customer's and was never blocked. A paying workspace
-- now only protects an address while it's in good standing: sending not paused and at least one member not banned.
create or replace function public.block_user_ips(p_user uuid, p_email text, p_reason text) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  insert into public.blocked_ips (ip, reason, user_id, user_email, expires_at)
  select ip, coalesce(p_reason, 'Account banned'), p_user, p_email, now() + interval '90 days'
    from public.ips_of_user(p_user) ip
   where not exists (
     select 1 from public.account_ips a
      where a.ip = ip.ip and a.user_id is distinct from p_user and (
        a.user_id in (select user_id from public.platform_admins)
        or (a.user_id not in (select id from auth.users where banned_until > now()) and (
          a.team_id in (select id from public.teams where coalesce(plan_transactional, 'free') <> 'free' and sending_paused_at is null)
          or a.user_id in (select m.user_id from public.team_members m join public.teams t on t.id = m.team_id where coalesce(t.plan_transactional, 'free') <> 'free' and t.sending_paused_at is null)))))
  on conflict (ip) do update set expires_at = excluded.expires_at, reason = excluded.reason, user_id = excluded.user_id, user_email = excluded.user_email;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.block_user_ips(uuid, text, text) from public, anon, authenticated;
