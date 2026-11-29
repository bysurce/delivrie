-- Billing changes merge into teams.billing in one statement. Before, each change read the whole billing object,
-- changed a key and wrote it all back, so two Stripe webhooks arriving together (a checkout, its subscription
-- and its card) could overwrite each other's fields.
create or replace function public.merge_team_billing(p_team uuid, p_patch jsonb, p_plan text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update teams
     set billing = coalesce(billing, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb),
         plan_transactional = coalesce(p_plan, plan_transactional)
   where id = p_team;
$$;

revoke all on function public.merge_team_billing(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.merge_team_billing(uuid, jsonb, text) to service_role;
