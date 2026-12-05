-- Agent mail: pods (groups of inboxes), inbox settings (display name, signature, metadata, deactivation),
-- allow/block lists, pod-scoped API keys, a live event stream for WebSockets, and IMAP message numbering.

create table if not exists public.pods (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null,
  client_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pods_team_client_id_key on public.pods(team_id, client_id) where client_id is not null;
create index if not exists pods_team_idx on public.pods(team_id, created_at desc);
alter table public.pods enable row level security;

alter table public.inboxes
  add column if not exists pod_id uuid references public.pods(id) on delete restrict,
  add column if not exists client_id text,
  add column if not exists display_name text,
  add column if not exists signature_text text,
  add column if not exists signature_html text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists deactivated_at timestamptz,
  add column if not exists deactivate_at timestamptz,
  add column if not exists send_rules jsonb not null default '{}'::jsonb,
  add column if not exists receive_rules jsonb not null default '{}'::jsonb;
create index if not exists inboxes_pod_idx on public.inboxes(pod_id) where pod_id is not null;
create unique index if not exists inboxes_team_client_id_key on public.inboxes(team_id, client_id) where client_id is not null;

alter table public.api_keys add column if not exists pod_id uuid references public.pods(id) on delete cascade;
create index if not exists api_keys_pod_id_idx on public.api_keys(pod_id) where pod_id is not null;

-- Events for the WebSocket stream: every webhook-worthy event, kept 3 days, read in id order.
create table if not exists public.live_events (
  id bigint generated always as identity primary key,
  team_id uuid not null,
  inbox_id uuid,
  pod_id uuid,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists live_events_team_idx on public.live_events(team_id, id);
create index if not exists live_events_created_idx on public.live_events(created_at);
alter table public.live_events enable row level security;

-- IMAP: a stable, increasing number per message (used as the UID) and the message's flags.
alter table public.emails add column if not exists imap_uid bigint generated always as identity;
create unique index if not exists emails_imap_uid_key on public.emails(imap_uid);
alter table public.emails add column if not exists imap_flags text[] not null default '{}';
