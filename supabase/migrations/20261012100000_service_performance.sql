-- Use the capacity report's authorization, Lisbon date boundaries and snapshot.
-- Only aggregated counts and values leave the database.
create function private.performance_report(p_tenant uuid,p_date date,p_period text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  report jsonb:=private.capacity_report(p_tenant,p_date,p_period);
  first_day date:=(report->>'start')::date;
  prior_day date:=(report->>'previous')::date;
  last_day date:=(report->>'end')::date;
begin
  return report || jsonb_build_object('mix',(
    with breakdown as (
      select a.staff_id,m.display_name as staff,a.service_id,s.name as service,
        a.starts_at < (first_day::timestamp at time zone 'Europe/Lisbon') as prior,
        count(*) filter(where a.status='completed') as completed,
        count(*) filter(where a.status='confirmed') as confirmed,
        count(*) filter(where a.status='cancelled') as cancelled,
        count(*) filter(where a.status='no_show') as missed,
        coalesce(sum(a.price_minor) filter(where a.status='completed'),0) as value,
        coalesce(sum(extract(epoch from a.ends_at-a.starts_at)) filter(where a.status='completed'),0) as seconds
      from public.appointments a
      join public.services s on s.tenant_id=a.tenant_id and s.id=a.service_id
      join public.staff_members m on m.tenant_id=a.tenant_id and m.id=a.staff_id
      where a.tenant_id=p_tenant
        and a.starts_at >= (prior_day::timestamp at time zone 'Europe/Lisbon')
        and a.starts_at < ((last_day+1)::timestamp at time zone 'Europe/Lisbon')
      group by 1,2,3,4,5
    )
    select coalesce(jsonb_agg(to_jsonb(breakdown) order by staff_id,service_id,prior),'[]') from breakdown
  ));
end $$;

create function public.performance_report(p_tenant uuid,p_date date,p_period text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.performance_report(p_tenant,p_date,p_period);
$$;
revoke all on function private.performance_report(uuid,date,text),public.performance_report(uuid,date,text) from public,anon,authenticated;
grant execute on function private.performance_report(uuid,date,text),public.performance_report(uuid,date,text) to authenticated;
