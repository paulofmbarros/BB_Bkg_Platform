begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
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
select public.finish_recovery_email((claim->>'id')::uuid,'accepted','mock-id','Test') from retry;
select is((select state from private.recovery_emails where unsubscribe_hash=repeat('d',64)),'accepted','Rejected offers can be retried');
select is((select count(*)::int from public.waitlist_recovery_actions x join public.waitlist_entries w on x.waitlist_entry_id=w.id join fixture on w.customer_id=cid where x.message='Test'),1,'Accepted cancellation email records recovery contact');
select public.unsubscribe_recovery_email(repeat('d',64));
select public.unsubscribe_recovery_email(repeat('d',64));
select is((select marketing_consent from public.customers join fixture on id=cid),false,'Unsubscribe withdraws consent');
select is((select count(*)::int from public.customer_consent_events join fixture on customer_id=cid where confirmation='email_unsubscribe'),1,'Repeated unsubscribe creates one event');
select public.set_customer_marketing_consent(tid,cid,3,true,true) from fixture;
update public.customers set email='new-address@example.test' from fixture where id=cid;
select is((select marketing_consent from public.customers join fixture on id=cid),false,'Changed email needs fresh consent');
select * from finish();
rollback;
