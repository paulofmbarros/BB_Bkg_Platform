begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
select ok(not has_function_privilege('anon','public.revenue_at_risk(uuid)','execute'),'Anonymous access denied');
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='owner' and active limit 1;
select throws_ok($$select public.revenue_at_risk('22222222-2222-4222-8222-222222222222')$$,'42501','Not authorized','Tenant isolation');
create temp table fixture as select '11111111-1111-4111-8111-111111111111'::uuid tid,
 '30000000-0000-4000-8000-000000000001'::uuid staff,gen_random_uuid() cid, gen_random_uuid() aid;
create function pg_temp.risk() returns jsonb language sql as $$
 select public.revenue_at_risk(tid) from fixture
$$;
create temp table baseline as select pg_temp.risk() r;
insert into public.customers(id,tenant_id,display_name,email) select cid,tid,'Risk fixture',cid::text||'@example.test' from fixture;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,l.id,cid,'10000000-0000-4000-8000-000000000001',staff,'Risk fixture',3000,t,t+interval '30 minutes',t+interval '40 minutes','completed'
 from fixture join public.locations l on l.tenant_id=tid cross join (select date_trunc('day',now())-interval '75 days'+interval '2 hours' as t) v;
select is((pg_temp.risk()->>'repeat_value')::bigint,(r->>'repeat_value')::bigint+3000,'One typical ticket per at-risk customer') from baseline;
insert into public.appointments(id,tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select aid,tid,l.id,cid,'10000000-0000-4000-8000-000000000001',staff,'Risk fixture',3000,t,t+interval '30 minutes',t+interval '40 minutes','confirmed'
 from fixture join public.locations l on l.tenant_id=tid cross join (select date_trunc('day',now())+interval '3 days 2 hours' as t) v;
update public.appointment_protections set risk_level='high',deposit_required_minor=1000,reminder_due_at=now()-interval '1 hour' from fixture where appointment_id=aid;
select is(pg_temp.risk()->>'customers',r->>'customers','Upcoming booking removes customer from churn segment') from baseline;
select is((pg_temp.risk()->>'bookings')::int,(r->>'bookings')::int+1,'Multiple flags count one appointment') from baseline;
select is((pg_temp.risk()->>'outstanding')::bigint,(r->>'outstanding')::bigint+3000,'Unpaid deposit does not reduce exposure') from baseline;
insert into public.appointment_deposit_payments(tenant_id,appointment_id,provider,provider_reference,status,amount_minor,paid_at)
 select tid,aid,'manual',aid::text,'paid',1000,now() from fixture;
select is((pg_temp.risk()->>'outstanding')::bigint,(r->>'outstanding')::bigint+2000,'Paid deposit reduces outstanding amount') from baseline;
update public.appointments set starts_at=starts_at+interval '10 days',ends_at=ends_at+interval '10 days',blocked_until=blocked_until+interval '10 days' from fixture where id=aid;
select is(pg_temp.risk()->>'bookings',r->>'bookings','Exclude future weeks') from baseline;
select ok(jsonb_array_length(pg_temp.risk()->'openings')<=7,'At most seven capacity days');
create temp table opening as
 select tid,l.id as location,cid,service,slot.* from fixture join public.locations l on l.tenant_id=tid
 cross join lateral (select (pg_temp.risk()->'service'->>'id')::uuid as service) chosen
 cross join generate_series(1,6) n
 cross join lateral jsonb_to_recordset(private.empty_slots(tid,service,(now() at time zone 'Europe/Lisbon')::date+n))
 as slot(staff_id uuid,starts_at timestamptz,ends_at timestamptz,blocked_until timestamptz)
 order by starts_at limit 1;
create function pg_temp.released() returns bigint language sql as $$
 select coalesce(sum((o->>'released')::int),0) from jsonb_array_elements(pg_temp.risk()->'openings') o
$$;
create temp table original as select pg_temp.released() n;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,location,cid,service,staff_id,'Risk release',3000,starts_at,ends_at,blocked_until,'cancelled' from opening cross join generate_series(1,2);
select is(pg_temp.released(),n+1,'Two cancellations at the same time create one opening') from original;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,location,cid,service,staff_id,'Risk refill',3000,starts_at,ends_at,blocked_until,'confirmed' from opening;
select is(pg_temp.released(),n,'Refilled cancellation disappears') from original;
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='staff' and active limit 1;
select throws_ok($$select public.revenue_at_risk('11111111-1111-4111-8111-111111111111')$$,'42501','Not authorized','Staff cannot inspect revenue risk');
select * from finish();
rollback;
