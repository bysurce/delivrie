-- Instant agent inboxes (name@agents.delivrie.io) and inbox-scoped API keys.
alter table public.api_keys add column if not exists inbox_id uuid references public.inboxes(id) on delete cascade;
create index if not exists api_keys_inbox_id_idx on public.api_keys(inbox_id) where inbox_id is not null;
-- An address on the shared agent domain belongs to one team only.
create unique index if not exists inboxes_agent_address_key on public.inboxes(lower(address)) where address like '%@agents.delivrie.io';

-- Threads go to the team's own inbox address first (that's how agent addresses on the shared domain are found),
-- then a receiving domain the team owns, then the first recipient.
create or replace function public.inbox_assign_thread()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  refs text[]; tid uuid; mbox text; party text; snip text; inbound boolean := new.direction = 'inbound'; ts timestamptz := coalesce(new.created_at, now());
begin
  if new.thread_id is not null then return new; end if;
  refs := public.email_refs(new.headers);
  if not inbound and coalesce(array_length(refs, 1), 0) = 0 then return new; end if;
  if coalesce(array_length(refs, 1), 0) > 0 then
    select e.thread_id into tid from public.emails e
     where e.team_id = new.team_id and e.thread_id is not null
       and (e.headers->>'message-id' is not null and trim(both '<>' from e.headers->>'message-id') = any(refs)
            or e.ses_message_id is not null and exists (select 1 from unnest(refs) r where split_part(r, '@', 1) = e.ses_message_id))
     order by e.created_at desc limit 1;
  end if;
  if inbound then
    select public.email_addr(a) into mbox from unnest(new."to") a
      join public.inboxes i on i.team_id = new.team_id and lower(i.address) = lower(public.email_addr(a))
     limit 1;
    if mbox is null then
      select public.email_addr(a) into mbox from unnest(new."to") a
        join public.domains d on d.team_id = new.team_id and d.receiving_enabled
          and (split_part(public.email_addr(a), '@', 2) = d.name or split_part(public.email_addr(a), '@', 2) like '%.' || d.name)
       limit 1;
    end if;
    mbox := coalesce(mbox, public.email_addr(new."to"[1]));
    party := public.email_addr(new."from");
    if tid is null then
      select id into tid from public.inbox_threads
       where team_id = new.team_id and mailbox = mbox and contact = party
         and public.base_subject(subject) = public.base_subject(new.subject) and last_at > ts - interval '30 days'
       order by last_at desc limit 1;
    end if;
    if tid is null then
      insert into public.inbox_threads(team_id, mailbox, contact, contact_name, subject, last_at, created_at)
      values (new.team_id, mbox, party, public.email_name(new."from"), coalesce(nullif(new.subject, ''), '(no subject)'), ts, ts)
      returning id into tid;
    end if;
  end if;
  if tid is null then return new; end if;
  new.thread_id := tid;
  snip := left(regexp_replace(coalesce(new.text, regexp_replace(coalesce(new.html, ''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g'), 160);
  update public.inbox_threads set
    message_count = message_count + 1,
    snippet = coalesce(nullif(trim(snip), ''), snippet),
    last_at = greatest(last_at, ts),
    last_inbound_at = case when inbound then greatest(coalesce(last_inbound_at, ts), ts) else last_inbound_at end,
    last_outbound_at = case when inbound then last_outbound_at else greatest(coalesce(last_outbound_at, ts), ts) end,
    unread = inbound or unread,
    status = case when inbound then 'open' else status end
   where id = tid;
  return new;
end $function$;
