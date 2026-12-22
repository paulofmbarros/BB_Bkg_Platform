create table public.monthly_costs (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  month_start date not null check (extract(day from month_start) = 1 and month_start between '1900-01-01' and '9998-12-01'),
  fixed_minor integer not null check (fixed_minor between 0 and 999999999),
  variable_bps integer not null check (variable_bps between 0 and 9999),
  primary key (tenant_id, month_start)
);

alter table public.monthly_costs enable row level security;
revoke all on public.monthly_costs from public, anon, authenticated;
grant select, insert, update on public.monthly_costs to authenticated;

create policy manage_monthly_costs on public.monthly_costs
  for all to authenticated
  using (private.can_manage(tenant_id) and not private.is_platform_admin())
  with check (private.can_manage(tenant_id) and not private.is_platform_admin());
