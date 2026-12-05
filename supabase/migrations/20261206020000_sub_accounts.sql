-- Sub-accounts: teams owned by another team (one per customer of a platform built on Delivrie). They have no members;
-- the parent manages them with its API key (Delivrie-Account header). They share the parent's plan, and their
-- sending counts toward the parent's allowance and bill.
alter table public.teams add column if not exists parent_team_id uuid references public.teams(id) on delete cascade;
alter table public.teams add column if not exists client_id text;
alter table public.teams add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.teams add column if not exists closed_at timestamptz;
create index if not exists teams_parent on public.teams (parent_team_id) where parent_team_id is not null;
create unique index if not exists teams_parent_client on public.teams (parent_team_id, client_id) where client_id is not null;

-- Billable sends for a team include its sub-accounts' (the parent pays for them).
create or replace function public.team_usage(p_team uuid, p_from timestamp with time zone, p_to timestamp with time zone default now())
returns bigint language sql stable security definer set search_path to 'public' as $$
  select count(*) from public.emails
   where team_id in (select p_team union all select id from public.teams where parent_team_id = p_team)
     and direction = 'outbound'
     and (broadcast_id is null or created_at >= '2027-01-01T00:00:00Z')
     and created_at >= p_from and created_at < p_to
     and not (tags @> '[{"name":"system"}]'::jsonb);
$$;

-- A sub-account's plan follows its parent's.
create or replace function public.sync_sub_account_plans() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.plan_transactional is distinct from old.plan_transactional then
    update public.teams set plan_transactional = new.plan_transactional where parent_team_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists teams_sync_sub_account_plans on public.teams;
create trigger teams_sync_sub_account_plans after update of plan_transactional on public.teams for each row execute function public.sync_sub_account_plans();
