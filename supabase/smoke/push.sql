-- Push queue on dropped parts, rolled back at the end.
begin;
create temp table out (step text, ok text); grant all on out to authenticated;
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone, items_cents, delivery_fee_cents, paid_at, shops_deadline, stripe_payment_intent_id)
values ('aaaaaaaa-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000c01','awaiting_shops','1 Test St','Annex','555',2000,500,now(),now()+interval '10 minutes','pi_t');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000001',1200,'A'),
 ('bbbbbbbb-0000-4000-a000-000000000002','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000002',800,'A');
insert into public.order_items (part_id, product_id, name, unit_price_cents, quantity) values
 ('bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000101','Milk',600,2),
 ('bbbbbbbb-0000-4000-a000-000000000002','20000000-0000-4000-a000-000000000201','Tape',800,1);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000502","role":"authenticated"}',true);
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', false);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000501","role":"authenticated"}',true);
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
select public.register_push_token('ExponentPushToken[test123]');
set constraints all immediate;
insert into out select '1. customer sees notification', string_agg(title||' | '||body, '; ') from public.notifications;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c02","role":"authenticated"}',true);
insert into out select '2. other customer sees (want 0)', count(*)::text from public.notifications;
reset role;
insert into out select '3. leased for sending', (select string_agg(array_to_string(tokens, ','), ';') from public.lease_notifications(10));
select * from out order by step;
rollback;
