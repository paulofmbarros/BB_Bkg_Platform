-- A missing platform or shop decision is a denial. No live or test grants are seeded.
create table public.payment_controls (
  scope text primary key check(scope='global' or scope::text ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  paused boolean not null default true,
  billing boolean not null default false,
  onboarding boolean not null default false,
  deposits boolean not null default false,
  prepayments boolean not null default false,
  refunds boolean not null default false,
  reason text not null check(length(trim(reason))>=5)
);
create table public.payment_events (
  event_id text primary key,
  tenant_id uuid not null,
  stripe_account text not null,
  kind text not null,
  resource text not null,
  detail text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  foreign key(tenant_id,stripe_account) references public.connect_accounts(tenant_id,account_id)
);
create index payment_history on public.payment_events(tenant_id,occurred_at desc);
alter table public.payment_controls enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.payment_controls,public.payment_events from public,anon,authenticated,service_role;
grant select on public.payment_controls to service_role;
grant select,insert on public.payment_events to service_role;

alter table public.appointment_deposit_payments
  add column reviewed_at timestamptz,
  add column review_error boolean not null default false;
create index pending_payment_reviews on public.appointment_deposit_payments(reviewed_at nulls first,id)
  where stripe_account is not null and status in ('pending','paid');

-- A partly refunded payment is still a payment. Never reopen collection for
-- the refunded portion, and keep the remaining refundable balance actionable.
create or replace view public.revenue_protection_appointments
with (security_invoker=true) as
with payment as (
  select tenant_id,appointment_id,
    coalesce(sum(amount_minor) filter(where status in ('paid','refunded')),0)::bigint paid_minor,
    coalesce(sum(refunded_minor),0)::bigint refunded_minor
  from public.appointment_deposit_payments
  group by tenant_id,appointment_id
)
select
  p.tenant_id,p.appointment_id,a.customer_id,c.display_name customer_name,c.email customer_email,
  a.service_name,a.price_minor,a.starts_at,a.status appointment_status,a.cancelled_at,
  p.risk_level,p.completed_count,p.no_show_count,p.cancelled_count,
  p.deposit_required_minor,p.deposit_percent,p.cancellation_window_hours,p.reminder_lead_hours,
  p.cancellation_deadline,p.reminder_due_at,
  coalesce(pay.paid_minor,0)::bigint deposit_paid_minor,
  coalesce(pay.refunded_minor,0)::bigint deposit_refunded_minor,
  case
    when p.deposit_required_minor=0 then 'not_required'
    when coalesce(pay.refunded_minor,0)>0 and coalesce(pay.paid_minor,0)-coalesce(pay.refunded_minor,0)=0 then 'refunded'
    when coalesce(pay.paid_minor,0)<p.deposit_required_minor then 'pending'
    when a.status='no_show' or (a.status='cancelled' and a.cancelled_at>p.cancellation_deadline) then 'retained'
    when a.status='cancelled' then 'refund_due'
    else 'paid'
  end deposit_state,
  case
    when a.status<>'confirmed' then 'not_required'
    when exists(select 1 from public.appointment_reminders r where r.tenant_id=p.tenant_id and r.appointment_id=p.appointment_id) then 'sent'
    when p.reminder_due_at<=now() and a.starts_at>now() then 'due'
    when a.starts_at>now() then 'upcoming'
    else 'not_required'
  end reminder_state,
  case
    when (a.status='no_show' or (a.status='cancelled' and a.cancelled_at>p.cancellation_deadline))
    then greatest(0,coalesce(pay.paid_minor,0)-coalesce(pay.refunded_minor,0))::bigint
    else 0::bigint
  end protected_value_minor
from public.appointment_protections p
join public.appointments a on a.tenant_id=p.tenant_id and a.id=p.appointment_id
join public.customers c on c.tenant_id=a.tenant_id and c.id=a.customer_id
left join payment pay on pay.tenant_id=p.tenant_id and pay.appointment_id=p.appointment_id;

-- Customer linking intentionally preserves the name captured when the guest
-- booked. Extend that receipt with deposit data without exposing the retained
-- profile's identity.
create or replace function private.manage_booking(p_host text,p_token text,p_action text default 'view',p_version integer default null,p_start timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tid uuid; aid uuid; result jsonb;
begin
  tid:=private.booking_tenant(p_host);
  if tid is null or p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Booking not found'; end if;
  select appointment_id into aid from private.booking_capabilities where tenant_id=tid and token_hash=sha256(decode(p_token,'hex'));
  if aid is null then raise exception 'Booking not found'; end if;
  if p_action not in ('view','cancel','reschedule') or p_action is null then raise exception 'Invalid action'; end if;
  if p_action<>'view' then perform private.change_booking(tid,aid,p_version,p_action,p_start); end if;
  select jsonb_build_object(
    'id',a.id,'service_id',a.service_id,'staff_id',a.staff_id,'service_name',a.service_name,
    'barber',s.display_name,'customer_name',(select guest_name from private.booking_capabilities where appointment_id=aid and tenant_id=tid),
    'price_minor',a.price_minor,'starts_at',a.starts_at,'ends_at',a.ends_at,'status',a.status,'version',a.version,
    'deposit_required_minor',p.deposit_required_minor,
    'deposit_paid_minor',coalesce(pay.paid_minor,0),
    'deposit_refunded_minor',coalesce(pay.refunded_minor,0),
    'deposit_status',case
      when p.deposit_required_minor=0 then 'not_required'
      when coalesce(pay.refunded_minor,0)>0 and coalesce(pay.paid_minor,0)-coalesce(pay.refunded_minor,0)=0 then 'refunded'
      when coalesce(pay.paid_minor,0)<p.deposit_required_minor then 'pending'
      when a.status='no_show' or (a.status='cancelled' and a.cancelled_at>p.cancellation_deadline) then 'retained'
      when a.status='cancelled' then 'refund_due'
      else 'paid' end,
    'cancellation_deadline',p.cancellation_deadline
  ) into result
  from public.appointments a
  join public.staff_members s on s.tenant_id=a.tenant_id and s.id=a.staff_id
  join public.appointment_protections p on p.tenant_id=a.tenant_id and p.appointment_id=a.id
  left join lateral (
    select
      coalesce(sum(d.amount_minor) filter(where d.status in ('paid','refunded')),0)::bigint paid_minor,
      coalesce(sum(d.refunded_minor),0)::bigint refunded_minor
    from public.appointment_deposit_payments d where d.tenant_id=a.tenant_id and d.appointment_id=a.id
  ) pay on true
  where a.id=aid and a.tenant_id=tid;
  return result;
end $$;


-- Record every operator decision, including disabling a cohort.
create table private.payment_control_history (
  changed_at timestamptz not null default now(),
  changed_by text not null default session_user,
  before_state jsonb,
  after_state jsonb
);
revoke all on private.payment_control_history from public,anon,authenticated,service_role;
create function private.log_payment_control() returns trigger language plpgsql set search_path='' as $$
begin
  insert into private.payment_control_history(before_state,after_state) values(to_jsonb(old),to_jsonb(new));
  return null;
end $$;
revoke all on function private.log_payment_control() from public,anon,authenticated,service_role;
create trigger control_changes after insert or update or delete on public.payment_controls
 for each row execute function private.log_payment_control();
