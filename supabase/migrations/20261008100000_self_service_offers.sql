-- Only the delivery server may attach a booking capability. An authenticated
-- manager can claim an email, but cannot mint a customer management link.
alter table private.recovery_emails
  add column booking_hash text unique check (booking_hash ~ '^[0-9a-f]{64}$'),
  add column booking_host text,
  add column requested_entry uuid,
  add column booked_id uuid unique,
  add foreign key (tenant_id,booked_id) references public.appointments(tenant_id,id);

create or replace function private.prepare_booking_offer(p_email uuid,p_hash text,p_recipient text)
returns text language plpgsql security definer set search_path='' as $$
declare e private.recovery_emails%rowtype; host text; requested uuid;
begin
  select * into e from private.recovery_emails where id=p_email and state='pending'
    and booking_hash is null for update;
  if not found or p_hash is null or p_hash=e.unsubscribe_hash then return null; end if;
  select hostname into host from public.tenant_domains
    where tenant_id=e.tenant_id and verified_at is not null
    order by is_primary desc,hostname limit 1;
  if host is null or private.booking_tenant(host) is distinct from e.tenant_id or not exists(
    select 1 from public.customers where tenant_id=e.tenant_id and id=e.customer_id
      and email=p_recipient and marketing_consent and linked_customer_id is null
  ) then return null; end if;
  select id into requested from public.waitlist_entries
    where tenant_id=e.tenant_id and customer_id=e.customer_id and service_id=e.service_id
      and status='waiting' and (preferred_staff_id is null or preferred_staff_id=e.staff_id)
      and (e.starts_at at time zone 'Europe/Lisbon')::date between earliest_date and latest_date
    order by preferred_staff_id nulls last,id limit 1;
  update private.recovery_emails set booking_hash=p_hash,booking_host=host,
    requested_entry=coalesce(e.entry_id,requested) where id=e.id;
  return host;
end $$;

create or replace function public.prepare_booking_offer(p_email uuid,p_hash text,p_recipient text)
returns text language sql set search_path='' as $$select private.prepare_booking_offer(p_email,p_hash,p_recipient);$$;

