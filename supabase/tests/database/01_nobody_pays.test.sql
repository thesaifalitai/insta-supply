-- Rule 1: Nobody pays for something they do not receive.
-- Every path that drops an item (unavailable, rejected, damaged at the door) must queue a
-- refund for it, and the delivery fee comes back when nothing at all is delivered.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;
-- Checks run as the test owner (after reset role), so they see every row.
create function pg_temp.refunded(p_order uuid) returns bigint language sql as $$
  select coalesce(sum(amount_cents), 0) from public.refunds where order_id = p_order and status <> 'failed';
$$;
create function pg_temp.net_paid(p_order uuid) returns bigint language sql as $$
  select total_cents - pg_temp.refunded(id) from public.orders where id = p_order;
$$;

-- Order A (customer 1): grocer part x 2 x $6 + y $3, pharmacy part z $8, fee $5 = $28.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000c01', 'awaiting_shops',
  '1 Test St', 'Annex', '555-0100', 2300, 500, now(), now() + interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 1500, 'A.'),
 ('bbbbbbbb-0000-4000-a000-000000000002', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000002', 800, 'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000101', 'x', 600, 2),
 ('cccccccc-0000-4000-a000-000000000002', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000102', 'y', 300, 1),
 ('cccccccc-0000-4000-a000-000000000003', 'bbbbbbbb-0000-4000-a000-000000000002', '20000000-0000-4000-a000-000000000201', 'z', 800, 1);

-- Order B (customer 2): grocer part w $6 only, fee $5 = $11.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000c02', 'awaiting_shops',
  '2 Test St', 'Annex', '555-0101', 600, 500, now(), now() + interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000003', 'aaaaaaaa-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000001', 600, 'B.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000004', 'bbbbbbbb-0000-4000-a000-000000000003', '20000000-0000-4000-a000-000000000101', 'w', 600, 1);

-- Order C (customer 2): pharmacy part v $8 only, fee $5 = $13.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000c02', 'awaiting_shops',
  '2 Test St', 'Annex', '555-0101', 800, 500, now(), now() + interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000004', 'aaaaaaaa-0000-4000-a000-000000000003', '10000000-0000-4000-a000-000000000002', 800, 'C.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000005', 'bbbbbbbb-0000-4000-a000-000000000004', '20000000-0000-4000-a000-000000000201', 'v', 800, 1);

set local role authenticated;

-- Order A: grocer marks y unavailable, pharmacy rejects.
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true, array['cccccccc-0000-4000-a000-000000000002'::uuid]);
reset role;
select is(pg_temp.refunded('aaaaaaaa-0000-4000-a000-000000000001'), 300::bigint,
  'an item the shop cannot supply is refunded');
set local role authenticated;
select pg_temp.login('502');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', false);
reset role;
select is(pg_temp.refunded('aaaaaaaa-0000-4000-a000-000000000001'), 1100::bigint,
  'a part the shop rejects is refunded in full');
set local role authenticated;

-- Order A: driver 1 collects the grocer part and delivers it.
select pg_temp.login('d01');
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
reset role;
select set_config('test.code', (select pickup_code from public.part_codes where part_id = 'bbbbbbbb-0000-4000-a000-000000000001'), true);
set local role authenticated;
select ok(public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000001', current_setting('test.code')), 'right code collects the part');
select throws_ok($$ select public.complete_delivery('aaaaaaaa-0000-4000-a000-000000000001',
  '[{"item_id":"cccccccc-0000-4000-a000-000000000001","flag":"damaged"},{"item_id":"cccccccc-0000-4000-a000-000000000001","flag":"damaged"}]') $$,
  '22023', null, 'an item flagged twice at the door is refused, not refunded twice');
select public.complete_delivery('aaaaaaaa-0000-4000-a000-000000000001');
reset role;
select is(pg_temp.net_paid('aaaaaaaa-0000-4000-a000-000000000001'),
  1700::bigint, 'customer A pays exactly for what arrived (2 x $6) plus the $5 fee');
set local role authenticated;

-- Order B: grocer accepts, driver 2 delivers, but the only item arrives damaged.
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000003', true);
select pg_temp.login('d02');
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000002');
reset role;
select set_config('test.code', (select pickup_code from public.part_codes where part_id = 'bbbbbbbb-0000-4000-a000-000000000003'), true);
set local role authenticated;
select public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000003', current_setting('test.code'));
select public.complete_delivery('aaaaaaaa-0000-4000-a000-000000000002',
  '[{"item_id":"cccccccc-0000-4000-a000-000000000004","flag":"damaged"}]');
reset role;
select is(pg_temp.refunded('aaaaaaaa-0000-4000-a000-000000000002'), 1100::bigint,
  'nothing usable delivered: the item and the delivery fee are both refunded');
set local role authenticated;

-- Order C: the only shop rejects, so the order is cancelled with a full refund.
select pg_temp.login('502');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000004', false);
reset role;
select is(pg_temp.refunded('aaaaaaaa-0000-4000-a000-000000000003'), 1300::bigint,
  'no shop accepted: the whole charge, fee included, is refunded');
set local role authenticated;

-- Customers cannot mark their own order paid.
select pg_temp.login('c01');
select throws_ok($$ select public.mark_order_paid('pi_fake', 1) $$, '42501',
  null, 'a customer cannot mark an order paid');
reset role;

-- No order can ever be refunded more than was charged.
select throws_like($$ select private.queue_refund('aaaaaaaa-0000-4000-a000-000000000002', 1, 'extra') $$,
  '%would exceed amount charged%', 'refunds can never exceed the amount charged');
select is((select count(*) from public.orders o where o.id::text like 'aaaaaaaa-%'
             and pg_temp.refunded(o.id) > o.total_cents), 0::bigint,
  'no test order is refunded beyond its total');

select * from finish();
rollback;
