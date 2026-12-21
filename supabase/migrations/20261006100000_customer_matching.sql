-- Keep the existing attributed contact queue consistent with recommendations.
create or replace view public.revenue_recovery_opportunities with(security_invoker=true) as
select
 w.tenant_id,w.id as waitlist_entry_id,w.customer_id,c.display_name as customer_name,c.email as customer_email,
 w.service_id,s.name as service_name,s.price_minor,w.preferred_staff_id,
 a.staff_id,m.display_name as staff_name,a.id as source_appointment_id,a.starts_at,a.ends_at,a.blocked_until,
 w.earliest_date,w.latest_date,a.updated_at as cancelled_at,
 x.id as recovery_action_id,x.contacted_at,x.attributed_appointment_id,
 case when w.preferred_staff_id is null then 'Service and date window match; any team member accepted'
      else 'Service, preferred team member and date window match' end as match_reason
from public.waitlist_entries w
join public.customers c on c.tenant_id=w.tenant_id and c.id=w.customer_id
join public.services s on s.tenant_id=w.tenant_id and s.id=w.service_id
join public.appointments a on a.tenant_id=w.tenant_id and a.service_id=w.service_id and a.status='cancelled'
join public.staff_members m on m.tenant_id=a.tenant_id and m.id=a.staff_id
left join public.waitlist_recovery_actions x on x.tenant_id=w.tenant_id and x.waitlist_entry_id=w.id and x.source_appointment_id=a.id
where w.status='waiting' and c.marketing_consent and c.linked_customer_id is null
 and c.id<>a.customer_id
 and not exists(select 1 from public.appointments b where b.tenant_id=c.tenant_id
   and b.customer_id=c.id and b.status='confirmed' and b.starts_at>now())
 and exists(select 1 from public.customer_consent_events e where e.tenant_id=c.tenant_id
   and e.customer_id=c.id and e.marketing_consent)
 and (w.preferred_staff_id is null or w.preferred_staff_id=a.staff_id)
 and (a.starts_at at time zone 'Europe/Lisbon')::date between w.earliest_date and w.latest_date
 and a.starts_at>now()+interval '30 minutes'
 and not exists(
  select 1 from public.appointments occupied
  where occupied.tenant_id=a.tenant_id and occupied.staff_id=a.staff_id and occupied.status<>'cancelled'
   and tstzrange(occupied.starts_at,occupied.blocked_until,'[)') && tstzrange(a.starts_at,a.blocked_until,'[)')
 )
 and not exists(
  select 1 from public.appointments newer
  where newer.tenant_id=a.tenant_id and newer.staff_id=a.staff_id and newer.service_id=a.service_id
   and newer.starts_at=a.starts_at and newer.status='cancelled' and newer.updated_at>a.updated_at
 );

