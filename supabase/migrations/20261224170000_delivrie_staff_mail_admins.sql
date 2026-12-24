-- Mail admins: mailboxes that manage the other accounts from inside Delivrie Mail (Accounts), without Delivrie Admin.
alter table public.staff_mailboxes add column if not exists is_admin boolean not null default false;
-- One-time setup links (72 hours): the person chooses their own password, so nobody passes one around.
alter table public.staff_mailboxes add column if not exists setup_token_hash text, add column if not exists setup_expires_at timestamptz;
create unique index if not exists staff_mailboxes_setup_token_idx on public.staff_mailboxes(setup_token_hash) where setup_token_hash is not null;
-- The password an admin sets is the person's password (no forced change on first sign-in).
alter table public.staff_mailboxes alter column must_change set default false;
