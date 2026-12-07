-- Fixes from the code review of 7 December 2026: a missing total or amount is never a
-- match, a job closes at its 20-minute deadline, and a shop's balance is its whole ledger.
-- Calls run as the real signed-in role; lines run as the database owner say "reset role".
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;

-- Balances before this test adds anything, so the checks hold on a database with history.
create temp table bal (who text primary key, cents bigint);
grant all on bal to authenticated;

set local role authenticated;
select pg_temp.login('501');
insert into bal select 'shop 1', public.shop_balance();
select pg_temp.login('502');
insert into bal select 'shop 2', public.shop_balance();

-- Price or stock changes: checkout needs the total the customer saw.
select pg_temp.login('c01');
select throws_ok(
  $$ select public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
       '20 Review St', 'Annex', '555-0100', null) $$,
  'P0001', 'cart changed: prices were updated',
  'checkout without the total the customer saw is refused');
select throws_ok(
  $$ select public.create_order(null, '20 Review St', 'Annex', '555-0100', 579) $$,
  '22023', 'cart is empty', 'checkout without a cart is refused');
select is((select count(*) from public.orders where delivery_address = '20 Review St'), 0::bigint,
  'and neither call created an order');
reset role;

-- A payment is only accepted when its amount is the order total.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, stripe_payment_intent_id, stock_reserved)
values ('aaaaaaaa-0000-4000-a000-000000000021', '00000000-0000-4000-a000-000000000c01', 'pending_payment',
  '21 Review St', 'Annex', '555-0100', 600, 500, 'pi_review_no_amount', true);
select lives_ok($$ select public.mark_order_paid('pi_review_no_amount', null) $$,
  'a payment event without an amount does not fail the webhook');
select is((select paid_at from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000021'),
  null::timestamptz, 'but it never marks the order paid');
select is((select count(*) from public.payment_anomalies
            where payment_intent_id = 'pi_review_no_amount' and reason = 'amount does not match order total'),
  1::bigint, 'and it is recorded for the operator');
select public.mark_order_paid('pi_review_no_amount', 1100);
select ok((select paid_at is not null and status = 'awaiting_shops'
             from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000021'),
  'the right amount still marks the order paid');

-- No driver after 20 minutes: the deadline itself closes the job.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, driver_deadline, stock_reserved) values
 ('aaaaaaaa-0000-4000-a000-000000000022', '00000000-0000-4000-a000-000000000c02', 'awaiting_driver',
  '22 Review St', 'Annex', '555-0101', 600, 500, now(), now() - interval '10 seconds', true),
 ('aaaaaaaa-0000-4000-a000-000000000023', '00000000-0000-4000-a000-000000000c02', 'awaiting_driver',
  '23 Review St', 'Annex', '555-0101', 1300, 500, now(), now() + interval '5 minutes', true);
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000022', 'aaaaaaaa-0000-4000-a000-000000000022', '10000000-0000-4000-a000-000000000001', 600, 'B.', 'accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000023', 'aaaaaaaa-0000-4000-a000-000000000023', '10000000-0000-4000-a000-000000000001', 600, 'B.', 'accepted'),
 ('bbbbbbbb-0000-4000-a000-000000000024', 'aaaaaaaa-0000-4000-a000-000000000023', '10000000-0000-4000-a000-000000000002', 700, 'B.', 'accepted');

set local role authenticated;
select pg_temp.login('d01');
select results_eq(
  $$ select order_id from public.job_board()
      where order_id in ('aaaaaaaa-0000-4000-a000-000000000022', 'aaaaaaaa-0000-4000-a000-000000000023') $$,
  $$ values ('aaaaaaaa-0000-4000-a000-000000000023'::uuid) $$,
  'the job board lists only jobs whose 20 minutes are not over');
select throws_ok(
  $$ select public.claim_job('aaaaaaaa-0000-4000-a000-000000000022') $$,
  'P0001', 'this job is no longer available', 'a job cannot be taken after its deadline');
select lives_ok(
  $$ select public.claim_job('aaaaaaaa-0000-4000-a000-000000000023') $$,
  'a job inside its 20 minutes can still be taken');
reset role;
select private.run_timeouts();
select is((select status::text from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000022'),
  'cancelled', 'and the timeout cancels the late one for a full refund');

-- What a shop is owed: every ledger row counts, however many there are.
insert into public.ledger_entries (shop_id, part_id, kind, amount_cents) values
 ('10000000-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000023', 'handover_credit', 5000),
 ('10000000-0000-4000-a000-000000000002', 'bbbbbbbb-0000-4000-a000-000000000024', 'handover_credit', 700);
insert into public.ledger_entries (shop_id, part_id, kind, amount_cents)
  select '10000000-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000023', 'missing_item_debit', -10
    from generate_series(1, 150);

set local role authenticated;
select pg_temp.login('501');
select is(public.shop_balance() - (select cents from bal where who = 'shop 1'), 3500::bigint,
  'a shop''s balance adds up its whole ledger: one credit and 150 debits');
select pg_temp.login('502');
select is(public.shop_balance() - (select cents from bal where who = 'shop 2'), 700::bigint,
  'another shop''s balance counts only its own entries');
select pg_temp.login('c01');
select is(public.shop_balance(), 0::bigint, 'a customer has no shop balance to read');
select pg_temp.login('d01');
select is(public.shop_balance(), 0::bigint, 'nor does a driver');
reset role;
set local role anon;
select throws_ok($$ select public.shop_balance() $$, '42501', null,
  'someone who is not signed in cannot ask at all');
reset role;

select * from finish();
rollback;
