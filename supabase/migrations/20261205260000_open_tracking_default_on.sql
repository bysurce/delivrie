-- Open tracking is on by default for new domains, so opens show in metrics without anyone turning it on.
alter table public.domains alter column open_tracking set default true;
