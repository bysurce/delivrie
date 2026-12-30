-- Refuse new accounts on temporary inboxes (public.disposable_domains). Existing accounts are not affected.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_ip text := trim(split_part(coalesce(event->'metadata'->>'ip_address', ''), ',', 1));
  v_email text := lower(coalesce(event->'user'->>'email', ''));
  v_device text := coalesce(event->'user'->'user_metadata'->>'device_id', event->'user'->'raw_user_meta_data'->>'device_id', '');
  v_no jsonb := jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups are blocked for this account. Contact support@delivrie.io if you think this is a mistake.'));
begin
  if v_ip <> '' and exists (select 1 from public.blocked_ips b where b.ip = v_ip and (b.expires_at is null or b.expires_at > now())) then return v_no; end if;
  if v_email <> '' and exists (select 1 from public.banned_identities where kind = 'email' and value = public.norm_email(v_email)) then return v_no; end if;
  if v_device <> '' and exists (select 1 from public.banned_identities where kind = 'device' and value = v_device) then return v_no; end if;
  if v_email <> '' and public.email_is_disposable(v_email) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 422, 'message', 'Temporary email addresses can''t be used here. Sign up with your work or personal email.'));
  end if;
  if v_ip <> '' and v_email <> '' then
    insert into public.signup_ips (email, ip) values (v_email, v_ip) on conflict (email, ip) do update set at = now();
  end if;
  return '{}'::jsonb;
end $function$;
