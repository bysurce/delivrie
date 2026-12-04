-- Security hardening (Dec 2026 review).

-- 1. Broadcasts only start through the API (POST /broadcasts/:id/send), which checks the plan, the sender domain,
--    the audience and approvals. The dashboard writes drafts straight to this table, so it may create drafts and
--    edit content, but not mark a broadcast scheduled, sending or sent itself.
drop policy if exists broadcasts_member_insert on public.broadcasts;
create policy broadcasts_member_insert on public.broadcasts for insert to authenticated
  with check (public.is_team_member(team_id) and status = 'draft' and sent_at is null);
revoke update (status, sent_at, recipients, stamp_no) on public.broadcasts from authenticated;

-- 2. Sales leads come in through the API endpoint (POST /public/sales-lead), which validates and rate-limits them.
--    Nothing writes the table directly, so the open insert policy only invited spam.
drop policy if exists sales_leads_insert on public.sales_leads;

-- 3. Rate limiting: fixed windows counted in an unlogged table (fast, nothing to keep after a restart).
create unlogged table if not exists public.rate_hits (
  bucket text not null,
  window_start timestamptz not null,
  n integer not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_hits enable row level security; -- no policies: only the backend (service role) uses it

-- Counts one hit for `bucket` in the current window of `window_s` seconds. True while within `max_hits`.
create or replace function public.rate_hit(p_bucket text, p_window_s integer, p_max integer)
returns boolean language sql volatile security definer set search_path = public as $$
  with w as (select to_timestamp(floor(extract(epoch from now()) / p_window_s) * p_window_s) as ws),
  up as (
    insert into public.rate_hits as r (bucket, window_start, n)
    select p_bucket, ws, 1 from w
    on conflict (bucket, window_start) do update set n = r.n + 1
    returning n
  )
  select n <= p_max from up;
$$;
revoke execute on function public.rate_hit(text, integer, integer) from public, anon, authenticated;

-- Old windows are cleared every 10 minutes.
create or replace function public.rate_hits_cleanup() returns void language sql security definer set search_path = public as $$
  delete from public.rate_hits where window_start < now() - interval '2 hours';
$$;
revoke execute on function public.rate_hits_cleanup() from public, anon, authenticated;
select cron.schedule('delivrie-rate-hits-cleanup', '*/10 * * * *', $$select public.rate_hits_cleanup()$$);

-- A table-wide UPDATE grant overrides column revokes, so the editable columns are granted one by one instead.
revoke update on public.broadcasts from authenticated;
grant update (agent_edit, content, created_at, created_by, "from", html, id, name, preview_text, reply_to, scheduled_at, segment_id, subject, team_id, text, topic_id, updated_at) on public.broadcasts to authenticated;
