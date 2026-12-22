-- Live outlook, independent of the historical reporting period.
create function private.revenue_at_risk(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Europe/Lisbon')::date;
  result jsonb;
  sample record;
  openings jsonb := '[]';
  d date;
  empty_count integer;
  released_count integer;
  candidate record;
  last_staff uuid;
  next_free timestamptz;
begin
  if not private.can_manage(p_tenant) or private.is_platform_admin()
    or not exists(select 1 from public.tenants where id=p_tenant and active)
  then raise exception 'Not authorized' using errcode='42501'; end if;

  select jsonb_build_object('today',today,'bookings',count(*),
    'gross',coalesce(sum(price_minor),0),
    'outstanding',coalesce(sum(greatest(0,price_minor-greatest(0,deposit_paid_minor-deposit_refunded_minor))),0),
    'attendance',count(*) filter(where risk_level in ('high','elevated')),
    'pending',count(*) filter(where deposit_state='pending'),
    'due',count(*) filter(where reminder_state='due'))
  into result from public.revenue_protection_appointments
  where tenant_id=p_tenant and appointment_status='confirmed'
    and starts_at>now() and starts_at<((today+7)::timestamp at time zone 'Europe/Lisbon')
    and (risk_level in ('high','elevated') or deposit_state='pending' or reminder_state='due');

  select result || jsonb_build_object('customers',count(*),'repeat_value',coalesce(sum(average_visit_minor),0))
  into result from public.customer_segments where tenant_id=p_tenant and segment='at_risk';

  -- Model one service only, never add competing schedules together.
  select s.id,s.name,s.price_minor into sample
  from public.services s left join public.appointments a on a.tenant_id=s.tenant_id and a.service_id=s.id
    and a.status='completed' and a.starts_at>=((today-90)::timestamp at time zone 'Europe/Lisbon') and a.starts_at<=now()
  where s.tenant_id=p_tenant and s.active
    and exists(select 1 from public.feature_entitlements where tenant_id=p_tenant and feature='booking' and enabled)
    and exists(select 1 from public.staff_services ss join public.staff_members m
      on m.tenant_id=ss.tenant_id and m.id=ss.staff_id and m.active
      where ss.tenant_id=p_tenant and ss.service_id=s.id)
  group by s.id,s.name,s.price_minor order by count(a.id) desc,s.name,s.id limit 1;

  if not found then return result || jsonb_build_object('service',null,'openings',openings); end if;
  for i in 0..6 loop
    d := today+i;
    empty_count := jsonb_array_length(private.empty_slots(p_tenant,sample.id,d));
    released_count := 0;
    last_staff := null;
    -- Match recovery's exact released starts and exclude overlapping cancellations.
    for candidate in
      select distinct a.staff_id,s.starts_at,s.blocked_until
      from public.appointments a
      cross join lateral private.available_slots(p_tenant,sample.id,a.staff_id,d) s
      where a.tenant_id=p_tenant and a.service_id=sample.id and a.status='cancelled'
        and a.starts_at=s.starts_at and a.starts_at>now()+interval '30 minutes'
        and a.starts_at>= (d::timestamp at time zone 'Europe/Lisbon')
        and a.starts_at< ((d+1)::timestamp at time zone 'Europe/Lisbon')
      order by a.staff_id,s.starts_at,s.blocked_until
    loop
      if last_staff is distinct from candidate.staff_id or candidate.starts_at>=next_free then
        released_count := released_count+1;
        last_staff := candidate.staff_id;
        next_free := candidate.blocked_until;
      end if;
    end loop;
    if empty_count+released_count>0 then
      openings := openings || jsonb_build_array(jsonb_build_object('day',d,'empty',empty_count,'released',released_count));
    end if;
  end loop;
  return result || jsonb_build_object('service',sample,'openings',openings);
end $$;

create function public.revenue_at_risk(p_tenant uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.revenue_at_risk(p_tenant);
$$;
revoke all on function private.revenue_at_risk(uuid),public.revenue_at_risk(uuid) from public,anon;
grant execute on function private.revenue_at_risk(uuid),public.revenue_at_risk(uuid) to authenticated;
