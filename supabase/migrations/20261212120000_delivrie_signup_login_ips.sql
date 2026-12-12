-- Every account gets its network addresses on record from the first moment, so a ban can always block them:
--   - the sign-up address (from the before-user-created hook), even if the person never confirms or signs in;
--   - every sign-in address (copied from auth.sessions, which is emptied when someone is banned).
-- Before this, addresses were only noted when someone used the dashboard or API, so a scammer who signed up and was
-- banned before doing anything left nothing to block.
create table if not exists public.signup_ips (
  email text not null,
  ip text not null,
  at timestamptz not null default now(),
  primary key (email, ip)
);
alter table public.signup_ips enable row level security;
revoke all on public.signup_ips from public, anon, authenticated;

create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_ip text := trim(split_part(coalesce(event->'metadata'->>'ip_address', ''), ',', 1));
  v_email text := lower(coalesce(event->'user'->>'email', ''));
begin
  if v_ip <> '' and exists (select 1 from public.blocked_ips b where b.ip = v_ip and (b.expires_at is null or b.expires_at > now())) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups from this network are blocked. Contact support@delivrie.io if you think this is a mistake.'));
  end if;
  if v_ip <> '' and v_email <> '' then
    insert into public.signup_ips (email, ip) values (v_email, v_ip) on conflict (email, ip) do update set at = now();
  end if;
  return '{}'::jsonb;
end $function$;

create or replace function public.note_session_ip() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if new.ip is not null then
    insert into public.account_ips (user_id, team_id, ip) values (new.user_id, null, host(new.ip))
    on conflict (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(team_id, '00000000-0000-0000-0000-000000000000'::uuid), ip)
    do update set last_seen = now();
  end if;
  return new;
end $$;
drop trigger if exists note_session_ip on auth.sessions;
create trigger note_session_ip after insert on auth.sessions for each row execute function public.note_session_ip();

create or replace function public.ips_of_user(p_user uuid) returns setof text
language sql stable security definer set search_path = public, auth as $$
  select distinct ip from (
    select ip from public.account_ips where user_id = p_user
    union all
    select host(s.ip) from auth.sessions s where s.user_id = p_user and s.ip is not null
    union all
    select si.ip from public.signup_ips si join auth.users u on lower(u.email) = si.email where u.id = p_user
  ) x where ip is not null and ip <> '';
$$;
revoke all on function public.ips_of_user(uuid) from public, anon, authenticated;

-- Keep what's already known: current sign-ins.
insert into public.account_ips (user_id, team_id, ip)
select distinct s.user_id, null::uuid, host(s.ip) from auth.sessions s where s.ip is not null
on conflict do nothing;
