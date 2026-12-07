-- Rule 3: Customers, shops and drivers see only what is theirs.
-- Every read below runs as the real signed-in role, so row level security decides.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;

-- Paid order of customer 1 with a grocer part and a pharmacy part.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000c01', 'awaiting_shops',
  '1 Secret St', 'Annex', '555-0100', 2000, 500, now(), now() + interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 1200, 'A.'),
 ('bbbbbbbb-0000-4000-a000-000000000002', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000002', 800, 'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000101', 'x', 600, 2),
 ('cccccccc-0000-4000-a000-000000000003', 'bbbbbbbb-0000-4000-a000-000000000002', '20000000-0000-4000-a000-000000000201', 'z', 800, 1);
-- Unpaid order of customer 2 at the pharmacy.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents)
values ('aaaaaaaa-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000c02', 'pending_payment',
  '2 Other St', 'Annex', '555-0101', 800, 500);
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000003', 'aaaaaaaa-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000002', 800, 'B.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000004', 'bbbbbbbb-0000-4000-a000-000000000003', '20000000-0000-4000-a000-000000000201', 'z', 800, 1);

set local role authenticated;

-- Shops
select pg_temp.login('501');
select is((select array_agg(id) from public.order_parts where id::text like 'bbbbbbbb-%'),
  array['bbbbbbbb-0000-4000-a000-000000000001'::uuid], 'the grocer sees only its own part');
select is((select count(*) from public.orders where id::text like 'aaaaaaaa-%'), 0::bigint,
  'a shop never sees the customer order (address, phone, other shops)');
select pg_temp.login('502');
select is((select array_agg(id) from public.order_parts where id::text like 'bbbbbbbb-%'),
  array['bbbbbbbb-0000-4000-a000-000000000002'::uuid], 'the pharmacy sees its paid part but not the unpaid one');
select is((select count(*) from public.order_items where part_id = 'bbbbbbbb-0000-4000-a000-000000000001'), 0::bigint,
  'the pharmacy cannot read the grocer''s items');

-- Customers
select pg_temp.login('c02');
select is((select count(*) from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001'), 0::bigint,
  'another customer cannot see the order');
select is((select count(*) from public.order_items where part_id::text like 'bbbbbbbb-0000-4000-a000-00000000000_'
            and part_id <> 'bbbbbbbb-0000-4000-a000-000000000003'), 0::bigint,
  'another customer cannot see its items');
select pg_temp.login('c01');
select is((select count(*) from public.order_parts where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'), 2::bigint,
  'the customer sees every part of their own order');
select is((select count(*) from public.part_codes), 0::bigint,
  'the customer never sees pickup codes');

-- Drivers
select pg_temp.login('d01');
select is((select count(*) from public.orders where id::text like 'aaaaaaaa-%'), 0::bigint,
  'a driver sees no order before claiming it');
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true);
select is((select count(*) from public.part_codes where part_id = 'bbbbbbbb-0000-4000-a000-000000000001'), 1::bigint,
  'the grocer sees the pickup code for its own part once it accepts');
select pg_temp.login('502');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', true);
select pg_temp.login('d01');
select is((select dropoff_area from public.job_board() where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'), 'Annex',
  'the job board shows the area only');
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
select is((select delivery_address from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001'), '1 Secret St',
  'the driver sees the address once the job is theirs');
select is((select count(*) from public.part_codes), 0::bigint, 'the driver never sees pickup codes');
select pg_temp.login('d02');
select is((select count(*) from public.orders where id::text like 'aaaaaaaa-%'), 0::bigint,
  'another driver cannot see the claimed order');

-- Nobody writes tables directly; every change goes through a checked function.
select pg_temp.login('c01');
select throws_ok($$ insert into public.refunds (order_id, amount_cents, reason)
                    values ('aaaaaaaa-0000-4000-a000-000000000001', 100, 'x') $$,
  '42501', null, 'a customer cannot write a refund');
select throws_ok($$ select count(*) from public.driver_locations $$, '42501', null,
  'nobody reads raw driver locations');
reset role;

select * from finish();
rollback;
