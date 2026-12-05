-- A received message is stored once per team, even when SES hands it over twice (two receipt rules match, or a retry).
create unique index if not exists emails_inbound_once_per_team on public.emails(team_id, ses_message_id)
  where direction = 'inbound' and ses_message_id is not null;
