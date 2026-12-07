-- The owner's decisions of 7 December 2026 after the second code review:
--  1. a shop accepts without some items: the customer gets a push at once;
--  2. a driver drops out with items on board: the push says so, not "can't supply",
--     and when nothing is left the one "Order cancelled" push stands alone;
--  3. a refusal at the door still refunds what the driver flagged wrong or damaged;
--  5. a driver never sees a shop that rejected or timed out;
--  6. a payment that lands after the customer cancelled is refunded in full, once.
-- Calls run as the real signed-in role; lines run as the database owner say "reset role".
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;
create temp table stock_before as
  select stock from public.products where id = '20000000-0000-4000-a000-000000000101';

-- Every order this test needs, placed directly in the state each rule starts from.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline, driver_id, door_arrived_at) values
 -- 1: paid, waiting for its one shop.
 ('aaaaaaaa-0000-4000-a000-000000000031', '00000000-0000-4000-a000-000000000c01', 'awaiting_shops',
  '31 Owner St', 'Annex', '555-0100', 599, 500, now(), now() + interval '10 minutes', null, null),
 -- 2: driver 1 has collected one shop of two; and an order where everything is on board.
 ('aaaaaaaa-0000-4000-a000-000000000032', '00000000-0000-4000-a000-000000000c02', 'picking_up',
  '32 Owner St', 'Annex', '555-0101', 1048, 500, now(), null, '00000000-0000-4000-a000-000000000d01', null),
 ('aaaaaaaa-0000-4000-a000-000000000033', '00000000-0000-4000-a000-000000000c02', 'out_for_delivery',
  '33 Owner St', 'Annex', '555-0101', 899, 500, now(), null, '00000000-0000-4000-a000-000000000d01', null),
 -- 3: driver 2 has waited five minutes at the door of two orders.
 ('aaaaaaaa-0000-4000-a000-000000000034', '00000000-0000-4000-a000-000000000c01', 'out_for_delivery',
  '34 Owner St', 'Annex', '555-0100', 600, 500, now(), null, '00000000-0000-4000-a000-000000000d02',
  now() - interval '6 minutes'),
 ('aaaaaaaa-0000-4000-a000-000000000035', '00000000-0000-4000-a000-000000000c01', 'out_for_delivery',
  '35 Owner St', 'Annex', '555-0100', 1650, 500, now(), null, '00000000-0000-4000-a000-000000000d02',
  now() - interval '6 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000031', 'aaaaaaaa-0000-4000-a000-000000000031', '10000000-0000-4000-a000-000000000001', 599, 'A.', 'pending'),
 ('bbbbbbbb-0000-4000-a000-000000000032', 'aaaaaaaa-0000-4000-a000-000000000032', '10000000-0000-4000-a000-000000000001', 549, 'B.', 'picked_up'),
 ('bbbbbbbb-0000-4000-a000-000000000033', 'aaaaaaaa-0000-4000-a000-000000000032', '10000000-0000-4000-a000-000000000002', 499, 'B.', 'accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000034', 'aaaaaaaa-0000-4000-a000-000000000033', '10000000-0000-4000-a000-000000000002', 899, 'B.', 'picked_up'),
 ('bbbbbbbb-0000-4000-a000-000000000035', 'aaaaaaaa-0000-4000-a000-000000000034', '10000000-0000-4000-a000-000000000001', 600, 'A.', 'picked_up'),
 ('bbbbbbbb-0000-4000-a000-000000000036', 'aaaaaaaa-0000-4000-a000-000000000035', '10000000-0000-4000-a000-000000000001', 850, 'A.', 'picked_up'),
 ('bbbbbbbb-0000-4000-a000-000000000037', 'aaaaaaaa-0000-4000-a000-000000000035', '10000000-0000-4000-a000-000000000002', 800, 'A.', 'picked_up');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000031', 'bbbbbbbb-0000-4000-a000-000000000031', '20000000-0000-4000-a000-000000000101', 'Bananas', 100, 2),
 ('cccccccc-0000-4000-a000-000000000032', 'bbbbbbbb-0000-4000-a000-000000000031', '20000000-0000-4000-a000-000000000102', 'Avocados', 399, 1),
 ('cccccccc-0000-4000-a000-000000000033', 'bbbbbbbb-0000-4000-a000-000000000032', '20000000-0000-4000-a000-000000000103', 'Sourdough', 549, 1),
 ('cccccccc-0000-4000-a000-000000000034', 'bbbbbbbb-0000-4000-a000-000000000033', '20000000-0000-4000-a000-000000000202', 'Bandages', 499, 1),
 ('cccccccc-0000-4000-a000-000000000035', 'bbbbbbbb-0000-4000-a000-000000000034', '20000000-0000-4000-a000-000000000201', 'Pain relief', 899, 1),
 ('cccccccc-0000-4000-a000-000000000036', 'bbbbbbbb-0000-4000-a000-000000000035', '20000000-0000-4000-a000-000000000104', 'Eggs', 600, 1),
 ('cccccccc-0000-4000-a000-000000000037', 'bbbbbbbb-0000-4000-a000-000000000036', '20000000-0000-4000-a000-000000000101', 'Bananas', 300, 2),
 ('cccccccc-0000-4000-a000-000000000038', 'bbbbbbbb-0000-4000-a000-000000000036', '20000000-0000-4000-a000-000000000102', 'Avocados', 250, 1),
 ('cccccccc-0000-4000-a000-000000000039', 'bbbbbbbb-0000-4000-a000-000000000037', '20000000-0000-4000-a000-000000000202', 'Bandages', 800, 1);

