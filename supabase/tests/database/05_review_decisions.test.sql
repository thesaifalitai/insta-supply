-- The owner's answers to the review questions: restock on a paid cancel, unusable
-- payments recorded for the operator, cancellation pushes, one unpaid order at a time.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;
create temp table stock_before as
  select id, stock from public.products where id in ('20000000-0000-4000-a000-000000000101', '20000000-0000-4000-a000-000000000102');
create function pg_temp.stock_change(p_product uuid) returns integer language sql as $$
  select p.stock - b.stock from public.products p join stock_before b on b.id = p.id where p.id = p_product;
$$;

-- Paid order A (customer 1), stock already taken: x 2 units, y 1 unit (y unavailable).
update public.products set stock = stock - 2 where id = '20000000-0000-4000-a000-000000000101';
update public.products set stock = stock - 1 where id = '20000000-0000-4000-a000-000000000102';
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline, stock_reserved)
values ('aaaaaaaa-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000c01', 'awaiting_shops',
  '1 Test St', 'Annex', '555-0100', 1500, 500, now(), now() + interval '10 minutes', true);
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 1500, 'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000101', 'x', 600, 2),
 ('cccccccc-0000-4000-a000-000000000002', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000102', 'y', 300, 1);

set local role authenticated;
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true, array['cccccccc-0000-4000-a000-000000000002'::uuid]);
select pg_temp.login('c01');
select public.cancel_my_order('aaaaaaaa-0000-4000-a000-000000000001');
set constraints all immediate;
reset role;

-- Decision 2
select is(pg_temp.stock_change('20000000-0000-4000-a000-000000000101'), 0,
  'customer cancels a paid order: items still at the shop go back on the shelf');
select is(pg_temp.stock_change('20000000-0000-4000-a000-000000000102'), -1,
  'an item the shop marked unavailable is not restocked');

-- Decision 4
select is((select cancel_reason from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001'),
  'You cancelled the order', 'the order keeps the reason for the banner');
select is((select body from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000001' and title = 'Order cancelled'),
  'You cancelled the order. Refund: $20.00 (includes the $5.00 delivery fee).',
  'the push states the reason and the whole order refund ($3 unavailable + $12 + $5 fee)');
select results_eq(
  $$ select body from public.notifications
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000001' and title like '%can''t supply%' $$,
  array['Green Grocer can''t supply 1 × y. Refund: $3.00.'],
  'the only "can''t supply" push is for the item the shop marked unavailable, none for the cancel');

-- Paid order B (customer 2) nobody drives: the 20-minute timeout restocks.
update public.products set stock = stock - 1 where id = '20000000-0000-4000-a000-000000000101';
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, driver_deadline, stock_reserved)
values ('aaaaaaaa-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000c02', 'awaiting_driver',
  '2 Test St', 'Annex', '555-0101', 600, 500, now(), now() - interval '1 minute', true);
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000002', 'aaaaaaaa-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000001', 600, 'B.', 'accepted');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000003', 'bbbbbbbb-0000-4000-a000-000000000002', '20000000-0000-4000-a000-000000000101', 'x', 600, 1);
select private.run_timeouts();
select is(pg_temp.stock_change('20000000-0000-4000-a000-000000000101'), 0,
  'no driver within 20 minutes: the stock goes back');
select is((select body from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000002' and title = 'Order cancelled'),
  'No driver took the order within 20 minutes. Refund: $11.00 (includes the $5.00 delivery fee).',
  'the no-driver push names the reason and the refund');

-- Decision 3
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, stripe_payment_intent_id)
values ('aaaaaaaa-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000c02', 'pending_payment',
  '2 Test St', 'Annex', '555-0101', 600, 500, 'pi_test_mismatch');
select lives_ok($$ select public.mark_order_paid('pi_test_mismatch', 999) $$,
  'a payment with the wrong amount does not fail the webhook');
select is((select paid_at from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000003'), null,
  'and the order is not marked paid');
select lives_ok($$ select public.mark_order_paid('pi_test_orphan', 1100) $$,
  'a payment for no order does not fail the webhook');
select is((select string_agg(reason, '; ' order by reason) from public.payment_anomalies
            where payment_intent_id in ('pi_test_mismatch', 'pi_test_orphan')),
  'amount does not match order total; no order for this payment', 'both are recorded for the operator');

-- Decision 5: customer 2 already has unpaid order C.
set local role authenticated;
select pg_temp.login('c02');
select throws_like($$ select public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
                      '2 Test St', 'Annex', '555', 1) $$,
  '%already have an unpaid order%', 'a second unpaid order is refused');
reset role;

select * from finish();
rollback;
