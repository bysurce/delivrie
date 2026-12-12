-- Review requests: someone whose account was stopped or banned asks for it back (delivrie.io/review, linked from the
-- "We're reviewing…" email, the suspended screen and the login page). Delivrie's admins get an email for each, and
-- approve (unban + resume) or decline in Admin → Spam review.
create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  message text not null,
  user_id uuid,
  team_ids uuid[] not null default '{}',
  ip text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
alter table public.review_requests enable row level security;
revoke all on public.review_requests from public, anon, authenticated;

create or replace function public.admin_user_by_email(p_email text) returns table(id uuid, email text, banned boolean)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, coalesce(u.banned_until > now(), false) from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;
revoke all on function public.admin_user_by_email(text) from public, anon, authenticated;
