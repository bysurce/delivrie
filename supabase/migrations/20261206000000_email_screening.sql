-- Prompt-injection screening of received mail (see supabase/functions/delivrie/armor.ts).
alter table public.emails add column if not exists screening jsonb;
