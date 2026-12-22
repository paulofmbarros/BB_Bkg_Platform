begin;
create extension if not exists pgtap with schema extensions;
select plan(39);
select ok(not has_function_privilege('anon','public.capacity_report(uuid,date,text)','EXECUTE'),'Anonymous visitors cannot inspect staffing');
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='owner' and active limit 1;
select throws_ok($$select public.capacity_report('22222222-2222-4222-8222-222222222222','2026-03-29','day')$$,'42501','Not authorized','Tenant isolation');
create temp table fixture as select '11111111-1111-4111-8111-111111111111'::uuid tid,
 '30000000-0000-4000-8000-000000000001'::uuid staff,gen_random_uuid() cid;
delete from public.availability_exceptions using fixture where tenant_id=tid;
update public.business_hours set enabled=true,start_time='00:00',end_time='04:00',break_start=null,break_end=null from fixture where tenant_id=tid and weekday=0;
update public.staff_working_hours set enabled=true,start_time='00:00',end_time='04:00',break_start=null,break_end=null from fixture where tenant_id=tid and staff_id=staff and weekday=0;
create function pg_temp.metric(day date) returns jsonb language sql as $$
 select r from fixture f cross join lateral jsonb_array_elements(public.capacity_report(tid,day,'day')->'rows') r
 where r->>'id'=staff::text and r->>'d'=day::text;
$$;
select is(pg_temp.metric('2026-03-29')->>'available','10800.000000','Spring gap');
select is(pg_temp.metric('2026-10-25')->>'available','18000.000000','Autumn repeated hour');
-- Isolate a single staff schedule for hourly demand checks.
update public.staff_working_hours set enabled=false from fixture where tenant_id=tid and staff_id<>staff;
create function pg_temp.hourly(day date,period text,weekday int,h int) returns jsonb language sql as $$
 select r from fixture f cross join lateral jsonb_array_elements(public.capacity_report(tid,day,period)->'demand') r
 where (r->>'weekday')::int=weekday and (r->>'hr')::int=h;
$$;
select is((pg_temp.hourly('2026-10-25','day',7,1)->>'available')::numeric,7200::numeric,'Repeated autumn hour contributes twice');
select is((pg_temp.hourly('2026-10-25','day',7,1)->>'open_days')::int,1,'One open date for repeated hour');
select is(coalesce((pg_temp.hourly('2026-03-29','day',7,1)->>'available')::numeric,0),0::numeric,'No spring gap capacity');
update public.business_hours set enabled=true,start_time='09:00',end_time='18:00',break_start='12:00',break_end='13:00' from fixture where tenant_id=tid and weekday=1;
update public.staff_working_hours set enabled=true,start_time='10:00',end_time='19:00',break_start='12:30',break_end='13:30' from fixture where tenant_id=tid and staff_id=staff and weekday=1;
insert into public.customers(id,tenant_id,display_name,email) select cid,tid,'Capacity fixture',cid::text||'@example.test' from fixture;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,l.id,cid,'10000000-0000-4000-8000-000000000001',staff,'Capacity fixture',3000,t,t+interval '45 minutes',t+interval '1 hour',status
 from fixture join public.locations l on l.tenant_id=tid cross join (values
 ('2032-01-05 09:30Z'::timestamptz,'completed'),('2032-01-05 11:00Z','confirmed'),
 ('2032-01-05 14:00Z','cancelled'),('2032-01-05 15:00Z','no_show')) v(t,status);
select is((pg_temp.metric('2032-01-05')->>'available')::numeric::int,23400,'Overlapping breaks deducted once');
select is((pg_temp.metric('2032-01-05')->>'booked')::numeric::int,5400,'Clip buffers and visits to shift and exclude missed visits');
select is((pg_temp.metric('2032-01-05')->>'earned')::numeric::int,3000,'Only completed service value');
select is((pg_temp.metric('2032-01-05')->>'pending')::numeric::int,3000,'Confirmed value is separate');
select is((pg_temp.hourly('2032-01-05','day',1,9)->>'bookings')::int,1,'Count a start outside current hours');
select is((pg_temp.hourly('2032-01-05','day',1,10)->>'bookings')::int,0,'Carryover does not count twice');
select is((pg_temp.hourly('2032-01-05','day',1,10)->>'booked')::numeric,1800::numeric,'Carryover includes cleanup in next hour');
select is((pg_temp.hourly('2032-01-05','day',1,13)->>'available')::numeric,1800::numeric,'Partial hour after overlapping breaks');
select is((select sum((r->>'bookings')::int) from fixture cross join lateral jsonb_array_elements(public.capacity_report(tid,'2032-01-05','day')->'demand') r),2::bigint,'Exclude cancellations and no-shows');
select is((pg_temp.hourly('2032-01-05','month',1,11)->>'open_days')::int,4,'Group all four Mondays in the month');
insert into public.availability_exceptions(tenant_id,location_id,staff_id,start_date,end_date,reason)
 select tid,l.id,staff,'2032-01-05','2032-01-05','Leave' from fixture join public.locations l on l.tenant_id=tid;
