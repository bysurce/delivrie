-- Click tracking is on by default for new domains too.
alter table public.domains alter column click_tracking set default true;