-- ── 1. A shop accepts but marks an item unavailable ────────────────────────────
set local role authenticated;
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000031', true,
  array['cccccccc-0000-4000-a000-000000000032'::uuid]);
reset role;
select results_eq(
  $$ select title, body from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000031' $$,
  $$ values ('Green Grocer can''t supply part of your order',
             'Green Grocer can''t supply 1 × Avocados. Refund: $3.99.') $$,
  'a shop accepts without one item: one push names the shop, the item and the refund');

-- The same shop then cannot hand over the rest. In the app that is a later transaction;
-- here the push trigger, which waits for commit, is fired by hand and put back to waiting.
update public.orders set status = 'picking_up', driver_id = '00000000-0000-4000-a000-000000000d02'
 where id = 'aaaaaaaa-0000-4000-a000-000000000031';
update public.order_parts set arrived_at = now() - interval '6 minutes'
 where id = 'bbbbbbbb-0000-4000-a000-000000000031';
set local role authenticated;
select pg_temp.login('d02');
select public.fail_pickup('bbbbbbbb-0000-4000-a000-000000000031');
set constraints all immediate;
set constraints all deferred;
reset role;
select results_eq(
  $$ select body from public.notifications
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000031' and title like '%can''t supply%' order by body $$,
  array['2 × Bananas · refund $2.00', 'Green Grocer can''t supply 1 × Avocados. Refund: $3.99.'],
  'the later push for that shop counts only what is refunded now, not the item already announced');

-- ── 2. A driver drops out with items on board ──────────────────────────────────
set local role authenticated;
select pg_temp.login('d01');
select public.drop_job('aaaaaaaa-0000-4000-a000-000000000032');
set constraints all immediate;
set constraints all deferred;
reset role;
select results_eq(
  $$ select title, body from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000032' $$,
  $$ values ('Your driver dropped out',
             'The driver dropped out before delivering your items from Green Grocer. Refund: $5.49.') $$,
  'driver drops out with one shop on board and one still to collect: the push says the driver dropped out');
