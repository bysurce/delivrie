-- The audit log on every plan: team admins see the last 30 days; Enterprise sees the full history.
-- (Everything is recorded for every team, so upgrading shows it all.)
drop policy if exists audit_logs_admin_select on public.audit_logs;
create policy audit_logs_admin_select on public.audit_logs for select using (
  is_team_admin(team_id) and (
    created_at >= now() - interval '30 days'
    or exists (select 1 from teams t where t.id = audit_logs.team_id and t.plan_transactional = 'enterprise')
  )
);
