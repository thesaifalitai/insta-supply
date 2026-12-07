-- How an order was paid (owner decision of 7 December 2026): the customer's order page
-- shows the card brand and last 4 digits, or the method's type. Only that is kept.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;

-- Customer 1: a paid order that driver 1 is delivering, and an unpaid one.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, driver_id, stripe_payment_intent_id)
values
 ('aaaaaaaa-0000-4000-a000-000000000011', '00000000-0000-4000-a000-000000000c01', 'out_for_delivery',
  '1 Test St', 'Annex', '555-0100', 800, 500, now(), '00000000-0000-4000-a000-000000000d01', 'pi_test_paid'),
 ('aaaaaaaa-0000-4000-a000-000000000012', '00000000-0000-4000-a000-000000000c01', 'pending_payment',
  '1 Test St', 'Annex', '555-0100', 800, 500, null, null, 'pi_test_unpaid');

-- The webhook's writes, as the database owner (the app's roles cannot call the function).
select public.record_payment_method('pi_test_unpaid', 'card', 'visa', '4242');
select is((select count(*) from public.order_payment_methods where order_id::text like 'aaaaaaaa-%'), 0::bigint,
  'nothing is recorded for an order that is not paid');
select lives_ok($$ select public.record_payment_method('pi_nobody', 'card', 'visa', '4242') $$,
  'a payment with no order records nothing and does not fail');
select public.record_payment_method('pi_test_paid', 'card', 'visa', '4242');
select public.record_payment_method('pi_test_paid', 'card', 'visa', '4242');
select is((select count(*) from public.order_payment_methods where order_id::text like 'aaaaaaaa-%'), 1::bigint,
  'a webhook delivered twice leaves one row');

set local role authenticated;
select pg_temp.login('c01');
select results_eq(
  $$ select method_type, card_brand, card_last4 from public.order_payment_methods
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000011' $$,
  $$ values ('card', 'visa', '4242') $$,
  'the customer reads the card brand and last 4 digits of their paid order');
select throws_ok($$ select public.record_payment_method('pi_test_paid', 'card', 'amex', '0005') $$,
  '42501', null, 'a customer cannot write how an order was paid');
select throws_ok(
  $$ update public.order_payment_methods set card_last4 = '0005' $$,
  '42501', null, 'nor change the table directly');
select pg_temp.login('c02');
select is((select count(*) from public.order_payment_methods where order_id::text like 'aaaaaaaa-%'), 0::bigint,
  'another customer sees nothing of it');
select pg_temp.login('501');
select is((select count(*) from public.order_payment_methods where order_id::text like 'aaaaaaaa-%'), 0::bigint, 'a shop sees nothing of it');
select pg_temp.login('d01');
select is(
  (select count(*) from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000011') * 10
    + (select count(*) from public.order_payment_methods where order_id::text like 'aaaaaaaa-%'),
  10::bigint, 'the driver delivering the order reads the order but not how it was paid');
reset role;

-- Never a full card number.
select public.record_payment_method('pi_test_paid', 'card', 'visa', '4242424242424242');
select results_eq(
  $$ select method_type, card_brand, card_last4 from public.order_payment_methods
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000011' $$,
  $$ values ('card', 'visa', null::text) $$,
  'a full card number sent by mistake is dropped, not stored');
select throws_ok(
  $$ update public.order_payment_methods set card_last4 = '4242424242424242'
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000011' $$,
  '23514', null, 'the table refuses more than four digits, even from server code');
select throws_ok(
  $$ update public.order_payment_methods set card_brand = '4242424242424242'
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000011' $$,
  '23514', null, 'and refuses digits where the brand goes');

-- Not a card: only the method's type is kept.
select public.record_payment_method('pi_test_paid', 'link');
select results_eq(
  $$ select method_type, card_brand, card_last4 from public.order_payment_methods
      where order_id = 'aaaaaaaa-0000-4000-a000-000000000011' $$,
  $$ values ('link', null::text, null::text) $$,
  'for a payment that is not a card, only the method type is kept');

select * from finish();
rollback;