create or replace function private.review_booking_offer(p_host text,p_hash text,p_quote jsonb,p_management_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  tid uuid:=private.booking_tenant(p_host);
  e private.recovery_emails%rowtype;
  svc public.services%rowtype;
  policy public.revenue_protection_policies%rowtype;
  slot record; terms jsonb; aid uuid; deposit integer:=0;
  confirming boolean:=p_quote is not null;
begin
  if tid is null or not exists(select 1 from private.recovery_emails where tenant_id=tid
    and booking_host=p_host and booking_hash=p_hash and state='accepted') then return null; end if;
  if confirming then
    perform pg_advisory_xact_lock(hashtextextended(tid::text,7202));
    if private.booking_tenant(p_host) is distinct from tid then return null; end if;
  end if;
  select * into e from private.recovery_emails where tenant_id=tid and booking_host=p_host
    and booking_hash=p_hash and state='accepted';
  if not found then return null; end if;
  if e.booked_id is not null then
    -- A network retry with the original management key can recover the receipt.
    -- A second browser only learns that the offer has been used.
    return jsonb_build_object('booked',true,'used',not exists(
      select 1 from private.booking_capabilities where tenant_id=tid and appointment_id=e.booked_id
        and encode(token_hash,'hex')=p_management_hash));
  end if;
  if e.created_at+interval '24 hours'<=now() or e.starts_at<=now()+interval '30 minutes'
    or not exists(select 1 from public.feature_entitlements where tenant_id=tid and feature='foundation' and enabled)
    then return null; end if;
  if e.entry_id is not null then
    perform 1 from public.waitlist_recovery_actions where tenant_id=tid and waitlist_entry_id=e.entry_id
      and source_appointment_id=e.source_id and attributed_appointment_id is null for update nowait;
    if not found then return null; end if;
  end if;
  if e.requested_entry is not null then
    perform 1 from public.waitlist_entries where tenant_id=tid and id=e.requested_entry
      and customer_id=e.customer_id and status='waiting' for update;
    if not found then return null; end if;
  end if;
  perform 1 from public.customers where tenant_id=tid and id=e.customer_id
    and marketing_consent and linked_customer_id is null for share;
  if not found or e.consent_id is distinct from (select id from public.customer_consent_events
    where tenant_id=tid and customer_id=e.customer_id order by recorded_at desc,id limit 1)
    or exists(select 1 from public.appointments where tenant_id=tid and customer_id=e.customer_id
      and status='confirmed' and starts_at>now()) then return null; end if;
  select * into slot from private.available_slots(tid,e.service_id,e.staff_id,
    (e.starts_at at time zone 'Europe/Lisbon')::date) where starts_at=e.starts_at;
  if not found then return null; end if;
  select * into svc from public.services where tenant_id=tid and id=e.service_id;
  select * into policy from public.revenue_protection_policies where tenant_id=tid for share;
  if not found then return null; end if;
  if policy.enabled and svc.price_minor>0 and (policy.deposit_rule='all' or
    (policy.deposit_rule='risk_based' and exists(select 1 from private.attendance_risk(tid,e.customer_id,e.starts_at)
      where risk_level in ('high','elevated')))) then
    deposit:=greatest(1,ceil(svc.price_minor*policy.deposit_percent/100.0)::integer);
  end if;
  select jsonb_build_object('service',svc.name,'staff',m.display_name,'starts_at',e.starts_at,
    'price',svc.price_minor,'minutes',svc.duration_minutes,'deposit',deposit,
    'window',policy.cancellation_window_hours,'address',l.address,
    'expires',least(e.created_at+interval '24 hours',e.starts_at-interval '30 minutes'))
    into terms from public.staff_members m join public.locations l on l.tenant_id=m.tenant_id
    where m.tenant_id=tid and m.id=e.staff_id;
  if not confirming then return terms; end if;
  if terms is distinct from p_quote or p_management_hash is null or p_management_hash !~ '^[0-9a-f]{64}$'
    then return null; end if;

  insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,
    price_minor,starts_at,ends_at,blocked_until)
    select tid,l.id,e.customer_id,svc.id,e.staff_id,svc.name,svc.price_minor,
      slot.starts_at,slot.ends_at,slot.blocked_until from public.locations l where l.tenant_id=tid returning id into aid;
  if not exists(select 1 from public.appointment_protections where tenant_id=tid and appointment_id=aid
    and deposit_required_minor=deposit and cancellation_window_hours=policy.cancellation_window_hours)
    then raise exception 'Booking terms changed'; end if;
  insert into private.booking_capabilities(token_hash,tenant_id,appointment_id,request_hash)
    values(decode(p_management_hash,'hex'),tid,aid,decode(p_hash,'hex'));
  update private.recovery_emails set booked_id=aid where id=e.id;
  update public.waitlist_entries set status='booked',closed_at=now() where tenant_id=tid and id=e.requested_entry;
  update public.waitlist_recovery_actions set attributed_appointment_id=aid,attributed_at=now()
    where tenant_id=tid and waitlist_entry_id=e.entry_id and source_appointment_id=e.source_id;
  return jsonb_build_object('booked',true);
end $$;
create or replace function public.review_booking_offer(p_host text,p_hash text,p_quote jsonb default null,p_management_hash text default null)
returns jsonb language sql set search_path='' as $$
 select private.review_booking_offer(p_host,p_hash,p_quote,p_management_hash);
$$;
revoke all on function private.prepare_booking_offer(uuid,text,text),public.prepare_booking_offer(uuid,text,text),
  private.review_booking_offer(text,text,jsonb,text),public.review_booking_offer(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function private.prepare_booking_offer(uuid,text,text),public.prepare_booking_offer(uuid,text,text),
  private.review_booking_offer(text,text,jsonb,text),public.review_booking_offer(text,text,jsonb,text) to service_role;
create or replace function private.recovery_email_history(p_tenant uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(recent) order by created_at desc),'[]') from (
   select e.id,e.created_at,e.starts_at,e.state,e.booked_id is not null as booked,c.display_name,s.name as service
   from private.recovery_emails e
   join public.customers c on c.tenant_id=e.tenant_id and c.id=e.customer_id
   join public.services s on s.tenant_id=e.tenant_id and s.id=e.service_id
   where e.tenant_id=p_tenant and private.can_manage(p_tenant) and not private.is_platform_admin()
   order by e.created_at desc limit 10
 ) recent;
$$;
