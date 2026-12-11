-- SES Tenants: per-tenant reputation isolation within our one Amazon SES account. Each Delivrie team maps to an SES
-- tenant; SES tracks that tenant's bounce/complaint rate on its own and (with an automated reputation policy) pauses
-- just that tenant when it goes bad, instead of pausing the whole account — which is what took the platform down in
-- November 2026. This table records which teams have a tenant provisioned in which region, written by the edge
-- function (the AWS calls happen there, gated behind the SES_TENANTS flag). One row per team per region.
create table if not exists public.ses_tenants (
  team_id uuid not null references public.teams(id) on delete cascade,
  region text not null,
  name text not null,                 -- the SES TenantName, e.g. dlv-<team_id>
  arn text,                           -- the tenant's ARN (needed to set its reputation policy)
  policy text check (policy in ('standard', 'strict', 'none')),  -- the reputation policy last applied
  associations jsonb not null default '[]'::jsonb,               -- resource ARNs associated with the tenant
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (team_id, region)
);
create index if not exists ses_tenants_region on public.ses_tenants(region);
drop trigger if exists ses_tenants_touch on public.ses_tenants;
create trigger ses_tenants_touch before update on public.ses_tenants for each row execute function public.touch_updated_at();

alter table public.ses_tenants enable row level security;
revoke all on public.ses_tenants from anon, authenticated;
-- A team may read its own tenant status; only the edge function (service role) writes.
drop policy if exists ses_tenants_member_select on public.ses_tenants;
create policy ses_tenants_member_select on public.ses_tenants for select to authenticated using (public.is_team_member(team_id));
grant select on public.ses_tenants to authenticated;
