-- Driver location privacy (Q19), rolled back at the end.
begin;
create temp table out (step text, ok text); grant all on out to authenticated;
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone, items_cents, delivery_fee_cents, paid_at, driver_id)
values ('aaaaaaaa-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000c01','awaiting_driver','1 Test St','Annex','555',1000,500,now(),null);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true);
select public.update_my_location(43.65, -79.38);
reset role;
insert into out select '1. location before any job (want 0 rows)', count(*)::text from public.driver_locations;
update public.orders set status='picking_up', driver_id='00000000-0000-4000-a000-000000000d01';
set local role authenticated;
select public.update_my_location(43.66, -79.39);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
insert into out select '2. customer sees driver', coalesce((select first_name||' at '||lat||','||lng from public.my_order_driver('aaaaaaaa-0000-4000-a000-000000000001')),'nothing');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c02","role":"authenticated"}',true);
insert into out select '3. other customer (want 0)', count(*)::text from public.my_order_driver('aaaaaaaa-0000-4000-a000-000000000001');
do $$ begin perform count(*) from public.driver_locations; insert into out values ('4. direct read','WRONGLY ALLOWED');
exception when others then insert into out values ('4. direct table read blocked', sqlerrm); end $$;
reset role;
update public.orders set status='delivered';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
insert into out select '5. after delivery (want 0)', count(*)::text from public.my_order_driver('aaaaaaaa-0000-4000-a000-000000000001');
reset role;
select * from out order by step;
rollback;
