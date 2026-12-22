begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
select ok(not has_table_privilege('anon','public.monthly_costs','select'),'No anonymous access');
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='owner' and active limit 1;
set local role authenticated;
insert into public.monthly_costs values ('11111111-1111-4111-8111-111111111111','2035-02-01',10000,500)
 on conflict (tenant_id,month_start) do update set fixed_minor=excluded.fixed_minor;
select is((select fixed_minor from public.monthly_costs where month_start='2035-02-01' and tenant_id='11111111-1111-4111-8111-111111111111'),10000,'Owner reads saved costs');
select throws_ok($$update public.monthly_costs set variable_bps=10000 where month_start='2035-02-01'$$,'23514',null,'Reject nonpositive margin');
select throws_ok($$insert into public.monthly_costs values ('22222222-2222-4222-8222-222222222222','2035-02-01',100,0)$$,'42501',null,'Cannot write to another shop');
reset role;
select set_config('request.jwt.claim.sub',user_id::text,true) from public.tenant_memberships
 where tenant_id='11111111-1111-4111-8111-111111111111' and role='staff' and active limit 1;
set local role authenticated;
select is((select count(*) from public.monthly_costs where tenant_id='11111111-1111-4111-8111-111111111111'),0::bigint,'Staff cannot read costs');
select throws_ok($$insert into public.monthly_costs values ('11111111-1111-4111-8111-111111111111','2035-03-01',100,0)$$,'42501',null,'Staff cannot write costs');
reset role;
select * from finish();
rollback;
