-- Rule 4: The customer always knows what is coming, what is not, and what they paid.
-- Everything the order screen shows is read here as the customer: each part's state,
-- which items were dropped, every refund with its reason, and the push about it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;

-- Grocer part: x 2 x $6, y $3. Pharmacy part: z $8. Fee $5. Total $28.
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

set local role authenticated;
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true, array['cccccccc-0000-4000-a000-000000000002'::uuid]);
select pg_temp.login('502');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', false);
-- The "part dropped" push is queued by a deferred trigger; fire it now instead of at commit.
set constraints all immediate;

select pg_temp.login('c01');
-- What is coming and what is not.
select is((select status::text from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001'), 'awaiting_driver',
  'the customer sees the order is waiting for a driver');
select results_eq($$ select status::text from public.order_parts
                     where order_id = 'aaaaaaaa-0000-4000-a000-000000000001' order by subtotal_cents desc $$,
  array['accepted', 'rejected'], 'the customer sees which shop is coming and which is not');
select results_eq($$ select name from public.order_items i join public.order_parts p on p.id = i.part_id
                     where p.order_id = 'aaaaaaaa-0000-4000-a000-000000000001' and i.refunded order by name $$,
  array['y', 'z'], 'the customer sees exactly which items will not arrive');
select is((select flag::text from public.order_items where id = 'cccccccc-0000-4000-a000-000000000002'), 'unavailable',
  'and why: the shop marked it unavailable');

-- What they paid.
select is((select total_cents from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001'), 2800,
  'the customer sees what they were charged');
select is((select sum(amount_cents) from public.refunds where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'), 1100::bigint,
  'the customer sees every refund on the order');
select is((select count(*) from public.refunds where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'
            and (reason is null or reason = '')), 0::bigint, 'every refund says why');

-- Told without opening the app.
select ok((select bool_or(body like '%refund%') from public.notifications
            where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'),
  'a push about the dropped part, with its refund, is queued for the customer');
select pg_temp.login('c02');
select is((select count(*) from public.notifications where order_id = 'aaaaaaaa-0000-4000-a000-000000000001'), 0::bigint,
  'nobody else sees that notification');
reset role;

select * from finish();
rollback;
