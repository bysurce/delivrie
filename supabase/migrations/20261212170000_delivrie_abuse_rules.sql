-- Known scam patterns (Admin → Abuse rules). Learned automatically from every banned account (its link hosts, short
-- links, sending domains and scam subjects) or added by an admin. Any email, draft or prompt that matches one is a
-- scam: the account is stopped and banned on the spot (outbound_scan.ts, abuse_guard.ts).
create table if not exists public.abuse_rules (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('link_host', 'url', 'sender_domain', 'subject', 'phrase', 'from_name')),
  value text not null,
  source text not null default 'manual' check (source in ('auto', 'manual')),
  note text,
  team_id uuid,
  active boolean not null default true,
  hits int not null default 0,
  last_hit_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (kind, value)
);
alter table public.abuse_rules enable row level security;
revoke all on public.abuse_rules from public, anon, authenticated;

create or replace function public.abuse_rule_hits(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update public.abuse_rules set hits = hits + 1, last_hit_at = now() where id = any(p_ids);
$$;
revoke all on function public.abuse_rule_hits(uuid[]) from public, anon, authenticated;

-- Workspaces whose members are all banned: what Admin → Abuse rules → "Learn from banned accounts" reads.
create or replace function public.banned_teams() returns table(id uuid, name text)
language sql stable security definer set search_path = public, auth as $$
  select t.id, t.name from public.teams t
   where exists (select 1 from public.team_members m where m.team_id = t.id)
     and not exists (select 1 from public.team_members m join auth.users u on u.id = m.user_id
                      where m.team_id = t.id and (u.banned_until is null or u.banned_until <= now()));
$$;
revoke all on function public.banned_teams() from public, anon, authenticated;
