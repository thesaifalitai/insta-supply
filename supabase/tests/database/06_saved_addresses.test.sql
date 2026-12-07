-- Saved delivery addresses: the owner's decisions of 7 December 2026.
-- Reads and writes run as the real signed-in role, so row level security decides.
-- The few lines run as the database owner say so with "reset role".
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-000000000' || p_user, 'role', 'authenticated')::text, true);
$$;

-- What checkout must send for one unit of product 101: its price plus the $5 fee.
create temp table price as
  select (select price_cents from public.products where id = '20000000-0000-4000-a000-000000000101') + 500 as total;
grant select on price to authenticated;
-- Ids made along the way, so a later step can name them.
create temp table made (k text primary key, id uuid);
grant all on made to authenticated;

-- An order of customer 2 that driver 1 is delivering right now.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  delivery_notes, items_cents, delivery_fee_cents, paid_at, driver_id)
values ('aaaaaaaa-0000-4000-a000-000000000009', '00000000-0000-4000-a000-000000000c02', 'out_for_delivery',
  '9 Hidden Lane', 'Annex', '555-0109', 'Side door', 800, 500, now(), '00000000-0000-4000-a000-000000000d01');

set local role authenticated;

-- Decision 4: with no saved address, the one typed at checkout becomes the default.
select pg_temp.login('c01');
select is((select count(*) from public.addresses), 0::bigint, 'customer 1 starts with no saved address');
insert into made select 'first', public.create_order(
  '[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
  ' 12 Maple Ave ', 'Annex', '555-0100', (select total from price), 'Buzzer 4');
select results_eq(
  $$ select label, address, area, phone, notes, is_default from public.addresses $$,
  $$ values ('Home', '12 Maple Ave', 'Annex', '555-0100', 'Buzzer 4', true) $$,
  'the address typed at a first checkout is saved as the default, labelled Home');
select is((select delivery_notes from public.orders where id = (select id from made where k = 'first')),
  'Buzzer 4', 'the order carries the delivery notes');

-- Decision 1: label and notes are optional; address, neighbourhood and phone are not.
insert into public.addresses (address, area, phone) values ('5 Oak Rd', 'Riverdale', '555-0111');
select results_eq(
  $$ select label, notes, is_default from public.addresses where address = '5 Oak Rd' $$,
  $$ values ('Home', '', false) $$,
  'the label defaults to Home and the notes may be left out');
select throws_ok(
  $$ insert into public.addresses (address, area, phone) values ('7 Elm St', '   ', '555-0112') $$,
  '23514', null, 'an address without a neighbourhood is refused');
select throws_ok(
  $$ insert into public.addresses (address, area) values ('7 Elm St', 'Annex') $$,
  '23502', null, 'an address without a phone is refused');

-- Decision 6: the customer can move the default; there is only ever one.
update public.addresses set is_default = true where address = '5 Oak Rd';
select results_eq(
  $$ select address from public.addresses where is_default $$,
  $$ values ('5 Oak Rd') $$,
  'setting another address as default moves the default');

-- Decision 3: the saved phone is copied onto the order and can differ for that order.
reset role;
update public.orders set status = 'cancelled' where id = (select id from made where k = 'first');
set local role authenticated;
insert into made select 'oak', id from public.addresses where address = '5 Oak Rd';
insert into made select 'second', public.create_order(
  p_items => '[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
  p_delivery_address => '', p_delivery_area => '', p_delivery_phone => '555-0199',
  p_expected_total_cents => (select total from price),
  p_address_id => (select id from made where k = 'oak'));
select results_eq(
  $$ select delivery_address, delivery_area, delivery_notes, delivery_phone
       from public.orders where id = (select id from made where k = 'second') $$,
  $$ values ('5 Oak Rd', 'Riverdale', '', '555-0199') $$,
  'an order placed with a saved address copies it, with the phone given for this order');
select is((select phone from public.addresses where address = '5 Oak Rd'), '555-0111',
  'a phone changed for one order leaves the saved address as it was');
select ok((select last_used_at is not null from public.addresses where address = '5 Oak Rd'),
  'the saved address remembers that it was used');

-- Decision 6: an order keeps what it was placed with.
update public.addresses set address = '99 Changed Blvd', notes = 'New notes' where address = '5 Oak Rd';
delete from public.addresses where address = '12 Maple Ave';
select results_eq(
  $$ select m.k, o.delivery_address, o.delivery_notes
       from made m join public.orders o on o.id = m.id order by m.k $$,
  $$ values ('first', '12 Maple Ave', 'Buzzer 4'), ('second', '5 Oak Rd', '') $$,
  'editing or deleting a saved address leaves past and active orders untouched');
reset role;
select throws_ok(
  $$ update public.orders set delivery_address = 'Somewhere else' where delivery_address = '5 Oak Rd' $$,
  'P0001', 'the delivery details of an order cannot change after it is placed',
  'not even server code can change where an order goes');
select throws_ok(
  $$ update public.orders set delivery_notes = 'Leave it outside', delivery_phone = '555-0000'
      where delivery_address = '5 Oak Rd' $$,
  'P0001', 'the delivery details of an order cannot change after it is placed',
  'nor its notes or phone');
set local role authenticated;

-- Decision 2: only the owning customer.
select pg_temp.login('c02');
select is((select count(*) from public.addresses), 0::bigint,
  'another customer sees none of customer 1''s addresses');
