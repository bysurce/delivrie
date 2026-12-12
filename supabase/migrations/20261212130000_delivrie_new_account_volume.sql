-- New accounts have a daily sending limit for their first week (index.ts assertNewAccountVolume), whatever plan they
-- pay for. A Delivrie admin can lift it early (Admin → Workspaces → Approve volume), which sets this.
alter table public.teams add column if not exists volume_approved_at timestamptz;
