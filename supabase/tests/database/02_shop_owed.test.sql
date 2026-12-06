-- Rule 2: The app always knows exactly what each shop is owed: what it handed over,
-- and nothing more. The ledger is credited at handover only, debited for wrong or
-- missing items the shop is responsible for, and can never be edited.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;
-- Checks run as the test owner (after reset role), so they see every row.
create function pg_temp.owed(p_shop uuid) returns bigint language sql as $$
  select coalesce(sum(amount_cents), 0) from public.ledger_entries where shop_id = p_shop;
$$;
create temp table claim_ids (k text primary key, id uuid);
grant all on claim_ids to authenticated;

-- Grocer part: x 2 x $6, y $3, w $4. Pharmacy part: z $8. Fee $5.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000c01', 'awaiting_shops',
  '1 Test St', 'Annex', '555-0100', 2700, 500, now(), now() + interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000001', 1900, 'A.'),
 ('bbbbbbbb-0000-4000-a000-000000000002', 'aaaaaaaa-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000002', 800, 'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000101', 'x', 600, 2),
 ('cccccccc-0000-4000-a000-000000000002', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000102', 'y', 300, 1),
 ('cccccccc-0000-4000-a000-000000000006', 'bbbbbbbb-0000-4000-a000-000000000001', '20000000-0000-4000-a000-000000000103', 'w', 400, 1),
 ('cccccccc-0000-4000-a000-000000000003', 'bbbbbbbb-0000-4000-a000-000000000002', '20000000-0000-4000-a000-000000000201', 'z', 800, 1);

set local role authenticated;
select pg_temp.login('501');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true, array['cccccccc-0000-4000-a000-000000000002'::uuid]);
select pg_temp.login('502');
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', false);
reset role;
select is(pg_temp.owed('10000000-0000-4000-a000-000000000001'), 0::bigint,
  'accepting a part does not make the shop owed anything yet');

-- Driver collects the grocer part.
select set_config('test.code', (select pickup_code from public.part_codes where part_id = 'bbbbbbbb-0000-4000-a000-000000000001'), true);
set local role authenticated;
select pg_temp.login('d01');
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
select public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000001', current_setting('test.code'));
reset role;
select is(pg_temp.owed('10000000-0000-4000-a000-000000000001'), 1600::bigint,
  'handover credits the shop for the items it handed over ($12 + $4), not the unavailable $3');
select is(pg_temp.owed('10000000-0000-4000-a000-000000000002'), 0::bigint,
  'a shop that rejected its part is owed nothing');
select throws_ok($$ insert into public.ledger_entries (shop_id, part_id, kind, amount_cents)
                    values ('10000000-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', 'handover_credit', 1600) $$,
  '23505', null, 'a part can only be credited once');

-- At the door: w is the wrong item (shop's fault), nothing else flagged.
set local role authenticated;
select public.complete_delivery('aaaaaaaa-0000-4000-a000-000000000001',
  '[{"item_id":"cccccccc-0000-4000-a000-000000000006","flag":"wrong"}]');
reset role;
select is(pg_temp.owed('10000000-0000-4000-a000-000000000001'), 1200::bigint,
  'a wrong item found at the door is taken back off the shop');

-- After delivery the customer reports x missing; the grocer accepts the claim.
set local role authenticated;
select pg_temp.login('c01');
insert into claim_ids select 'x', public.create_claim('cccccccc-0000-4000-a000-000000000001', 'missing');
select pg_temp.login('501');
select public.respond_claim((select id from claim_ids where k = 'x'), true);
reset role;
select is(pg_temp.owed('10000000-0000-4000-a000-000000000001'), 0::bigint,
  'an accepted missing-item claim is taken back off the shop');
select is((select sum(amount_cents) from public.ledger_entries
            where shop_id = '10000000-0000-4000-a000-000000000001'
              and part_id = 'bbbbbbbb-0000-4000-a000-000000000001'),
  (select coalesce(sum(i.unit_price_cents * i.quantity), 0) from public.order_items i
     where i.part_id = 'bbbbbbbb-0000-4000-a000-000000000001' and not i.refunded)::bigint,
  'what the shop is owed equals the items the customer kept');

-- The ledger is append-only, even for the database owner.
select throws_like($$ update public.ledger_entries set amount_cents = 1 $$, '%', 'ledger rows cannot be changed');
select throws_like($$ delete from public.ledger_entries $$, '%', 'ledger rows cannot be deleted');

-- A shop cannot write its own ledger.
set local role authenticated;
select pg_temp.login('501');
select throws_ok($$ insert into public.ledger_entries (shop_id, part_id, kind, amount_cents)
                    values ('10000000-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', 'handover_credit', 999) $$,
  '42501', null, 'a shop cannot credit itself');
reset role;

select * from finish();
rollback;
