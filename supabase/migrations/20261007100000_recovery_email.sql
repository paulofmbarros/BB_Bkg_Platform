-- An address change cannot carry an old opt-in to a different mailbox.
create function private.clear_address_consent() returns trigger language plpgsql set search_path='' as $$
begin
  if lower(old.email) is distinct from lower(new.email) then new.marketing_consent := false; end if;
  return new;
end $$;
revoke all on function private.clear_address_consent() from public,anon,authenticated;
create trigger clear_address_consent before update of email on public.customers
for each row execute function private.clear_address_consent();

alter table public.customer_consent_events
  alter column recorded_by drop not null,
  drop constraint customer_consent_events_confirmation_check,
  add constraint customer_consent_events_confirmation_check check (
    (confirmation='customer_confirmed' and recorded_by is not null) or
    (confirmation='email_unsubscribe' and not marketing_consent and recorded_by is null));

create table private.recovery_emails (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  customer_id uuid not null,
  consent_id uuid not null,
  staff_id uuid not null,
  service_id uuid not null,
  starts_at timestamptz not null,
  entry_id uuid,
  source_id uuid,
  approved_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  state text not null default 'pending' check(state in ('pending','accepted','failed','unknown')),
  provider_id text,
  unsubscribe_hash text not null unique check(unsubscribe_hash ~ '^[0-9a-f]{64}$'),
  foreign key(tenant_id,customer_id) references public.customers(tenant_id,id),
  foreign key(tenant_id,consent_id) references public.customer_consent_events(tenant_id,id)
);
create index recovery_email_frequency on private.recovery_emails(tenant_id,customer_id,created_at desc);
revoke all on private.recovery_emails from public,anon,authenticated;
create trigger audit_changes after insert or update on private.recovery_emails
for each row execute function private.audit_change();

create function private.claim_recovery_email(p_tenant uuid,p_customer uuid,p_staff uuid,p_service uuid,p_start timestamptz,p_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c public.customers%rowtype;
  e private.recovery_emails%rowtype;
  day date := (p_start at time zone 'Europe/Lisbon')::date;
begin
  if not private.can_manage(p_tenant) or private.is_platform_admin() then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,7202));
  select * into c from public.customers where tenant_id=p_tenant and id=p_customer for update;
  if not found or not c.marketing_consent or not exists (
    select 1 from jsonb_array_elements(private.recovery_matches(p_tenant,p_service,day)) s
    where (s->>'staff_id')::uuid=p_staff and (s->>'starts_at')::timestamptz=p_start
      and s->'matches' @> jsonb_build_array(jsonb_build_object('id',p_customer))
  ) then raise exception 'This recommendation is no longer available.'; end if;

  select id into e.consent_id from public.customer_consent_events
    where tenant_id=p_tenant and customer_id=p_customer and marketing_consent
    order by recorded_at desc,id limit 1;
  if e.consent_id is null then raise exception 'Current email consent evidence is unavailable'; end if;
  if exists(select 1 from private.recovery_emails where tenant_id=p_tenant and customer_id=p_customer
    and state<>'failed' and (created_at>now()-interval '24 hours' or starts_at=p_start))
    or exists(select 1 from public.waitlist_recovery_actions x
      join public.waitlist_entries w on w.tenant_id=x.tenant_id and w.id=x.waitlist_entry_id
      join public.appointments a on a.tenant_id=x.tenant_id and a.id=x.source_appointment_id
      where x.tenant_id=p_tenant and w.customer_id=p_customer
        and (x.contacted_at>now()-interval '24 hours' or a.starts_at=p_start))
  then raise exception 'This customer already has a recent offer or an offer for this time.'; end if;

  select waitlist_entry_id,source_appointment_id into e.entry_id,e.source_id
    from public.revenue_recovery_opportunities
    where tenant_id=p_tenant and customer_id=p_customer and service_id=p_service and staff_id=p_staff and starts_at=p_start
    order by preferred_staff_id nulls last,waitlist_entry_id limit 1;
  insert into private.recovery_emails(tenant_id,customer_id,staff_id,service_id,starts_at,consent_id,entry_id,source_id,unsubscribe_hash)
    values(p_tenant,p_customer,p_staff,p_service,p_start,e.consent_id,e.entry_id,e.source_id,p_hash) returning id into e.id;
  return (select jsonb_build_object('id',e.id,'email',c.email,'service',s.name,'staff',m.display_name)
    from public.services s, public.staff_members m
    where s.tenant_id=p_tenant and s.id=p_service and m.tenant_id=p_tenant and m.id=p_staff);
