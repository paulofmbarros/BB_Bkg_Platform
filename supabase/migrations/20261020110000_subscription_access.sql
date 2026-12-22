-- Commercial access only. Existing operational, role and release checks still apply.
create function private.subscribed(p_tenant uuid, capability text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select case
   when not a.enforce then true
   when a.state='canceled' or (a.state='trialing' and a.period_end<=now()) then false
   when a.overrides ? capability and coalesce((a.overrides->capability->>'until')::timestamptz,'infinity')>now()
     then (a.overrides->capability->>'enabled')::boolean
   else capability=any(p.features) end
 from public.billing_accounts a join public.billing_plans p on p.code=a.plan
 where a.tenant_id=p_tenant),false);
$$;
revoke all on function private.subscribed from public,anon;
grant execute on function private.subscribed to authenticated,service_role;

create function public.subscription_access(p_tenant uuid) returns text[]
language sql stable security invoker set search_path='' as $$
 select array(select f from unnest(array['booking','retention','recovery','protection','intelligence']) f
 where private.tenant_role(p_tenant) is not null and private.subscribed(p_tenant,f));
$$;
revoke all on function public.subscription_access from public,anon;
grant execute on function public.subscription_access to authenticated;

-- Preserve existing signatures, ownership, grants and security settings. Fail the
-- migration if the expected function body is missing or ambiguous.
create function pg_temp.billing_guard(fn text, anchor text, replacement text)
returns void language plpgsql as $$
declare body text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc
 where pronamespace='private'::regnamespace and proname=fn;
 if array_length(string_to_array(body,anchor),1)<>2 then raise exception 'Unexpected definition for %',fn; end if;
 execute replace(body,anchor,replacement);
end $$;
do $$
declare f record;
begin
 for f in select * from (values
 ('capacity_report','intelligence'),('performance_report','intelligence'),
 ('recovery_dashboard','recovery'),('recovery_matches','recovery'),
 ('empty_slots','recovery'),('claim_recovery_email','recovery'),
 ('create_waitlist_entry','recovery'),('record_waitlist_recovery_contact','recovery'),
 ('book_waitlist_recovery','recovery'),('record_customer_outreach','retention'),
 ('rebook_customer_from_outreach','retention'),('rebook_customer','retention'),
 ('save_revenue_protection_policy','protection'),('record_appointment_reminder','protection')
 ) as guards(fn,feature) loop
 perform pg_temp.billing_guard(f.fn,E'\nbegin\n',format(E'\nbegin\n if not private.subscribed(p_tenant,%L) then raise exception ''Feature unavailable'' using errcode=''42501''; end if;\n',f.feature));
 end loop;
end $$;
-- Do not block guest management, receipt lookup or refunds on downgrade.
select pg_temp.billing_guard('create_booking','if tid is null','if not private.subscribed(tid,''booking'') or tid is null');
select pg_temp.billing_guard('guest_slots','if tid is null','if not private.subscribed(tid,''booking'') or tid is null');
select pg_temp.billing_guard('public_shop','''booking_enabled'',exists','''booking_enabled'',private.subscribed(t.id,''booking'') and exists');
select pg_temp.billing_guard('snapshot_appointment_protection','and policy.enabled','and private.subscribed(p_tenant,''protection'') and policy.enabled');
select pg_temp.billing_guard('prepare_booking_offer','if host is null','if not private.subscribed(e.tenant_id,''booking'') or not private.subscribed(e.tenant_id,''recovery'') or host is null');
select pg_temp.billing_guard('review_booking_offer','if tid is null','if not private.subscribed(tid,''booking'') or not private.subscribed(tid,''recovery'') or tid is null');
select pg_temp.billing_guard('review_booking_offer','if policy.enabled','if private.subscribed(tid,''protection'') and policy.enabled');
do $$
declare v text;
begin
 foreach v in array array['customer_rebooking_opportunities','revenue_recovery_opportunities'] loop
 execute format('create or replace view public.%I with(security_invoker=true) as select * from (%s) base where private.subscribed(base.tenant_id,%L)',v,
 rtrim(pg_get_viewdef(('public.'||v)::regclass),E';\n '),case when v like 'customer%' then 'retention' else 'recovery' end);
 end loop;
end $$;
