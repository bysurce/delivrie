-- Trusted senders: workspaces Delivrie staff have vetted. Delivrie's automatic checks never screen, hold, pause or ban
-- them (abuse_guard.ts teamHasStaff). Staff can still ban by hand. Set from Admin, Workspaces, the workspace, "Mark as trusted sender".
alter table public.teams add column if not exists trusted_at timestamptz;