end $$;

create function public.claim_recovery_email(p_tenant uuid,p_customer uuid,p_staff uuid,p_service uuid,p_start timestamptz,p_hash text)
returns jsonb language sql set search_path='' as $$
 select private.claim_recovery_email(p_tenant,p_customer,p_staff,p_service,p_start,p_hash);
$$;
revoke all on function private.claim_recovery_email(uuid,uuid,uuid,uuid,timestamptz,text),public.claim_recovery_email(uuid,uuid,uuid,uuid,timestamptz,text) from public,anon;
grant execute on function private.claim_recovery_email(uuid,uuid,uuid,uuid,timestamptz,text),public.claim_recovery_email(uuid,uuid,uuid,uuid,timestamptz,text) to authenticated;

create function private.finish_recovery_email(p_id uuid,p_state text,p_provider text,p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare e private.recovery_emails%rowtype;
begin
  if p_state not in ('accepted','failed','unknown') or (p_state='accepted' and nullif(p_provider,'') is null)
    then raise exception 'Invalid email outcome'; end if;
  update private.recovery_emails set state=p_state,provider_id=nullif(p_provider,'')
    where id=p_id and state='pending' returning * into e;
  if found and p_state='accepted' and e.entry_id is not null then
    insert into public.waitlist_recovery_actions(tenant_id,waitlist_entry_id,source_appointment_id,
      consent_event_id,channel,message,contacted_by)
    values(e.tenant_id,e.entry_id,e.source_id,e.consent_id,'email',p_message,e.approved_by)
    on conflict(tenant_id,waitlist_entry_id,source_appointment_id) do nothing;
  end if;
end $$;
create function public.finish_recovery_email(p_id uuid,p_state text,p_provider text,p_message text)
returns void language sql set search_path='' as $$select private.finish_recovery_email(p_id,p_state,p_provider,p_message);$$;

create function private.unsubscribe_recovery_email(p_hash text)
returns void language plpgsql security definer set search_path='' as $$
declare e private.recovery_emails%rowtype;
begin
  select * into e from private.recovery_emails where unsubscribe_hash=p_hash;
  if not found then return; end if;
  perform 1 from public.customers where tenant_id=e.tenant_id and id=e.customer_id for update;
  update public.customers set marketing_consent=false,version=version+1,updated_at=now()
    where tenant_id=e.tenant_id and id=e.customer_id and marketing_consent
    and e.consent_id=(select id from public.customer_consent_events where tenant_id=e.tenant_id
      and customer_id=e.customer_id order by recorded_at desc,id limit 1);
  if found then
    insert into public.customer_consent_events(tenant_id,customer_id,marketing_consent,confirmation,recorded_by)
    values(e.tenant_id,e.customer_id,false,'email_unsubscribe',null);
  end if;
end $$;
create function public.unsubscribe_recovery_email(p_hash text) returns void language sql set search_path='' as $$
 select private.unsubscribe_recovery_email(p_hash);
$$;
revoke all on function public.finish_recovery_email(uuid,text,text,text),private.finish_recovery_email(uuid,text,text,text),
  public.unsubscribe_recovery_email(text),private.unsubscribe_recovery_email(text) from public,anon,authenticated;
grant execute on function public.finish_recovery_email(uuid,text,text,text),private.finish_recovery_email(uuid,text,text,text),
  public.unsubscribe_recovery_email(text),private.unsubscribe_recovery_email(text) to service_role;

create function private.recovery_email_history(p_tenant uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(recent) order by created_at desc),'[]') from (
   select e.id,e.created_at,e.starts_at,e.state,c.display_name,s.name as service
   from private.recovery_emails e
   join public.customers c on c.tenant_id=e.tenant_id and c.id=e.customer_id
   join public.services s on s.tenant_id=e.tenant_id and s.id=e.service_id
   where e.tenant_id=p_tenant and private.can_manage(p_tenant) and not private.is_platform_admin()
   order by e.created_at desc limit 10
 ) recent;
$$;
create function public.recovery_email_history(p_tenant uuid) returns jsonb language sql stable set search_path='' as $$
 select private.recovery_email_history(p_tenant);
$$;
revoke all on function public.recovery_email_history(uuid),private.recovery_email_history(uuid) from public,anon;
grant execute on function public.recovery_email_history(uuid),private.recovery_email_history(uuid) to authenticated;
