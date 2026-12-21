begin;
create extension if not exists pgtap with schema extensions;
select plan(37);
select ok(not has_function_privilege('anon','public.claim_recovery_email(uuid,uuid,uuid,uuid,timestamptz,text)','EXECUTE'),'Anonymous requests cannot claim offers');
select ok(not has_function_privilege('authenticated','public.finish_recovery_email(uuid,text,text,text)','EXECUTE'),'Managers cannot forge provider acceptance');
select ok(not has_table_privilege('authenticated','private.recovery_emails','SELECT'),'Token hashes remain private');
select ok(has_function_privilege('service_role','public.unsubscribe_recovery_email(text)','EXECUTE'),'Unsubscribe is available to the server');

create temp table fixture as
select tenant_id tid,user_id actor,gen_random_uuid() cid,'10000000-0000-4000-8000-000000000001'::uuid service,
 '30000000-0000-4000-8000-000000000001'::uuid staff
from public.tenant_memberships where tenant_id='11111111-1111-4111-8111-111111111111' and role='owner' and active limit 1;
select set_config('request.jwt.claim.sub',actor::text,true) from fixture;
insert into public.customers(id,tenant_id,display_name,email)
 select cid,tid,'Offer fixture',cid::text||'@example.test' from fixture;
select public.set_customer_marketing_consent(tid,cid,1,true,true) from fixture;
create temp table opening as
 select f.*, d.day, (s->>'starts_at')::timestamptz as start_at from fixture f
 cross join lateral (select current_date+i as day from generate_series(45,55) i) d
 cross join lateral jsonb_array_elements(public.empty_slots(tid,service,d.day)) s
 where (s->>'staff_id')::uuid=staff limit 1;
insert into public.customers(id,tenant_id,display_name,email)
 select gen_random_uuid(),tid,'Cancellation fixture','cancel-'||cid::text||'@example.test' from opening;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until,status)
 select tid,l.id,c.id,service,staff,'Fixture',2800,start_at,start_at+interval '45 minutes',start_at+interval '45 minutes','cancelled'
 from opening join public.locations l on l.tenant_id=tid
 join public.customers c on c.tenant_id=tid and c.email='cancel-'||cid::text||'@example.test';
select public.create_waitlist_entry(tid,cid,service,staff,day,day) from opening;
select throws_ok(format('select public.claim_recovery_email(%L,%L,%L,%L,%L,%L)',tid,cid,staff,service,start_at+interval '1 minute',repeat('a',64)),
 'P0001','This recommendation is no longer available.','Reject fabricated slot') from opening;
create temp table attempt as select public.claim_recovery_email(tid,cid,staff,service,start_at,repeat('b',64)) claim from opening;
select is((select claim->>'email' from attempt),(select cid::text||'@example.test' from fixture),'Recipient is derived from the matching profile');
select throws_ok(format('select public.claim_recovery_email(%L,%L,%L,%L,%L,%L)',tid,cid,staff,service,start_at,repeat('c',64)),
 'P0001','This customer already has a recent offer or an offer for this time.','Block concurrent offers') from opening;
select public.finish_recovery_email((claim->>'id')::uuid,'failed','','Test') from attempt;
select is(public.recovery_email_history(tid)->0->>'state','failed','Failed offer visible to manager') from fixture;
create temp table retry as select public.claim_recovery_email(tid,cid,staff,service,start_at,repeat('d',64)) claim from opening;
select ok(not has_function_privilege('authenticated','public.prepare_booking_offer(uuid,text,text)','EXECUTE'),'Managers cannot issue customer links');
select ok(not has_function_privilege('anon','public.review_booking_offer(text,text,jsonb,text)','EXECUTE'),'Direct anonymous redemption disabled');
create temp table link as select public.prepare_booking_offer((claim->>'id')::uuid,repeat('e',64),claim->>'email') host,repeat('e',64) digest from retry;
select ok(public.review_booking_offer(host,digest) is null,'Pending email is not redeemable') from link;
select public.finish_recovery_email((claim->>'id')::uuid,'accepted','mock-id','Test') from retry;
select is((select state from private.recovery_emails where unsubscribe_hash=repeat('d',64)),'accepted','Rejected offers can be retried');
select is((select count(*)::int from public.waitlist_recovery_actions x join public.waitlist_entries w on x.waitlist_entry_id=w.id join fixture on w.customer_id=cid where x.message='Test'),1,'Accepted cancellation email records recovery contact');
select ok(public.review_booking_offer('atelier-lisboa.localhost',digest) is null,'Offer is bound to the shop') from link;
select ok(public.review_booking_offer(host,repeat('d',64)) is null,'Unsubscribe token cannot book') from link;
create temp table review as select *,public.review_booking_offer(host,digest) quote from link;
select ok(quote ? 'price' and not quote ? 'email','Review exposes price without customer identity') from review;
select ok(public.review_booking_offer(host,digest,quote||'{"price":-1}',repeat('f',64)) is null,'Reject stale quote') from review;
savepoint expired_offer;
update private.recovery_emails set created_at=now()-interval '25 hours' where booking_hash=repeat('e',64);
select ok(public.review_booking_offer(host,digest,quote,repeat('f',64)) is null,'Expired link cannot confirm') from review;
rollback to expired_offer;
savepoint withdrawn;
select public.unsubscribe_recovery_email(repeat('d',64));
select ok(public.review_booking_offer(host,digest,quote,repeat('f',64)) is null,'Consent withdrawn after preview blocks confirmation') from review;
rollback to withdrawn;
savepoint conflict;
insert into public.appointments(tenant_id,location_id,customer_id,service_id,staff_id,service_name,price_minor,starts_at,ends_at,blocked_until)
 select a.tenant_id,a.location_id,a.customer_id,a.service_id,a.staff_id,a.service_name,a.price_minor,a.starts_at,a.ends_at,a.blocked_until
 from public.appointments a join private.recovery_emails e on e.source_id=a.id where e.booking_hash=repeat('e',64);