select is((select status::text from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000032'),
  'awaiting_driver', 'and the rest of the order goes back on the job board');

set local role authenticated;
select public.drop_job('aaaaaaaa-0000-4000-a000-000000000033');
set constraints all immediate;
set constraints all deferred;
reset role;
select results_eq(
  $$ select title, body from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000033' $$,
  $$ values ('Order cancelled', 'Your driver dropped out and nothing was left to collect.'
               || ' Refund: $13.99 (includes the $5.00 delivery fee).') $$,
  'nothing left to deliver: one "Order cancelled" push with the whole refund, no per-shop push on top');
select is((select sum(amount_cents) from public.refunds where order_id = 'aaaaaaaa-0000-4000-a000-000000000033'),
  1399::bigint, 'and that refund is the items plus the fee');
select is((select count(*) from public.notifications
            where order_id in ('aaaaaaaa-0000-4000-a000-000000000032', 'aaaaaaaa-0000-4000-a000-000000000033')
              and (title like '%can''t supply%' or body like '%can''t supply%')),
  0::bigint, 'a driver dropping out is never told as "the shop can''t supply"');

-- ── 3. Refused at the door ─────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.login('d02');
select public.fail_delivery('aaaaaaaa-0000-4000-a000-000000000034');
select public.fail_delivery('aaaaaaaa-0000-4000-a000-000000000035',
  '[{"item_id":"cccccccc-0000-4000-a000-000000000037","flag":"wrong"}]');
reset role;
select results_eq(
  $$ select o.status::text, (select count(*) from public.refunds r where r.order_id = o.id)
       from public.orders o where o.id = 'aaaaaaaa-0000-4000-a000-000000000034' $$,
  $$ values ('delivery_failed', 0::bigint) $$,
  'refused with nothing flagged: no refund at all');
select results_eq(
  $$ select i.name, i.refunded, i.flag::text from public.order_items i
       join public.order_parts p on p.id = i.part_id
      where p.order_id = 'aaaaaaaa-0000-4000-a000-000000000035' order by i.name $$,
  $$ values ('Avocados', false, null::text), ('Bananas', true, 'wrong'), ('Bandages', false, null::text) $$,
  'refused with one item flagged wrong: only that item is refunded, the good items are not');
select results_eq(
  $$ select amount_cents, reason from public.refunds where order_id = 'aaaaaaaa-0000-4000-a000-000000000035' $$,
  $$ values (600, 'item wrong at delivery') $$,
  'and the delivery fee is kept, because good items were brought to the door');
select results_eq(
  $$ select shop_id, kind::text, amount_cents from public.ledger_entries
      where part_id in ('bbbbbbbb-0000-4000-a000-000000000036', 'bbbbbbbb-0000-4000-a000-000000000037') $$,
  $$ values ('10000000-0000-4000-a000-000000000001'::uuid, 'wrong_item_debit', -600) $$,
  'the wrong item comes off what its shop is owed; the other shop is untouched');

-- Every collected item flagged: one wrong, one damaged.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, driver_id, door_arrived_at)
values ('aaaaaaaa-0000-4000-a000-000000000036', '00000000-0000-4000-a000-000000000c02', 'out_for_delivery',
  '36 Owner St', 'Annex', '555-0101', 750, 500, now(), '00000000-0000-4000-a000-000000000d01',
  now() - interval '6 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000038', 'aaaaaaaa-0000-4000-a000-000000000036', '10000000-0000-4000-a000-000000000001', 750, 'B.', 'picked_up');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000040', 'bbbbbbbb-0000-4000-a000-000000000038', '20000000-0000-4000-a000-000000000103', 'Sourdough', 400, 1),
 ('cccccccc-0000-4000-a000-000000000041', 'bbbbbbbb-0000-4000-a000-000000000038', '20000000-0000-4000-a000-000000000104', 'Eggs', 350, 1);
set local role authenticated;
select pg_temp.login('d01');
select throws_ok(
  $$ select public.fail_delivery('aaaaaaaa-0000-4000-a000-000000000036',
       '[{"item_id":"cccccccc-0000-4000-a000-000000000040","flag":"wrong"},
         {"item_id":"cccccccc-0000-4000-a000-000000000040","flag":"damaged"}]') $$,
  '22023', 'each item can be flagged only once', 'the same item cannot be flagged, and refunded, twice');
select public.fail_delivery('aaaaaaaa-0000-4000-a000-000000000036',
  '[{"item_id":"cccccccc-0000-4000-a000-000000000040","flag":"wrong"},
    {"item_id":"cccccccc-0000-4000-a000-000000000041","flag":"damaged"}]');
reset role;
select results_eq(
  $$ select amount_cents, reason from public.refunds
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000036' order by amount_cents $$,
  $$ values (350, 'item damaged at delivery'), (400, 'item wrong at delivery'),
            (500, 'delivery fee: every item wrong or damaged at the door') $$,
  'every collected item flagged: both are refunded and the delivery fee too');
select results_eq(
  $$ select kind::text, amount_cents from public.ledger_entries
      where part_id = 'bbbbbbbb-0000-4000-a000-000000000038' $$,
  $$ values ('wrong_item_debit', -400) $$,
  'the damaged item is not taken off the shop, only the wrong one');

