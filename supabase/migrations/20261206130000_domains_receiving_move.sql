alter table public.domains add column if not exists receiving_move jsonb;
comment on column public.domains.receiving_move is 'Moving all of a domain''s mail to Delivrie from another provider: { status: waiting|mixed|done|stalled, provider, servers, started_at, done_at, notified: [] }';
