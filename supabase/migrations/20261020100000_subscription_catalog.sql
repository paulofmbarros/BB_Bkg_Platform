-- Only server-side billing operations may read or write provider data.
create table public.billing_plans (
  code text primary key,
  label text not null,
  features text[] not null,
  monthly_minor integer check (monthly_minor > 0),
  currency text not null default 'eur' check(currency='eur'),
  price_id text unique,
  check ((price_id is null) = (monthly_minor is null))
);
insert into public.billing_plans(code,label,features) values
 ('legacy','Legacy','{booking,retention,protection,recovery,intelligence}'),
 ('essential_v1','Essential','{booking}'),
 ('growth_v1','Growth','{booking,retention,protection}'),
 ('pro_v1','Pro','{booking,retention,protection,recovery,intelligence}');

create table public.billing_accounts (
 tenant_id uuid primary key references public.tenants on delete cascade,
 plan text not null default 'legacy' references public.billing_plans,
 state text not null default 'legacy' check(state in ('legacy','complimentary','trialing','active','past_due','canceled')),
 enforce boolean not null default false,
 overrides jsonb not null default '{}',
 pending text references public.billing_plans,
 cancel_at_end boolean not null default false,
 customer_id text unique,
 subscription_id text unique,
 period_start timestamptz,
 period_end timestamptz,
 synced_at timestamptz,
 sync_error boolean not null default false,
 revision integer not null default 0,
 actor uuid,
 reason text not null default 'Initial access',
 locked_until timestamptz,
 check(state <> 'trialing' or period_end is not null)
);
create table public.billing_history (
 id bigint generated always as identity primary key,
 tenant_id uuid not null references public.billing_accounts on delete cascade,
 changed_at timestamptz not null default now(),
 actor uuid, reason text not null, before_change jsonb, after_change jsonb not null
);
create table public.billing_invoices (
 id text primary key, tenant_id uuid not null references public.billing_accounts on delete cascade,
 status text not null, due_at timestamptz not null,
 period_start timestamptz not null, period_end timestamptz not null,
 paid_at timestamptz, paid integer not null, due integer not null, balance integer not null,
 failed_at timestamptz, retry_at timestamptz, url text,
 adjustments jsonb not null default '[]',
 currency text not null default 'eur' check(currency='eur')
);
create index billing_invoice_period on public.billing_invoices(tenant_id,due_at);
create table public.billing_events (
 id text primary key, tenant_id uuid not null references public.billing_accounts on delete cascade,
 received_at timestamptz not null default now(), processed_at timestamptz
);
do $$
declare t text;
begin
 foreach t in array array['billing_plans','billing_accounts','billing_history','billing_invoices','billing_events'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;
create function private.billing_audit() returns trigger language plpgsql security definer set search_path='' as $$
declare
 ignore_keys text[] := array['locked_until','synced_at','revision','actor','reason'];
begin
 if tg_op='UPDATE' and to_jsonb(new)-ignore_keys = to_jsonb(old)-ignore_keys then return new; end if;
 if tg_op='UPDATE' then new.revision:=old.revision+1; end if;
 insert into public.billing_history(tenant_id,actor,reason,before_change,after_change)
 values(new.tenant_id,new.actor,new.reason,to_jsonb(old)-ignore_keys,to_jsonb(new)-ignore_keys);
 return new;
end $$;
create trigger billing_change before update on public.billing_accounts for each row execute function private.billing_audit();
create trigger billing_initial after insert on public.billing_accounts for each row execute function private.billing_audit();
create function private.billing_initialize() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.billing_accounts(tenant_id) values(new.id) on conflict do nothing;
 return new;
end $$;
create trigger billing_initialize after insert on public.tenants for each row execute function private.billing_initialize();
insert into public.billing_accounts(tenant_id) select id from public.tenants on conflict do nothing;
revoke all on function private.billing_initialize(),private.billing_audit() from public,anon,authenticated;
