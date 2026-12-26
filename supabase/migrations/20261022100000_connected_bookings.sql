-- Keep the merchant on each payment. Null identifies pre-Connect platform rows.
alter table public.connect_accounts add unique (tenant_id, account_id);
alter table public.appointment_deposit_payments
  add column stripe_account text,
  add constraint payment_merchant foreign key (tenant_id,stripe_account)
    references public.connect_accounts(tenant_id,account_id),
  add constraint merchant_only_for_stripe check (stripe_account is null or provider='stripe');
create unique index payment_stripe_intent on public.appointment_deposit_payments(provider_payment_intent)
  where provider='stripe' and provider_payment_intent is not null;

drop function public.register_stripe_deposit_checkout(text,text,text);
drop function private.register_stripe_deposit_checkout(text,text,text);
create function private.register_stripe_deposit_checkout(
 p_host text,p_token text,p_session text,p_account text,p_amount integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare details jsonb; aid uuid; tid uuid; payment_id uuid;
begin
  if auth.role() is distinct from 'service_role' or p_account is null or p_session is null
    or p_session !~ '^cs_test_[a-zA-Z0-9_]+$' then raise exception 'Invalid checkout'; end if;
  details:=private.booking_deposit_details(p_host,p_token);
  aid:=(details->>'appointment_id')::uuid;
  tid:=(details->>'tenant_id')::uuid;
  perform 1 from public.appointments a join public.appointment_protections p
    on p.tenant_id=a.tenant_id and p.appointment_id=a.id
    where a.id=aid and a.tenant_id=tid and a.status='confirmed' and a.starts_at>now()
    for update of a,p;
  if not found then raise exception 'Unavailable appointment'; end if;
  details:=private.booking_deposit_details(p_host,p_token);
  if (details->>'is_demo')::boolean or p_amount<=0 or p_amount is distinct from
    (details->>'deposit_required_minor')::integer-(details->>'deposit_paid_minor')::integer
    then raise exception 'Invalid payment amount'; end if;
  insert into public.appointment_deposit_payments(
    tenant_id,appointment_id,provider,provider_reference,status,amount_minor,stripe_account
  ) values(tid,aid,'stripe',p_session,'pending',p_amount,p_account)
  on conflict(provider,provider_reference) do update set updated_at=now()
    where appointment_deposit_payments.appointment_id=aid and appointment_deposit_payments.tenant_id=tid
      and appointment_deposit_payments.stripe_account=p_account and appointment_deposit_payments.status='pending'
      and appointment_deposit_payments.amount_minor=p_amount
  returning id into payment_id;
  if payment_id is null then raise exception 'Checkout mismatch'; end if;
  return payment_id;
end $$;
create function public.register_stripe_deposit_checkout(
 p_host text,p_token text,p_session text,p_account text,p_amount integer
) returns uuid language sql set search_path='' as $$
 select private.register_stripe_deposit_checkout(p_host,p_token,p_session,p_account,p_amount);
$$;
revoke all on function private.register_stripe_deposit_checkout(text,text,text,text,integer) from public,anon,authenticated;
grant execute on function private.register_stripe_deposit_checkout(text,text,text,text,integer) to service_role;
revoke all on function public.register_stripe_deposit_checkout(text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.register_stripe_deposit_checkout(text,text,text,text,integer) to service_role;

create or replace function private.booking_deposit_details(p_host text,p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tid uuid; aid uuid; result jsonb;
begin
  tid:=private.booking_tenant(p_host);
  if tid is null or p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Booking not found'; end if;
  select appointment_id into aid from private.booking_capabilities
    where tenant_id=tid and token_hash=sha256(decode(p_token,'hex'));
  if aid is null then raise exception 'Booking not found'; end if;
  select jsonb_build_object(
    'tenant_id',a.tenant_id,'appointment_id',a.id,'customer_email',c.email,
    'business_name',t.name,'is_demo',t.is_demo,'price_minor',a.price_minor,'service_name',a.service_name,'starts_at',a.starts_at,'appointment_status',a.status,
    'deposit_required_minor',p.deposit_required_minor,
    'deposit_paid_minor',coalesce((select sum(d.amount_minor-d.refunded_minor) from public.appointment_deposit_payments d where d.tenant_id=a.tenant_id and d.appointment_id=a.id and d.status in ('paid','refunded')),0),
    'pending_session',(select d.provider_reference from public.appointment_deposit_payments d where d.tenant_id=a.tenant_id and d.appointment_id=a.id and d.provider='stripe' and d.status='pending' order by d.created_at desc limit 1)
  ) into result
  from public.appointments a
  join public.customers c on c.tenant_id=a.tenant_id and c.id=a.customer_id
  join public.tenants t on t.id=a.tenant_id
  join public.appointment_protections p on p.tenant_id=a.tenant_id and p.appointment_id=a.id
  where a.tenant_id=tid and a.id=aid;
  return result;
end $$;
create or replace function private.record_manual_deposit(p_tenant uuid,p_appointment uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare required integer; paid bigint; payment_id uuid;
begin
  if not private.can_manage(p_tenant) then raise exception 'Not authorized' using errcode='42501'; end if;
  select deposit_required_minor into required from public.appointment_protections
    where tenant_id=p_tenant and appointment_id=p_appointment for update;
  if not found or required=0 then raise exception 'No deposit is required for this appointment'; end if;
  if exists(select 1 from public.appointment_deposit_payments where tenant_id=p_tenant
    and appointment_id=p_appointment and status='pending') then raise exception 'Online payment pending'; end if;
  select coalesce(sum(amount_minor-refunded_minor) filter(where status in ('paid','refunded')),0)
    into paid from public.appointment_deposit_payments where tenant_id=p_tenant and appointment_id=p_appointment;
  if paid>=required then raise exception 'The deposit is already paid'; end if;
  insert into public.appointment_deposit_payments(
    tenant_id,appointment_id,provider,provider_reference,status,amount_minor,paid_at
  ) values(p_tenant,p_appointment,'manual','manual:'||gen_random_uuid()::text,'paid',(required-paid)::integer,now())
  returning id into payment_id;
  return payment_id;
end $$;
create or replace function private.record_deposit_refund(p_tenant uuid,p_payment uuid,p_provider_reference text) returns void
language plpgsql security definer set search_path='' as $$
declare payment public.appointment_deposit_payments%rowtype;
begin
  if not private.can_manage(p_tenant) then raise exception 'Not authorized' using errcode='42501'; end if;
  select * into payment from public.appointment_deposit_payments
    where tenant_id=p_tenant and id=p_payment for update;
  if not found or payment.status<>'paid' then raise exception 'This deposit cannot be refunded'; end if;
  if payment.provider='stripe' then
    raise exception 'Stripe refund confirmation is required';
  end if;
  update public.appointment_deposit_payments set
    status='refunded',refunded_minor=amount_minor,refunded_at=now(),updated_at=now(),
    refund_reference=case when provider='manual' then coalesce(p_provider_reference,'manual') else p_provider_reference end
  where id=payment.id;
end $$;
