-- Semantic search over the Inbox: one 384-number embedding per email in a conversation (gte-small, made by the
-- edge function), searched by meaning. Label rules: prompts that label new mail automatically.
create extension if not exists vector with schema extensions;

create table if not exists public.email_embeddings (
  email_id uuid primary key references public.emails(id) on delete cascade,
  team_id uuid not null,
  thread_id uuid,
  inbox_id uuid,
  embedding extensions.vector(384) not null,
  created_at timestamptz not null default now()
);
create index if not exists email_embeddings_team on public.email_embeddings (team_id, inbox_id);
create index if not exists email_embeddings_hnsw on public.email_embeddings using hnsw (embedding extensions.vector_cosine_ops);
alter table public.email_embeddings enable row level security; -- server only: no policies

-- Closest emails to a query embedding, within one team (and optionally some inboxes).
create or replace function public.match_email_embeddings(p_team uuid, p_embedding extensions.vector(384), p_inboxes uuid[] default null, p_limit int default 20)
returns table (email_id uuid, thread_id uuid, inbox_id uuid, similarity double precision)
language sql stable
set search_path = public, extensions
set hnsw.ef_search = 200
set hnsw.iterative_scan = relaxed_order
as $$
  select e.email_id, e.thread_id, e.inbox_id, 1 - (e.embedding <=> p_embedding)
  from public.email_embeddings e
  where e.team_id = p_team and (p_inboxes is null or e.inbox_id = any(p_inboxes))
  order by e.embedding <=> p_embedding
  limit least(greatest(p_limit, 1), 200);
$$;
revoke all on function public.match_email_embeddings(uuid, extensions.vector, uuid[], int) from public, anon, authenticated;

alter table public.inboxes add column if not exists label_rules jsonb not null default '[]'::jsonb;

-- Conversation emails still waiting for an embedding, newest first (the scheduler works through them).
create or replace function public.emails_without_embedding(p_limit int default 40)
returns table (id uuid, team_id uuid, thread_id uuid, subject text, "from" text, text text, html text)
language sql stable set search_path = public as $$
  select e.id, e.team_id, e.thread_id, e.subject, e."from", left(e.text, 6000), left(e.html, 20000)
  from public.emails e
  where e.thread_id is not null and not exists (select 1 from public.email_embeddings x where x.email_id = e.id)
  order by e.created_at desc
  limit least(greatest(p_limit, 1), 200);
$$;
revoke all on function public.emails_without_embedding(int) from public, anon, authenticated;
