-- A single durable notice per failed invoice. Keep the original failure time
-- across retries. A successful collection closes the notice automatically.
create table public.billing_notices (
 invoice_id text primary key references public.billing_invoices on delete cascade,
 tenant_id uuid not null references public.billing_accounts on delete cascade,
 first_failed_at timestamptz not null default now(),
 acknowledged_at timestamptz,
 resolved_at timestamptz
);
alter table public.billing_notices enable row level security;
revoke all on public.billing_notices from public,anon,authenticated;
grant select,update on public.billing_notices to service_role;
create function private.billing_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.failed_at is not null and new.status='open' and new.balance>0 then
   insert into public.billing_notices(invoice_id,tenant_id) values(new.id,new.tenant_id)
    on conflict(invoice_id) do nothing;
 else
   update public.billing_notices set resolved_at=now() where invoice_id=new.id and resolved_at is null;
 end if;
 return new;
end $$;
create trigger billing_notice after insert or update on public.billing_invoices for each row execute function private.billing_notice();
revoke all on function private.billing_notice() from public,anon,authenticated;

-- Published prices are versioned. A price change requires another plan code.
create function private.freeze_billing_price() returns trigger language plpgsql set search_path='' as $$
begin
 if old.price_id is not null and old is distinct from new then
   raise exception 'Create a new plan version for a different offer';
 end if;
 return new;
end $$;
create trigger billing_version before update on public.billing_plans for each row execute function private.freeze_billing_price();
revoke all on function private.freeze_billing_price() from public,anon,authenticated;