-- Build all suggestions in one snapshot. Never accept arbitrary slot times.
create or replace function private.recovery_matches(p_tenant uuid, p_service uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare openings jsonb;
begin
  -- Also enforces management role, active tenant and booking entitlement.
  openings := private.empty_slots(p_tenant,p_service,p_day);
  return (
    with slots as materialized (
      select staff_id, starts_at, ends_at, false as released
      from jsonb_to_recordset(openings) as x(staff_id uuid,starts_at timestamptz,ends_at timestamptz)
      union all
      select distinct a.staff_id,s.starts_at,s.ends_at,true
      from public.appointments a
      cross join lateral private.available_slots(p_tenant,p_service,a.staff_id,p_day) s
      where a.tenant_id=p_tenant and a.service_id=p_service and a.status='cancelled'
        and (a.starts_at at time zone 'Europe/Lisbon')::date=p_day
        and a.starts_at=s.starts_at and a.starts_at>now()+interval '30 minutes'
    ), eligible as materialized (
      select c.id,c.display_name,h.typical_interval_days as cadence,
        h.days_since_visit+(p_day-(now() at time zone 'Europe/Lisbon')::date) as elapsed
      from public.customers c
      join public.customer_retention_health h on h.tenant_id=c.tenant_id and h.id=c.id
      where c.tenant_id=p_tenant and c.linked_customer_id is null and c.marketing_consent
        and h.health_status not in ('booked','needs_review')
        and exists(select 1 from public.customer_consent_events e
          where e.tenant_id=p_tenant and e.customer_id=c.id and e.marketing_consent)
    ), history as (
      select a.customer_id, count(*) as visits,
        count(*) filter(where a.service_id=p_service) as service_visits,
        array_agg(a.staff_id) filter(where a.service_id=p_service) as staff,
        array_agg(extract(isodow from a.starts_at at time zone 'Europe/Lisbon')::int)
          filter(where a.service_id=p_service) as weekdays,
        array_agg(extract(hour from a.starts_at at time zone 'Europe/Lisbon')::int / 4)
          filter(where a.service_id=p_service) as periods
      from public.appointments a join eligible c on c.id=a.customer_id
      where a.tenant_id=p_tenant and a.status='completed'
      group by a.customer_id
    ), signals as (
      select s.staff_id,s.starts_at,c.id,c.display_name,c.cadence,c.elapsed,
        w.requested, w.preferred,
        coalesce(c.elapsed >= c.cadence,false) as due,
        coalesce(c.elapsed >= c.cadence-private.rebooking_lead_days(c.cadence),false) as near_due,
        coalesce(h.service_visits*2>h.visits,false) as usual_service,
        coalesce(cardinality(array_positions(h.staff,s.staff_id))*2>h.service_visits,false) as usual_staff,
        coalesce(cardinality(array_positions(h.weekdays,extract(isodow from p_day)::int))*2>h.service_visits,false) as usual_day,
        coalesce(cardinality(array_positions(h.periods,extract(hour from s.starts_at at time zone 'Europe/Lisbon')::int / 4))*2>h.service_visits,false) as usual_time
      from slots s cross join eligible c
      left join history h on h.customer_id=c.id
      cross join lateral (
        select count(*)>0 as has_request,
          count(*) filter(where p_day between earliest_date and latest_date
            and (preferred_staff_id is null or preferred_staff_id=s.staff_id))>0 as requested,
          count(*) filter(where p_day between earliest_date and latest_date
            and preferred_staff_id=s.staff_id)>0 as preferred
        from public.waitlist_entries
        where tenant_id=p_tenant and customer_id=c.id and service_id=p_service and status='waiting'
          and latest_date >= (now() at time zone 'Europe/Lisbon')::date
      ) w
      where (w.requested or (not w.has_request and h.service_visits>0
        and c.elapsed>=c.cadence-private.rebooking_lead_days(c.cadence)))
        and not exists(select 1 from public.appointments a where a.tenant_id=p_tenant
          and a.customer_id=c.id and a.status='cancelled' and a.starts_at=s.starts_at)
    ), scored as (
      select *, 50*requested::int + 5*preferred::int +
        case when due then 20 when near_due then 10 else 0 end +
        10*usual_service::int + 5*usual_staff::int + 5*usual_day::int + 5*usual_time::int as score
      from signals
    ), ranked as (
      select *,row_number() over(partition by staff_id,starts_at order by score desc,id) as position
      from scored
    ), results as (
      select s.*,coalesce(jsonb_agg(to_jsonb(r)-'staff_id'-'starts_at'-'position'
        order by r.position) filter(where r.id is not null),'[]') as matches
      from slots s left join ranked r on r.staff_id=s.staff_id and r.starts_at=s.starts_at and r.position<=3
      group by s.staff_id,s.starts_at,s.ends_at,s.released
    )
    select coalesce(jsonb_agg(to_jsonb(results) order by starts_at,staff_id),'[]') from results
  );
end $$;

create or replace function public.recovery_matches(p_tenant uuid,p_service uuid,p_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.recovery_matches(p_tenant,p_service,p_day);
$$;
revoke all on function private.recovery_matches(uuid,uuid,date), public.recovery_matches(uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.recovery_matches(uuid,uuid,date), public.recovery_matches(uuid,uuid,date) to authenticated;
