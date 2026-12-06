-- Two-factor recovery (supabase/functions/delivrie/mfa.ts).
--
-- mfa_recovery_codes: ten single-use codes per account, created when two-factor is turned on. Only a keyed hash is
-- stored (HMAC with a server secret), so a copy of this table can't be used to sign in.
-- mfa_resets: "I lost my authenticator and my codes". The request is confirmed from the account's email, then waits
-- 72 hours (the account and its teams' admins are told and can cancel) before two-factor is removed.
-- Both are read and written only by the API (service role): RLS on, no policies.

create table if not exists public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfa_recovery_codes_user on public.mfa_recovery_codes (user_id);
alter table public.mfa_recovery_codes enable row level security;

create table if not exists public.mfa_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'awaiting_email' check (status in ('awaiting_email', 'pending', 'done', 'cancelled')),
  confirm_hash text,
  cancel_hash text,
  requested_by text not null default 'user',
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  effective_at timestamptz,
  done_at timestamptz
);
create index if not exists mfa_resets_user on public.mfa_resets (user_id);
create index if not exists mfa_resets_due on public.mfa_resets (effective_at) where status = 'pending';
alter table public.mfa_resets enable row level security;
