-- Extend the existing manager report with shop-level hourly demand for the selected period.
create or replace function private.capacity_report(p_tenant uuid,p_date date,p_period text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  first_day date;
  last_day date;
  previous_day date;
  step interval;
begin
  if not private.can_manage(p_tenant) or private.is_platform_admin() then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  if p_period is null or p_period not in ('day','week','month') or p_date is null
    or p_date not between date '1900-01-01' and date '9998-12-31'
    then raise exception 'Invalid reporting period'; end if;
  first_day:=date_trunc(p_period,p_date::timestamp)::date;
  step:=('1 '||p_period)::interval;
  previous_day:=(first_day-step)::date;
  last_day:=(first_day+step)::date;

  return (
    with days as (
      select previous_day+i as d from generate_series(0,last_day-previous_day-1) i
    ), shifts as (
      select d,m.id as staff_id,
        tsmultirange(tsrange(d+b.start_time,d+b.end_time))
        * tsmultirange(tsrange(d+h.start_time,d+h.end_time))
        - case when b.break_start is null then '{}'::tsmultirange else tsmultirange(tsrange(d+b.break_start,d+b.break_end)) end
        - case when h.break_start is null then '{}'::tsmultirange else tsmultirange(tsrange(d+h.break_start,d+h.break_end)) end as hours
      from days
      join public.locations l on l.tenant_id=p_tenant
      join public.business_hours b on b.tenant_id=p_tenant and b.location_id=l.id and b.enabled and b.weekday=extract(dow from d)
      join public.staff_working_hours h on h.tenant_id=p_tenant and h.enabled and h.weekday=b.weekday
      join public.staff_members m on m.tenant_id=p_tenant and m.id=h.staff_id and m.active
      where not exists(select 1 from public.availability_exceptions e where e.tenant_id=p_tenant
        and e.location_id=l.id and (e.staff_id is null or e.staff_id=m.id) and d between e.start_date and e.end_date)
    ), clock_hours as (
      -- Intersect each real hour with the Lisbon wall clock. Missing spring
      -- hours disappear and both occurrences of an autumn hour are included.
      select d,instant,instant at time zone 'Europe/Lisbon' as local_start
      from days cross join lateral generate_series(d::timestamp at time zone 'Europe/Lisbon',
        (d+1)::timestamp at time zone 'Europe/Lisbon'-interval '1 hour',interval '1 hour') instant
    ), capacity as (
      select s.d,s.staff_id,range_agg(tstzrange(c.instant+(lower(piece)-c.local_start),
        c.instant+(upper(piece)-c.local_start))) as hours
      from shifts s join clock_hours c using(d)
      cross join lateral unnest(s.hours * tsmultirange(tsrange(c.local_start,c.local_start+interval '1 hour'))) piece
      group by s.d,s.staff_id
    ), appointments as (
      select (a.starts_at at time zone 'Europe/Lisbon')::date as d,a.staff_id,
        a.starts_at,a.blocked_until,a.status,a.price_minor
      from public.appointments a where a.tenant_id=p_tenant and a.status in ('confirmed','completed')
        and a.starts_at>=previous_day::timestamp at time zone 'Europe/Lisbon'
        and a.starts_at<last_day::timestamp at time zone 'Europe/Lisbon'
    ), visits as (
      select a.d,a.staff_id,
        range_agg(tstzrange(a.starts_at,a.blocked_until)) as busy,
        sum(a.price_minor) filter(where a.status='completed') as earned,
        sum(a.price_minor) filter(where a.status='confirmed') as pending,
        sum(extract(epoch from a.blocked_until-a.starts_at)) as scheduled
      from appointments a group by 1,2
    ), hourly_time as (
      -- Split availability and occupancy independently of appointment starts.
      -- Use real instants so repeated local hours each contribute capacity.
      select c.d,extract(hour from h.local_start)::int as hr,
        sum(extract(epoch from upper(piece)-lower(piece))) as available,
        sum(coalesce((select sum(extract(epoch from upper(r)-lower(r)))
          from unnest(v.busy * tstzmultirange(piece)) r),0)) as booked
      from capacity c join clock_hours h using(d)
      left join visits v using(d,staff_id)
      cross join lateral unnest(c.hours * tstzmultirange(tstzrange(h.instant,h.instant+interval '1 hour'))) piece
      where c.d>=first_day group by 1,2
    ), starts as (
      select d,extract(hour from starts_at at time zone 'Europe/Lisbon')::int as hr,
        count(*) as bookings
      from appointments where d>=first_day group by 1,2
    ), demand as (
      select extract(isodow from d)::int as weekday,hr,
        coalesce(sum(bookings),0) as bookings,coalesce(sum(available),0) as available,
        coalesce(sum(booked),0) as booked,count(available) as open_days
      from hourly_time full join starts using(d,hr) group by 1,2
    ), rows as (
      select d,m.id,m.display_name,
        coalesce((select sum(extract(epoch from upper(r)-lower(r))) from unnest(c.hours) r),0) as available,
        coalesce((select sum(extract(epoch from upper(r)-lower(r))) from unnest(c.hours*v.busy) r),0) as booked,
        coalesce(v.scheduled,0) as scheduled,coalesce(v.earned,0) as earned,coalesce(v.pending,0) as pending
      from capacity c full join visits v using(d,staff_id)
      join public.staff_members m on m.tenant_id=p_tenant and m.id=coalesce(c.staff_id,v.staff_id)
    )
    select jsonb_build_object('start',first_day,'end',last_day-1,'previous',previous_day,
      'demand',coalesce((select jsonb_agg(to_jsonb(demand) order by weekday,hr) from demand),'[]'),
      'rows',coalesce(jsonb_agg(to_jsonb(rows) order by d,display_name,id),'[]'))
    from rows
  );
end $$;
