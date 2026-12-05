-- agents.delivrie.io serves every team's instant agent addresses: the row can't be deleted, or moved to another
-- team, by anything short of a migration that drops this trigger first.
create or replace function public.protect_agent_domain() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and old.name = 'agents.delivrie.io' then
    raise exception 'agents.delivrie.io is managed by Delivrie and can''t be deleted';
  end if;
  if tg_op = 'UPDATE' and old.name = 'agents.delivrie.io' and (new.team_id is distinct from old.team_id or new.name is distinct from old.name or new.receiving_enabled is distinct from old.receiving_enabled) then
    raise exception 'agents.delivrie.io is managed by Delivrie: its team, name and receiving can''t change';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists protect_agent_domain on public.domains;
create trigger protect_agent_domain before update or delete on public.domains for each row execute function public.protect_agent_domain();
