-- Keep published deposit terms consistent with the appointment snapshot.
do $$
declare definition text:=pg_get_functiondef('private.public_shop(text)'::regprocedure);
begin
 if strpos(definition,'''enabled'',p.enabled')=0 then raise exception 'Unexpected public shop definition'; end if;
 execute replace(definition,'''enabled'',p.enabled','''enabled'',private.subscribed(t.id,''protection'') and p.enabled');
end $$;
-- Keep prior deposit obligations visible on downgrade, without new risk reports.
create policy subscription_protection on public.appointment_protections as restrictive for select to authenticated
 using (deposit_required_minor>0 or private.subscribed(tenant_id,'protection'));
create policy subscription_waitlist on public.waitlist_entries as restrictive for select to authenticated
 using (private.subscribed(tenant_id,'recovery'));
create policy subscription_outreach on public.customer_outreach_actions as restrictive for select to authenticated
 using (private.subscribed(tenant_id,'retention'));
do $$
begin
 execute format('create or replace view public.customer_retention_health with(security_invoker=true) as select * from (%s) base where private.subscribed(base.tenant_id,''retention'')',
 rtrim(pg_get_viewdef('public.customer_retention_health'::regclass),E';\n '));
end $$;
