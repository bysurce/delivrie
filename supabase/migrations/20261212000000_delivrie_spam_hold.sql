-- Outbound spam screening (spam_guard.ts): emails held before sending because their content looks like spam or
-- phishing get held_reason = 'spam' and wait for a Delivrie admin to release or discard them.
alter table public.emails drop constraint if exists emails_held_reason_check;
alter table public.emails add constraint emails_held_reason_check check (held_reason in ('approval', 'paused', 'spam'));
create index if not exists emails_spam_held_idx on public.emails (team_id, created_at) where held_reason = 'spam';