with changed as (update public.addresses set label = 'Mine now' returning 1)
select is((select count(*) from changed), 0::bigint, 'another customer cannot edit them');
with gone as (delete from public.addresses returning 1)
select is((select count(*) from gone), 0::bigint, 'another customer cannot delete them');
select throws_ok(
  $$ insert into public.addresses (customer_id, address, area, phone)
     values ('00000000-0000-4000-a000-000000000c01', '1 Planted St', 'Annex', '555-0000') $$,
  '42501', null, 'nobody can add an address to another customer''s book');
select throws_ok(
  $$ select public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
       '', '', '555-0102', (select total from price),
       p_address_id => (select id from made where k = 'oak')) $$,
  'P0001', 'that saved address no longer exists: choose another one',
  'a customer cannot order with someone else''s saved address');

select pg_temp.login('d01');
select is((select count(*) from public.addresses), 0::bigint, 'a driver sees no saved address');
select throws_ok(
  $$ insert into public.addresses (address, area, phone) values ('1 Depot Rd', 'Annex', '555-0000') $$,
  '42501', null, 'only customers keep saved addresses');
select results_eq(
  $$ select delivery_address, delivery_notes, delivery_phone
       from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000009' $$,
  $$ values ('9 Hidden Lane', 'Side door', '555-0109') $$,
  'while the job is theirs, the driver sees the order''s address, notes and phone');
reset role;
update public.orders set status = 'delivered', delivered_at = now()
 where id = 'aaaaaaaa-0000-4000-a000-000000000009';
set local role authenticated;
select is((select count(*) from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000009'), 0::bigint,
  'after the delivery the driver sees none of it');
reset role;
update public.orders set status = 'cancelled' where id = 'aaaaaaaa-0000-4000-a000-000000000009';
set local role authenticated;
select is((select count(*) from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000009'), 0::bigint,
  'nor after a cancel');

select pg_temp.login('501');
select is((select count(*) from public.addresses), 0::bigint, 'a shop sees no saved address');
select is((select count(*) from public.orders), 0::bigint,
  'a shop reads no order at all, so no address, notes or phone');

-- Decision 7: five saved addresses at most, held by the database.
select pg_temp.login('c02');
insert into public.addresses (label, address, area, phone)
  select 'Place ' || n, n || ' Limit St', 'Annex', '555-0200' from generate_series(1, 5) n;
select is((select count(*) from public.addresses), 5::bigint, 'a customer can save five addresses');
select throws_ok(
  $$ insert into public.addresses (address, area, phone) values ('6 Limit St', 'Annex', '555-0200') $$,
  'P0001', 'you can save up to 5 addresses: delete one to add another',
  'a sixth is refused by the database');
delete from public.addresses where address = '1 Limit St';
select lives_ok(
  $$ insert into public.addresses (address, area, phone) values ('6 Limit St', 'Annex', '555-0200') $$,
  'after deleting one there is room for another');
select throws_ok(
  $$ update public.addresses set customer_id = '00000000-0000-4000-a000-000000000c01' $$,
  '42501', null, 'an address cannot be handed to another customer');

-- A new address typed at checkout by a customer who already has saved addresses.
-- At five saved: the order goes through for that order only, and nothing is saved.
select lives_ok(
  $$ insert into made select 'full', public.create_order(
       p_items => '[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
       p_delivery_address => '7 Full St', p_delivery_area => 'Annex', p_delivery_phone => '555-0207',
       p_expected_total_cents => (select total from price), p_save_address => true) $$,
  'with five saved, an order to a newly typed address still goes through');
select results_eq(
  $$ select count(*), count(*) filter (where address = '7 Full St') from public.addresses $$,
  $$ values (5::bigint, 0::bigint) $$,
  'and that address is not saved: the book stays at five');

-- Under five, with "Save this address" on: added to the book, the default stays put.
reset role;
update public.orders set status = 'cancelled' where id = (select id from made where k = 'second');
set local role authenticated;
select pg_temp.login('c01');
insert into made select 'third', public.create_order(
  p_items => '[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
  p_delivery_address => '3 Pine St', p_delivery_area => 'Annex', p_delivery_phone => '555-0103',
  p_expected_total_cents => (select total from price),
  p_delivery_notes => 'Blue door', p_address_label => 'Office', p_save_address => true);
select results_eq(
  $$ select label, notes, is_default from public.addresses where address = '3 Pine St' $$,
  $$ values ('Office', 'Blue door', false) $$,
  'a typed address left on "Save this address" is added to the book, not as the default');
select results_eq(
  $$ select address from public.addresses where is_default $$,
  $$ values ('99 Changed Blvd') $$,
  'the existing default stays where it was');

-- With the switch off: used for that order only.
reset role;
update public.orders set status = 'cancelled' where id = (select id from made where k = 'third');
set local role authenticated;
insert into made select 'fourth', public.create_order(
  p_items => '[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]',
  p_delivery_address => '4 Birch St', p_delivery_area => 'Annex', p_delivery_phone => '555-0104',
  p_expected_total_cents => (select total from price), p_save_address => false);
select results_eq(
  $$ select (select count(*) from public.addresses where address = '4 Birch St'),
            (select delivery_address from public.orders where id = (select id from made where k = 'fourth')) $$,
  $$ values (0::bigint, '4 Birch St') $$,
  'with the switch off the address is used for that order only');
reset role;

select * from finish();
rollback;
