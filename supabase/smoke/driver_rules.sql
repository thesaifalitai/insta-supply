-- Driver rules (one active order, 5 code attempts, drop-out), rolled back at the end.
begin;
create temp table out (step text, ok text); grant all on out to authenticated;
-- Two orders on the job board. Order 1: grocer ($12) + pharmacy ($8), fee $5.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone, items_cents, delivery_fee_cents, paid_at, driver_deadline, stripe_payment_intent_id)
values ('aaaaaaaa-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000c01','awaiting_driver','1 Test St','Annex','555',2000,500,now(),now()+interval '20 minutes','pi_t1'),
       ('aaaaaaaa-0000-4000-a000-000000000002','00000000-0000-4000-a000-000000000c02','awaiting_driver','2 Test St','Annex','555',800,500,now(),now()+interval '20 minutes','pi_t2');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000001',1200,'A','accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000002','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000002',800,'A','accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000003','aaaaaaaa-0000-4000-a000-000000000002','10000000-0000-4000-a000-000000000002',800,'B','accepted');
insert into public.order_items (part_id, product_id, name, unit_price_cents, quantity) values
 ('bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000101','x',1200,1),
 ('bbbbbbbb-0000-4000-a000-000000000002','20000000-0000-4000-a000-000000000201','y',800,1),
 ('bbbbbbbb-0000-4000-a000-000000000003','20000000-0000-4000-a000-000000000201','y',800,1);
insert into public.part_codes values ('bbbbbbbb-0000-4000-a000-000000000001','1111'),('bbbbbbbb-0000-4000-a000-000000000002','2222'),('bbbbbbbb-0000-4000-a000-000000000003','3333');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true);
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
do $$ begin perform public.claim_job('aaaaaaaa-0000-4000-a000-000000000002'); insert into out values ('1. second job','WRONGLY ALLOWED');
exception when others then insert into out values ('1. driver1 second job blocked', sqlerrm); end $$;
insert into out select '2. grocer pickup', public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000001','1111')::text;
select public.drop_job('aaaaaaaa-0000-4000-a000-000000000001');
insert into out select '3. driver1 sees order after dropping (want 0)', count(*)::text from public.orders;
reset role;
insert into out select '4. after drop: order / parts', (select status||' driver '||coalesce(driver_id::text,'none')||' deadline ~'||round(extract(epoch from driver_deadline-now())/60)||'min' from public.orders where id='aaaaaaaa-0000-4000-a000-000000000001')
  ||' / '||(select string_agg(status::text, ',' order by id) from public.order_parts where order_id='aaaaaaaa-0000-4000-a000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d02","role":"authenticated"}',true);
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
select public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000002','0000') from generate_series(1,4);
insert into out select '5. 4 wrong codes, part still', status::text||' attempts '||code_attempts from public.order_parts where id='bbbbbbbb-0000-4000-a000-000000000002';
insert into out select '6. 5th wrong code', public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000002','0000')::text;
reset role;
insert into out select '7. final order / parts', (select status::text from public.orders where id='aaaaaaaa-0000-4000-a000-000000000001')||' / '||(select string_agg(status::text, ',' order by id) from public.order_parts where order_id='aaaaaaaa-0000-4000-a000-000000000001');
insert into out select '8. refunds (want 2500 = everything)', sum(amount_cents)::text||': '||string_agg(reason, '; ') from public.refunds where order_id='aaaaaaaa-0000-4000-a000-000000000001';
insert into out select '9. grocer ledger kept', string_agg(kind||' '||amount_cents, '; ') from public.ledger_entries where part_id='bbbbbbbb-0000-4000-a000-000000000001';
select * from out order by step;
rollback;
