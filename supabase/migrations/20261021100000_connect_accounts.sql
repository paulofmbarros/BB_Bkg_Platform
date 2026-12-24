create table public.connect_accounts (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  account_id text unique not null check (account_id ~ '^acct_[a-zA-Z0-9]+$'),
  pilot_payment text unique,
  pilot_payout text unique,
  check (pilot_payout is null or pilot_payment is not null)
);
alter table public.connect_accounts enable row level security;
revoke all on public.connect_accounts from public, anon, authenticated, service_role;
grant select, insert, update (pilot_payment, pilot_payout) on public.connect_accounts to service_role;
