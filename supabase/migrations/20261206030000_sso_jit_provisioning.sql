-- Single sign-on, just-in-time provisioning: someone signing in through a team's identity provider for the first
-- time joins that team as a member (when the team's setup has "Just-in-time provisioning" on).
create or replace function public.sso_join_team() returns trigger language plpgsql security definer set search_path = public as $$
declare cfg record;
begin
  if coalesce(new.raw_app_meta_data->>'provider', '') not like 'sso:%' or new.email is null then return new; end if;
  for cfg in select team_id from public.sso_configs
     where status = 'active' and jit and domain is not null
       and (lower(split_part(new.email, '@', 2)) = lower(domain) or lower(split_part(new.email, '@', 2)) like '%.' || lower(domain))
  loop
    insert into public.team_members (team_id, user_id, role) values (cfg.team_id, new.id, 'member') on conflict do nothing;
  end loop;
  return new;
exception when others then
  raise warning 'sso_join_team: %', sqlerrm;
  return new;
end $$;
drop trigger if exists on_sso_user_join_team on auth.users;
create trigger on_sso_user_join_team after insert on auth.users for each row execute function public.sso_join_team();