-- ── 5. A driver sees only the shops they collect from ──────────────────────────
-- Driver 2 has no other active order now. One shop accepted, one rejected, one timed out.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, driver_id)
values ('aaaaaaaa-0000-4000-a000-000000000037', '00000000-0000-4000-a000-000000000c01', 'picking_up',
  '37 Owner St', 'Annex', '555-0100', 1799, 500, now(), '00000000-0000-4000-a000-000000000d02');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000039', 'aaaaaaaa-0000-4000-a000-000000000037', '10000000-0000-4000-a000-000000000001', 300, 'A.', 'accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000040', 'aaaaaaaa-0000-4000-a000-000000000037', '10000000-0000-4000-a000-000000000002', 800, 'A.', 'rejected'),
 ('bbbbbbbb-0000-4000-a000-000000000041', 'aaaaaaaa-0000-4000-a000-000000000037', '10000000-0000-4000-a000-000000000003', 699, 'A.', 'timed_out');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity, flag, refunded) values
 ('cccccccc-0000-4000-a000-000000000042', 'bbbbbbbb-0000-4000-a000-000000000039', '20000000-0000-4000-a000-000000000101', 'Bananas', 300, 1, null, false),
 ('cccccccc-0000-4000-a000-000000000043', 'bbbbbbbb-0000-4000-a000-000000000040', '20000000-0000-4000-a000-000000000202', 'Bandages', 800, 1, 'unavailable', true),
 ('cccccccc-0000-4000-a000-000000000044', 'bbbbbbbb-0000-4000-a000-000000000041', '20000000-0000-4000-a000-000000000303', 'Chew toy', 699, 1, 'unavailable', true);

set local role authenticated;
select pg_temp.login('d02');
select results_eq(
  $$ select shop_id from public.order_parts where order_id = 'aaaaaaaa-0000-4000-a000-000000000037' $$,
  $$ values ('10000000-0000-4000-a000-000000000001'::uuid) $$,
  'the driver reads only the shop that accepted, not the one that rejected or timed out');
select results_eq(
  $$ select name from public.order_items $$, array['Bananas'],
  'and only the items they will collect');
select results_eq(
  $$ select shop_id from public.shop_locations $$,
  $$ values ('10000000-0000-4000-a000-000000000001'::uuid) $$,
  'and only that shop''s address');
select pg_temp.login('c01');
select is((select count(*) from public.order_parts where order_id = 'aaaaaaaa-0000-4000-a000-000000000037'),
  3::bigint, 'the customer still sees all three shops on their order');
reset role;

-- ── 6. A payment lands after the customer cancelled ────────────────────────────
update public.products set stock = stock - 1 where id = '20000000-0000-4000-a000-000000000101';
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, stripe_payment_intent_id, stock_reserved)
values ('aaaaaaaa-0000-4000-a000-000000000038', '00000000-0000-4000-a000-000000000c01', 'pending_payment',
  '38 Owner St', 'Annex', '555-0100', 600, 500, 'pi_owner_paid_after_cancel', true);
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000042', 'aaaaaaaa-0000-4000-a000-000000000038', '10000000-0000-4000-a000-000000000001', 600, 'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000045', 'bbbbbbbb-0000-4000-a000-000000000042', '20000000-0000-4000-a000-000000000101', 'Bananas', 600, 1);

set local role authenticated;
select public.cancel_my_order('aaaaaaaa-0000-4000-a000-000000000038');
reset role;
select public.mark_order_paid('pi_owner_paid_after_cancel', 1100);
select public.mark_order_paid('pi_owner_paid_after_cancel', 1100);  -- Stripe may send the event twice

select results_eq(
  $$ select status::text, cancel_reason, paid_at is not null
       from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000038' $$,
  $$ values ('cancelled', 'You cancelled the order', true) $$,
  'paid after the customer cancelled: the order stays cancelled, with the customer''s own reason');
select is((select sum(amount_cents) from public.refunds
            where order_id = 'aaaaaaaa-0000-4000-a000-000000000038' and status <> 'failed'),
  1100::bigint, 'the whole payment is queued for refund, the delivery fee included, once');
select results_eq(
  $$ select body from public.notifications
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000038' order by body $$,
  array['You cancelled the order. You were not charged.',
        'You cancelled this order, so your payment of $11.00 (including the $5.00 delivery fee) is being refunded.'],
  'the payment adds exactly one push, and it is not the 10-minute hold message');
select is((select p.stock - b.stock from public.products p, stock_before b
            where p.id = '20000000-0000-4000-a000-000000000101'),
  0, 'the stock the cancel gave back is not taken again');

select * from finish();
rollback;
