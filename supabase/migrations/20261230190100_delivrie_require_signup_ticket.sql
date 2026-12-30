-- Step 2 of 2. Apply AFTER the site and functions are live: from here on, an email sign-up needs a ticket the API
-- issued for that address in the last 15 minutes. Google, GitHub and SSO sign-ups don't use tickets.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_ip text := trim(split_part(coalesce(event->'metadata'->>'ip_address', ''), ',', 1));
  v_email text := lower(trim(coalesce(event->'user'->>'email', '')));
  v_provider text := coalesce(nullif(event->'user'->'app_metadata'->>'provider', ''), 'email');
  v_device text := coalesce(event->'user'->'user_metadata'->>'device_id', event->'user'->'raw_user_meta_data'->>'device_id', '');
  v_ticket_ip text;
  v_no jsonb := jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups are blocked for this account. Contact support@delivrie.io if you think this is a mistake.'));
begin
  if v_ip <> '' and exists (select 1 from public.blocked_ips b where b.ip = v_ip and (b.expires_at is null or b.expires_at > now())) then return v_no; end if;
  if v_email <> '' and exists (select 1 from public.banned_identities where kind = 'email' and value = public.norm_email(v_email)) then return v_no; end if;
  if v_device <> '' and exists (select 1 from public.banned_identities where kind = 'device' and value = v_device) then return v_no; end if;
  if v_email <> '' and public.email_is_disposable(v_email) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 422, 'message', 'Temporary email addresses can''t be used here. Sign up with your work or personal email.'));
  end if;
  if v_provider = 'email' then
    select t.ip into v_ticket_ip from public.signup_tickets t where t.email = v_email and t.at > now() - interval '15 minutes';
    if v_ticket_ip is null then
      return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Refresh the page and try signing up again.'));
    end if;
    if exists (select 1 from public.blocked_ips b where b.ip = v_ticket_ip and (b.expires_at is null or b.expires_at > now())) then return v_no; end if;
    insert into public.signup_ips (email, ip, verified) values (v_email, v_ticket_ip, true) on conflict (email, ip) do update set at = now(), verified = true;
    delete from public.signup_tickets where at < now() - interval '1 day';
  end if;
  return '{}'::jsonb;
end $function$;
