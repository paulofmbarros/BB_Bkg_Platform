-- Reuse manager authorization and the capacity report's Lisbon calendar.
create function public.intelligence_report(p_tenant uuid,p_date date,p_period text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  report jsonb := public.performance_report(p_tenant,p_date,p_period);
  first_day date := (report->>'start')::date;
  prior_day date := (report->>'previous')::date;
  after_day date := (report->>'end')::date + 1;
  earlier date := case when p_period='month' then (prior_day - interval '1 month')::date
                      else prior_day - (first_day-prior_day) end;
begin
  return report || jsonb_build_object('segments',public.customer_segment_counts(p_tenant),'retention',(
    with periods as (
      select * from (values (false,prior_day,first_day,after_day),
                            (true,earlier,prior_day,first_day)) p(prior,base,lo,hi)
    ), visits as (
      select customer_id,(starts_at at time zone 'Europe/Lisbon')::date as day,
             bool_or(status='completed') as completed
      from public.appointments
      where tenant_id=p_tenant and customer_id is not null
        and (status='completed' or (status='confirmed' and starts_at>now()))
        and starts_at < ((after_day+60)::timestamp at time zone 'Europe/Lisbon')
      group by 1,2
    ), history as (
      select customer_id,day,completed,
        lead(day) over (partition by customer_id order by day) as next_day
      from visits
    ), completed as (
      select h.*,
        lag(h.day) over (partition by h.customer_id order by h.day) as previous_day
      from history h where h.completed
    ), customers as (
      select prior,c.customer_id,
        bool_or(day<lo) as baseline,
        bool_or(day>=lo) as active,
        bool_or(day>=lo and previous_day<lo) as repeat_customer,
        (array_agg(next_day-day order by day desc))[1] <= 60 as rebooked,
        sum(day-previous_day) filter(where day>=lo) as days,
        count(previous_day) filter(where day>=lo) as gaps
      from periods join completed c on day>=base and day<hi
      group by prior,c.customer_id
    )
    select jsonb_object_agg(label, metrics) from (select case when p.prior then 'previous' else 'current' end as label,
      jsonb_build_object('customers',count(*) filter(where active),
        'returning',count(*) filter(where active and repeat_customer),
        'baseline',count(*) filter(where baseline),
        'retained',count(*) filter(where baseline and active),
        'rebooked',count(*) filter(where active and rebooked),
        'averageDays',sum(days)::numeric/nullif(sum(gaps),0)) as metrics
      from periods p left join customers using(prior) group by p.prior
    ) totals
  ));
end $$;
revoke all on function public.intelligence_report(uuid,date,text) from public,anon;
grant execute on function public.intelligence_report(uuid,date,text) to authenticated;
