-- Unbanning an account undoes what the automatic ban did to it, not just the sign-in ban:
--   * patterns learned from that account stop matching (they'd ban it again on its next send);
--   * API keys the ban switched off come back (only keys expired by the ban itself, within a minute of it);
--   * its volume is approved, so the spike monitor doesn't stop it again for the same kind of send.
create or replace function public.restore_after_unban(p_teams uuid[])
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r int := 0; k int := 0;
begin
  if p_teams is null or cardinality(p_teams) = 0 then return jsonb_build_object('rules', 0, 'keys', 0); end if;
  update public.abuse_rules set active = false where team_id = any(p_teams) and active;
  get diagnostics r = row_count;
  update public.api_keys key set expires_at = null
   where key.team_id = any(p_teams) and key.expires_at is not null and key.expires_at <= now()
     and exists (select 1 from public.audit_logs a where a.team_id = key.team_id and a.action = 'account.banned'
                  and abs(extract(epoch from (a.created_at - key.expires_at))) < 60);
  get diagnostics k = row_count;
  update public.teams set volume_approved_at = coalesce(volume_approved_at, now()) where id = any(p_teams);
  return jsonb_build_object('rules', r, 'keys', k);
end $$;
revoke all on function public.restore_after_unban(uuid[]) from public, anon, authenticated;
grant execute on function public.restore_after_unban(uuid[]) to service_role;

create or replace function public.admin_ban_user(p_user uuid, p_banned boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'auth' as $function$
declare blocked int := 0; who text;
begin
  perform public.admin_guard('admin');
  if p_user = auth.uid() then raise exception 'You can''t ban yourself'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'Remove their admin access first'; end if;
  select email into who from auth.users where id = p_user;
  if who is null then raise exception 'User not found'; end if;
  if p_banned then
    blocked := public.block_user_ips(p_user, who, coalesce(nullif(trim(p_reason), ''), 'Account banned'));
    update auth.users set banned_until = '2999-01-01' where id = p_user;
    delete from auth.sessions where user_id = p_user;
    delete from auth.refresh_tokens where user_id = p_user::text;
    update public.teams t set sending_paused_at = now(), sending_paused_reason = coalesce(nullif(trim(p_reason), ''), 'Account banned')
     where t.id in (select m.team_id from public.team_members m where m.user_id = p_user)
       and not exists (select 1 from public.team_members o where o.team_id = t.id and o.user_id <> p_user);
  else
    update auth.users set banned_until = null where id = p_user;
    delete from public.blocked_ips where user_id = p_user;
    perform public.restore_after_unban(array(select m.team_id from public.team_members m where m.user_id = p_user));
  end if;
  return jsonb_build_object('banned', p_banned, 'ips_blocked', (select count(*) from public.blocked_ips where user_id = p_user));
end $function$;
