-- Role identity remains available for routing and segregation of duties.
create function private.platform_mfa_required() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal','') <> 'aal2'
    and exists(select from private.platform_admins where user_id=auth.uid() and active);
$$;
create function public.platform_mfa_required() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.platform_mfa_required();
$$;
revoke all on function private.platform_mfa_required(),public.platform_mfa_required() from public, anon;
grant execute on function private.platform_mfa_required(),public.platform_mfa_required() to authenticated;

create or replace function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal','') = 'aal2'
    and exists(select from private.platform_admins where user_id=auth.uid() and active);
$$;

-- Only the booking server can submit a checked booking.
revoke execute on function
  public.create_booking(text,uuid,uuid,timestamptz,text,text,text,jsonb),
  private.create_booking(text,uuid,uuid,timestamptz,text,text,text,jsonb)
  from public, anon, authenticated;
grant execute on function
  public.create_booking(text,uuid,uuid,timestamptz,text,text,text,jsonb),
  private.create_booking(text,uuid,uuid,timestamptz,text,text,text,jsonb)
  to service_role;

-- Manager-only reports also exclude platform operators. An operator with
-- overlapping memberships must not gain manager access while awaiting MFA.
create or replace function private.can_manage(p_tenant uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select not private.platform_mfa_required() and coalesce(
    private.tenant_role(p_tenant) in ('owner','manager') and exists(
      select 1 from public.feature_entitlements
      where tenant_id=p_tenant and feature='foundation' and enabled
    ), false);
$$;
