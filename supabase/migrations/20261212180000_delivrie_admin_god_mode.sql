-- Admin "God mode": message customers, targeted banners, and viewing any workspace as its customer sees it.

-- 1. Messages to customers. A campaign is what an admin wrote and who it went to; each recipient gets an in-app
--    message (shown once in the dashboard until they close it) and, if chosen, an email.
create table if not exists public.customer_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  link text,
  link_text text,
  audience jsonb not null,
  channels text[] not null default '{inapp,email}',
  recipients int not null default 0,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.customer_campaigns enable row level security;
revoke all on public.customer_campaigns from public, anon, authenticated;

create table if not exists public.user_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid references public.customer_campaigns(id) on delete cascade,
  title text not null,
  body text not null,
  link text,
  link_text text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists user_messages_unread on public.user_messages (user_id) where read_at is null;
alter table public.user_messages enable row level security;
revoke all on public.user_messages from public, anon, authenticated;

-- 2. Banners ("notices"): a strip across the top of the dashboard for everyone or a chosen group, between optional
--    start and end times, in a tone (info, warning, outage).
create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  link text,
  link_text text,
  tone text not null default 'info' check (tone in ('info', 'warning', 'outage')),
  audience jsonb not null default '{"type":"all"}',
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.notices enable row level security;
revoke all on public.notices from public, anon, authenticated;

-- 3. View as customer. A Delivrie owner or admin opens a workspace for up to 2 hours; while that lasts the database
--    lets them read it as if they were a member. The dashboard and API refuse every change during it.
create table if not exists public.admin_view_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.admin_view_sessions enable row level security;
revoke all on public.admin_view_sessions from public, anon, authenticated;

create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.team_members where team_id = t and user_id = auth.uid())
      or exists(select 1 from public.admin_view_sessions v
                 where v.user_id = auth.uid() and v.team_id = t and v.expires_at > now()
                   and exists (select 1 from public.platform_admins a where a.user_id = auth.uid() and a.role in ('owner', 'admin')));
$$;

-- Lookups the admin API uses (service role only).
create or replace function public.admin_user_emails(p_ids uuid[]) returns table(id uuid, email text, banned boolean, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, coalesce(u.banned_until > now(), false), u.last_sign_in_at from auth.users u where u.id = any(p_ids);
$$;
create or replace function public.admin_users_by_email(p_emails text[]) returns table(id uuid)
language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u where lower(u.email) = any(p_emails);
$$;
create or replace function public.admin_team_email_counts(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'last_24h', count(*) filter (where created_at > now() - interval '24 hours'),
    'last_30d', count(*) filter (where created_at > now() - interval '30 days'),
    'all', count(*),
    'bounced', count(*) filter (where status = 'bounced'),
    'complained', count(*) filter (where status = 'complained'),
    'held', count(*) filter (where status = 'held'))
  from public.emails where team_id = p_team and direction = 'outbound';
$$;
revoke all on function public.admin_user_emails(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_users_by_email(text[]) from public, anon, authenticated;
revoke all on function public.admin_team_email_counts(uuid) from public, anon, authenticated;
