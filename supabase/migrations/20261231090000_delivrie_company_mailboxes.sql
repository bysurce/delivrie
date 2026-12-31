-- Company mailboxes (beta, not launched): any team can give its people mailboxes on its own domain, read at
-- mail.delivrie.io/<slug>. Built on Delivrie Mail (staff_mailboxes), which so far only served Delivrie and Surce.
--
-- Off for everyone until launch: the API answers 404 unless the team has metadata.mailboxes_beta = true or the
-- function runs with MAILBOXES_PUBLIC=1. Nothing here changes what existing teams see.

-- A team's company in Delivrie Mail: its sign-in page (mail.delivrie.io/<slug>), the name shown there, and the one
-- receiving domain its mailboxes live on. One per team in the beta.
create table if not exists public.mail_orgs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null unique references public.teams(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  name text not null check (char_length(name) between 1 and 60),
  domain_id uuid not null references public.domains(id) on delete cascade,
  domain text not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mail_orgs enable row level security;
-- Team members can read their own company; changes go through the API.
drop policy if exists mail_orgs_read on public.mail_orgs;
create policy mail_orgs_read on public.mail_orgs for select to authenticated
  using (team_id in (select m.team_id from public.team_members m where m.user_id = auth.uid()));

-- Mailboxes are inboxes underneath, but they have their own plan limit: they don't count against the plan's
-- agent inboxes. Marked here so the inbox limit can leave them out.
alter table public.inboxes add column if not exists is_mailbox boolean not null default false;
update public.inboxes set is_mailbox = true where id in (select inbox_id from public.staff_mailboxes) and not is_mailbox;
create index if not exists inboxes_team_not_mailbox_idx on public.inboxes(team_id) where not is_mailbox;

-- Each mailbox agent conversation turn, for support and abuse review.
create table if not exists public.mailbox_agent_runs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid,
  question text,
  reply text,
  proposal jsonb,
  model text,
  error text,
  created_at timestamptz not null default now()
);
alter table public.mailbox_agent_runs enable row level security;
create index if not exists mailbox_agent_runs_team_idx on public.mailbox_agent_runs(team_id, created_at desc);
