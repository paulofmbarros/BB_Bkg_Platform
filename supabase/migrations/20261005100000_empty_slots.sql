-- One service per scan so capacity and list value are never summed across
-- competing service choices. Keep released intervals in the cancellation queue.
create function private.empty_slots(p_tenant uuid, p_service uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  candidate record;
  previous_staff uuid;
  next_free timestamptz;
  slots jsonb := '[]';
begin
  if not private.can_manage(p_tenant)
     or not exists (select 1 from public.tenants where id = p_tenant and active)
     or not exists (select 1 from public.feature_entitlements
                    where tenant_id = p_tenant and feature = 'booking' and enabled)
  then raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- Earliest finish first maximizes the number of disjoint appointments
  -- per staff member. Include cleanup time in both overlap checks.
  for candidate in
    select ss.staff_id, s.starts_at, s.ends_at, s.blocked_until
    from public.staff_services ss
    cross join lateral private.available_slots(p_tenant, p_service, ss.staff_id, p_day) s
    where ss.tenant_id = p_tenant and ss.service_id = p_service
      and not exists (
        select 1 from public.appointments a
        where a.tenant_id = p_tenant and a.staff_id = ss.staff_id
          and a.status = 'cancelled'
          and tstzrange(a.starts_at, a.blocked_until, '[)') &&
              tstzrange(s.starts_at, s.blocked_until, '[)')
      )
    order by ss.staff_id, s.blocked_until, s.starts_at
  loop
    if previous_staff is distinct from candidate.staff_id or candidate.starts_at >= next_free then
      slots := slots || jsonb_build_array(to_jsonb(candidate));
      previous_staff := candidate.staff_id;
      next_free := candidate.blocked_until;
    end if;
  end loop;
  return slots;
end $$;

create function public.empty_slots(p_tenant uuid, p_service uuid, p_day date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.empty_slots(p_tenant, p_service, p_day);
$$;
revoke all on function private.empty_slots(uuid,uuid,date), public.empty_slots(uuid,uuid,date) from public, anon, authenticated;
grant execute on function private.empty_slots(uuid,uuid,date), public.empty_slots(uuid,uuid,date) to authenticated;
