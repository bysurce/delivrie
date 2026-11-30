-- Guardrails for API keys handed to agents, and a team-wide "pause all sending" switch.

-- Per-key limits and rules (all optional; empty means no limit).
alter table public.api_keys
  add column if not exists daily_limit integer check (daily_limit > 0),
  add column if not exists monthly_limit integer check (monthly_limit > 0),
  add column if not exists expires_at timestamptz,
  add column if not exists recipient_rule text not null default 'any' check (recipient_rule in ('any', 'contacts', 'domains')),
  add column if not exists recipient_domains text[] not null default '{}',
  add column if not exists approval_over integer check (approval_over > 0);

-- emails.api_key_id already records which key sent each email; this index makes per-key limits quick to count.
alter table public.emails add column if not exists api_key_id uuid;
create index if not exists emails_api_key_created_idx on public.emails (api_key_id, created_at) where api_key_id is not null;

-- "held": waiting for a person to approve it (held_reason = 'approval'), or stopped because the team paused
-- all sending (held_reason = 'paused'). Held emails are never in the send queue.
alter table public.emails add column if not exists held_reason text check (held_reason in ('approval', 'paused'));
alter table public.emails drop constraint if exists emails_status_check;
alter table public.emails add constraint emails_status_check check (status = any (array['queued', 'scheduled', 'held', 'sent', 'delivered', 'delivery_delayed', 'bounced', 'complained', 'opened', 'clicked', 'failed', 'canceled', 'received', 'suppressed']));
create index if not exists emails_held_idx on public.emails (team_id, created_at) where status = 'held';

-- Team-wide pause, set by the team itself (sending_paused_at is Delivrie's own reputation pause).
alter table public.teams
  add column if not exists sending_held_at timestamptz,
  add column if not exists sending_held_by text;
