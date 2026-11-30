-- Plans set by hand in the admin panel can carry a payment, so money taken outside Stripe (a bank transfer, cash)
-- counts in Revenue. Manual payments are ordinary billing_invoices rows in US dollars, with a reference that starts
-- with "manual_", so they also show in the team's own billing history.

drop function if exists public.admin_set_plan(uuid, text);

-- p_amount is in cents; null or 0 means a free comp (nothing is recorded).
create or replace function public.admin_set_plan(p_team uuid, p_plan text, p_amount bigint default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_guard('admin');
  if p_plan not in ('free','starter','pro','scale','enterprise') then raise exception 'Unknown plan %', p_plan; end if;
  if p_amount is not null and (p_amount < 0 or p_amount > 100000000) then raise exception 'Amount must be between $0 and $1,000,000'; end if;
  update public.teams set plan_transactional = p_plan,
    billing = billing || jsonb_build_object('comped_by', auth.uid(), 'comped_at', now())
   where id = p_team;
  if not found then raise exception 'Team not found'; end if;
  if coalesce(p_amount, 0) > 0 then
    perform public.admin_record_payment(p_team, p_amount, p_note, p_plan);
  end if;
end $$;

-- A payment taken outside Stripe, such as a renewal paid by bank transfer.
create or replace function public.admin_record_payment(p_team uuid, p_amount bigint, p_note text default null, p_plan text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_plan text; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard('admin');
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'Amount must be between $0.01 and $1,000,000'; end if;
  select coalesce(p_plan, plan_transactional) into v_plan from public.teams where id = p_team;
  if v_plan is null then raise exception 'Team not found'; end if;
  insert into public.billing_invoices (team_id, reference, plan, kind, amount, currency, amount_usd, status, paid_at, description)
  values (p_team, 'manual_' || replace(gen_random_uuid()::text, '-', ''), v_plan, 'subscription', p_amount, 'USD', p_amount, 'success', now(),
          initcap(v_plan) || ' plan, paid outside Stripe' || coalesce(' · ' || left(v_note, 200), ''));
end $$;

revoke all on function public.admin_set_plan(uuid, text, bigint, text) from public, anon;
revoke all on function public.admin_record_payment(uuid, bigint, text, text) from public, anon;
grant execute on function public.admin_set_plan(uuid, text, bigint, text) to authenticated;
grant execute on function public.admin_record_payment(uuid, bigint, text, text) to authenticated;