select ok(public.review_booking_offer(host,digest,quote,repeat('f',64)) is null,'Another booking wins the slot') from review;
rollback to conflict;
savepoint changed;
update public.revenue_protection_policies set enabled=true,deposit_rule='all',deposit_percent=50 where tenant_id=(select tid from fixture);
select ok(public.review_booking_offer(host,digest,quote,repeat('f',64)) is null,'New deposit requires fresh review') from review;
rollback to changed;
select ok((public.review_booking_offer(host,digest,quote,repeat('f',64))->>'booked')::boolean,'Confirm exact time') from review;
select is(public.review_booking_offer(host,digest,quote,repeat('f',64))->>'used','false','Retry recovers original receipt') from review;
select is(public.review_booking_offer(host,digest,quote,repeat('1',64))->>'used','true','New browser cannot replace receipt') from review;
select is((select count(*)::int from public.appointments a join fixture f on a.customer_id=f.cid
 join public.waitlist_recovery_actions x on x.attributed_appointment_id=a.id
 join public.waitlist_entries w on x.waitlist_entry_id=w.id and w.status='booked'),1,'One attributed appointment and closed request');
select is((select count(*)::int from private.booking_capabilities where token_hash=decode(repeat('f',64),'hex')),1,'Created one management link');
select public.unsubscribe_recovery_email(repeat('d',64));
select public.unsubscribe_recovery_email(repeat('d',64));
select is((select marketing_consent from public.customers join fixture on id=cid),false,'Unsubscribe withdraws consent');
select is((select count(*)::int from public.customer_consent_events join fixture on customer_id=cid where confirmation='email_unsubscribe'),1,'Repeated unsubscribe creates one event');
select public.set_customer_marketing_consent(tid,cid,3,true,true) from fixture;
update public.customers set email='new-address@example.test' from fixture where id=cid;
select is((select marketing_consent from public.customers join fixture on id=cid),false,'Changed email needs fresh consent');
-- A self-service cancellation is linked through both email and waitlist.
select ok(not has_function_privilege('anon','public.recovery_dashboard(uuid,date)','EXECUTE'),'Guest dashboard access denied');
create temp view monthly as select public.recovery_dashboard(tid,day) as report from opening;
select is(jsonb_array_length(report),6,'Six calendar months including empty months') from monthly;
select is(report->0->>'pending','1','One booking despite two attribution paths') from monthly;
select is(report->0->>'recovered','0','Pending value is not recovered') from monthly;
update public.appointments set status='completed' where id in (select booked_id from private.recovery_emails where unsubscribe_hash=repeat('d',64));
select is((report->0->>'recovered')::int,(quote->>'price')::int,'Completed exact slot counted once') from monthly,review;
savepoint moved;
update public.appointments set starts_at=starts_at+interval '1 minute',ends_at=ends_at+interval '1 minute',blocked_until=blocked_until+interval '1 minute'
where id in (select booked_id from private.recovery_emails where unsubscribe_hash=repeat('d',64));
select ok((report->0->>'influenced')::int=(quote->>'price')::int and report->0->>'recovered'='0','Moved service is influenced only') from monthly,review;
rollback to moved;
update public.appointments set status='no_show' where id in (select booked_id from private.recovery_emails where unsubscribe_hash=repeat('d',64));
insert into public.appointment_deposit_payments(tenant_id,appointment_id,provider,provider_reference,status,amount_minor,refunded_minor,paid_at,refunded_at)
select tenant_id,booked_id,'manual',gen_random_uuid()::text,'refunded',1000,350,now(),now() from private.recovery_emails where unsubscribe_hash=repeat('d',64);
select ok(report->0->>'protected'='650' and report->0->>'recovered'='0' and report->0->>'no_shows'='1','Only retained deposit survives a no-show') from monthly;
select throws_ok($$select public.recovery_dashboard('22222222-2222-4222-8222-222222222222',current_date)$$,'42501','Not authorized','Other shops are isolated');
select * from finish();
rollback;
