-- Database functions are no longer callable by everyone by default.
--
-- Postgres lets PUBLIC (so anon too) execute every new function unless told otherwise. From now on new functions in
-- the public schema start with no EXECUTE for anon or authenticated; each one is granted on purpose.
-- Trigger functions never need EXECUTE for the API roles (the trigger runs them), so those two lose it.
-- sso_for_email stays callable signed out: the login page asks it whether an email's domain uses SSO.
-- A new function the dashboard calls needs `grant execute on function … to authenticated;` in its migration.
-- service_role keeps its own grant (Supabase's defaults), so the API functions are unaffected.

alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public revoke execute on functions from authenticated;

revoke execute on function public.sso_join_team() from public, anon, authenticated;
revoke execute on function public.sync_sub_account_plans() from public, anon, authenticated;