select is((pg_temp.hourly('2032-01-05','month',1,11)->>'open_days')::int,3,'Leave removes one Monday from available dates');
select is((pg_temp.metric('2032-01-05')->>'available')::numeric::int,0,'Leave removes availability');
select is(public.capacity_report(tid,'2032-01-07','week')->>'start','2032-01-05','Week starts Monday') from fixture;
select is(public.capacity_report(tid,'2032-03-31','month')->>'previous','2032-02-01','Compare complete months') from fixture;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,l.id,cid,'10000000-0000-4000-8000-000000000002',staff,'Older label',4500,t,t+interval '30 minutes',t+interval '40 minutes','completed'
 from fixture join public.locations l on l.tenant_id=tid cross join (values
 ('2032-01-04 23:00Z'::timestamptz),('2032-01-06 00:00Z')) v(t);
create temp table mix as select r from fixture cross join lateral jsonb_array_elements(public.performance_report(tid,'2032-01-05','day')->'mix') r;
select is((select count(*)::int from mix),2,'Separate staff and service totals with exclusive end date');
select ok((select r @> '{"completed":1,"confirmed":1,"cancelled":1,"missed":1}' from mix where r->>'prior'='false'),'Each outcome counted once');
select ok((select r @> '{"value":3000,"seconds":2700}' from mix where r->>'prior'='false'),'Appointment prices and completed durations exclude buffers and missed visits');
select ok((select r @> '{"value":4500,"seconds":1800,"service_id":"10000000-0000-4000-8000-000000000002"}' from mix where r->>'prior'='true'),'Previous day has separate service totals');
select ok(not has_function_privilege('anon','public.performance_report(uuid,date,text)','EXECUTE'),'Anonymous visitors cannot inspect service mix');
select throws_ok($$select public.performance_report('22222222-2222-4222-8222-222222222222','2032-01-05','day')$$,'42501','Not authorized','Performance report tenant isolation');
create temp table indicators as select public.intelligence_report(tid,'2032-01-05','day')->'retention' r from fixture;
select ok(r->'current' @> '{"customers":1,"returning":1,"retained":1,"baseline":1,"averageDays":1,"rebooked":1}', 'Return on consecutive Lisbon dates counts once') from indicators;
select ok(r->'previous' @> '{"customers":1,"returning":0,"averageDays":null,"rebooked":1}', 'First visit has no interval') from indicators;
select ok(public.intelligence_report(tid,'2032-01-05','week')->'retention'->'current' @> '{"customers":1,"rebooked":0,"averageDays":1}', 'Only the last completed day determines rebooking') from fixture;
select ok(public.intelligence_report(tid,'2032-04-05','month')->'retention'->'current' @> '{"customers":0,"baseline":0,"averageDays":null}', 'Empty month') from fixture;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,l.id,cid,'10000000-0000-4000-8000-000000000001',staff,'Retention fixture',3000,t,t+interval '45 minutes',t+interval '1 hour',status
 from fixture join public.locations l on l.tenant_id=tid cross join (values
 ('2032-01-06 13:00Z'::timestamptz,'completed'),
 ('2032-03-06 12:00Z','confirmed'),('2032-03-07 12:00Z','confirmed')) v(t,status);
select ok(public.intelligence_report(tid,'2032-01-06','day')->'retention'->'current' @> '{"customers":1,"averageDays":1,"rebooked":1}', 'Same-day services count once and day 60 qualifies') from fixture;
update public.appointments set status='cancelled' from fixture where tenant_id=tid and customer_id=cid and starts_at='2032-03-06 12:00Z';
select ok(public.intelligence_report(tid,'2032-01-06','day')->'retention'->'current' @> '{"rebooked":0}', 'Cancelled day 60 and confirmed day 61 are excluded') from fixture;
select ok(public.intelligence_report(tid,'2032-01-06','month')->'retention'->'current' @> '{"customers":1,"returning":0,"averageDays":1}', 'Multiple visits during the first month still count as one new customer') from fixture;
select ok(not has_function_privilege('anon','public.intelligence_report(uuid,date,text)','EXECUTE'),'Anonymous visitors cannot inspect retention');
select throws_ok($$select public.intelligence_report('22222222-2222-4222-8222-222222222222','2032-01-05','day')$$,'42501','Not authorized','Retention tenant isolation');
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='staff' and active limit 1;
select throws_ok($$select public.capacity_report('11111111-1111-4111-8111-111111111111','2032-01-05','day')$$,'42501','Not authorized','Staff cannot see revenue');
select throws_ok($$select public.performance_report('11111111-1111-4111-8111-111111111111','2032-01-05','day')$$,'42501','Not authorized','Staff cannot inspect team performance');
select throws_ok($$select public.intelligence_report('11111111-1111-4111-8111-111111111111','2032-01-05','day')$$,'42501','Not authorized','Staff cannot inspect retention');
select * from finish();
rollback;
