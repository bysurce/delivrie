-- Banned people stay out, and honest new accounts can ask for a higher limit.
--
-- 1. Ban evasion. Banning someone now also bans their email (normalised, so jane.doe+2@gmail.com = janedoe@gmail.com)
--    and every browser they've used (a random device id the dashboard keeps in the browser). A sign-up from a banned
--    email, browser or network address is refused, and an existing account seen on a banned browser is banned
--    (index.ts checkDevice). Unbanning removes all of it.
-- 2. Limit requests. A new account that hits its daily limit can ask for more from the dashboard; admins approve or
--    decline in Admin → Spam review.

create table if not exists public.banned_identities (
  kind text not null check (kind in ('email', 'device')),
  value text not null,
  user_id uuid,
  reason text,
  created_at timestamptz not null default now(),
  primary key (kind, value)
);
alter table public.banned_identities enable row level security;
revoke all on public.banned_identities from public, anon, authenticated;
create index if not exists banned_identities_user on public.banned_identities (user_id);

create table if not exists public.account_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, device)
);
alter table public.account_devices enable row level security;
revoke all on public.account_devices from public, anon, authenticated;
create index if not exists account_devices_device on public.account_devices (device);

-- jane.doe+promo@gmail.com and JaneDoe@googlemail.com are the same inbox.
create or replace function public.norm_email(e text) returns text language sql immutable as $$
  select case
    when split_part(lower(e), '@', 2) in ('gmail.com', 'googlemail.com')
      then replace(split_part(split_part(lower(e), '@', 1), '+', 1), '.', '') || '@gmail.com'
    else split_part(split_part(lower(e), '@', 1), '+', 1) || '@' || split_part(lower(e), '@', 2)
  end
$$;

-- Records a browser for an account; says whether that browser belongs to a banned account.
create or replace function public.note_device(p_user uuid, p_device text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_device is null or length(p_device) < 16 or length(p_device) > 80 then return false; end if;
  insert into public.account_devices (user_id, device) values (p_user, p_device)
  on conflict (user_id, device) do update set last_seen = now();
  return exists (select 1 from public.banned_identities where kind = 'device' and value = p_device);
end $$;
revoke all on function public.note_device(uuid, text) from public, anon, authenticated;

create or replace function public.ban_identities(p_user uuid, p_email text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.platform_admins where user_id = p_user) then return; end if;
  if p_email is not null and p_email <> '' then
    insert into public.banned_identities (kind, value, user_id, reason) values ('email', public.norm_email(p_email), p_user, p_reason)
    on conflict (kind, value) do nothing;
  end if;
  insert into public.banned_identities (kind, value, user_id, reason)
  select 'device', d.device, p_user, p_reason from public.account_devices d
   where d.user_id = p_user
     and not exists (select 1 from public.account_devices s where s.device = d.device and s.user_id in (select user_id from public.platform_admins))
  on conflict (kind, value) do nothing;
end $$;
revoke all on function public.ban_identities(uuid, text, text) from public, anon, authenticated;

create or replace function public.on_user_ban() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if new.banned_until is not null and new.banned_until > now() and (old.banned_until is null or old.banned_until <= now()) then
    perform public.block_user_ips(new.id, new.email, 'Account banned');
    perform public.ban_identities(new.id, new.email, 'Account banned');
  elsif (new.banned_until is null or new.banned_until <= now()) and old.banned_until is not null and old.banned_until > now() then
    delete from public.blocked_ips where user_id = new.id;
    delete from public.banned_identities where user_id = new.id;
  end if;
  return new;
exception when others then
  raise warning 'on_user_ban: %', sqlerrm;
  return new;
end $$;
revoke all on function public.on_user_ban() from public, anon, authenticated;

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
  if v_ip <> '' and v_email <> '' then
    insert into public.signup_ips (email, ip) values (v_email, v_ip) on conflict (email, ip) do update set at = now();
  end if;
  return '{}'::jsonb;
end $function$;
grant select on public.banned_identities to supabase_auth_admin;
grant execute on function public.norm_email(text) to supabase_auth_admin;

-- Backfill: everyone already banned.
select public.ban_identities(u.id, u.email, 'Account banned') from auth.users u where u.banned_until > now();

create table if not exists public.limit_requests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
alter table public.limit_requests enable row level security;
revoke all on public.limit_requests from public, anon, authenticated;
