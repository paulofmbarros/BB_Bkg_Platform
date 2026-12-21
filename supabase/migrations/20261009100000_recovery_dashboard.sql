-- Six Lisbon calendar months, grouped by appointment time. Collapse multiple
-- attribution paths before joining prices (email + waitlist can be the same visit).
create function private.recovery_dashboard(p_tenant uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare first_day date:=date_trunc('month',p_month)::date;
begin
  if not private.can_manage(p_tenant) or private.is_platform_admin() then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  if first_day is null then raise exception 'Choose a reporting month'; end if;
  return (
    with months as (
      select (first_day-make_interval(months=>n))::date as month_start
      from generate_series(0,5) n
    ), attribution as (
      select x.attributed_appointment_id as id,a.starts_at,a.staff_id,a.service_id
      from public.waitlist_recovery_actions x
      join public.appointments a on a.tenant_id=x.tenant_id and a.id=x.source_appointment_id
      where x.tenant_id=p_tenant and x.attributed_appointment_id is not null
      union all
      select booked_id,starts_at,staff_id,service_id from private.recovery_emails
      where tenant_id=p_tenant and booked_id is not null
      union all
      select attributed_appointment_id,null,null,null from public.customer_outreach_actions
      where tenant_id=p_tenant and attributed_appointment_id is not null
    ), visits as (
      select a.id, a.starts_at,a.price_minor,a.status,
        coalesce(bool_or(x.starts_at=a.starts_at and x.staff_id=a.staff_id and x.service_id=a.service_id),false) as exact_slot
      from public.appointments a join attribution x on a.id=x.id
      where a.tenant_id=p_tenant
        and a.starts_at >= (first_day-interval '5 months') at time zone 'Europe/Lisbon'
        and a.starts_at < (first_day+interval '1 month') at time zone 'Europe/Lisbon'
      group by a.id
    ), outcomes as (
      select date_trunc('month',starts_at at time zone 'Europe/Lisbon')::date as month_start,
        count(*) as bookings,
        count(*) filter(where status='confirmed') as pending,
        count(*) filter(where status='completed') as completed,
        count(*) filter(where status='cancelled') as cancelled,
        count(*) filter(where status='no_show') as no_shows,
        count(*) filter(where status='completed' and exact_slot) as filled,
        sum(price_minor) filter(where status='confirmed') as pending_value,
        sum(price_minor) filter(where status='completed' and exact_slot) as recovered,
        sum(price_minor) filter(where status='completed' and not exact_slot) as influenced
      from visits group by 1
    ), protection as (
      select date_trunc('month',starts_at at time zone 'Europe/Lisbon')::date as month_start,
        sum(protected_value_minor) as protected,count(*) as retained
      from public.revenue_protection_appointments
      where tenant_id=p_tenant and protected_value_minor>0
        and starts_at >= (first_day-interval '5 months') at time zone 'Europe/Lisbon'
        and starts_at < (first_day+interval '1 month') at time zone 'Europe/Lisbon'
      group by 1
    )
    select jsonb_agg(jsonb_build_object(
      'month',to_char(m.month_start,'YYYY-MM'),
      'bookings',coalesce(bookings,0),'pending',coalesce(pending,0),
      'completed',coalesce(completed,0),'cancelled',coalesce(cancelled,0),
      'no_shows',coalesce(no_shows,0),'filled',coalesce(filled,0),'retained',coalesce(retained,0),
      'pending_value',coalesce(pending_value,0),'recovered',coalesce(recovered,0),
      'influenced',coalesce(influenced,0),'protected',coalesce(protected,0)
    ) order by m.month_start desc)
    from months m left join outcomes using(month_start) left join protection using(month_start)
  );
end $$;
create function public.recovery_dashboard(p_tenant uuid,p_month date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.recovery_dashboard(p_tenant,p_month);
$$;
revoke all on function private.recovery_dashboard(uuid,date),public.recovery_dashboard(uuid,date) from public,anon,authenticated;
grant execute on function private.recovery_dashboard(uuid,date),public.recovery_dashboard(uuid,date) to authenticated;
