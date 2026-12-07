-- End-to-end order flow run as each real role, rolled back at the end.
-- Every read is limited to the test order, so real orders in the database don't change the result.
-- Run: supabase db query --remote --yes -f supabase/smoke/order_flow.sql
begin;
create temp table out (step text, ok text);
grant all on out to authenticated;
-- Paid order: grocer part (2 items, $12 + $3) and pharmacy part (1 item, $8), fee $5.
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone,
  items_cents, delivery_fee_cents, paid_at, shops_deadline)
values ('aaaaaaaa-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000c01','awaiting_shops',
  '1 Test St','Annex','555-0100',2300,500,now(),now()+interval '10 minutes');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label) values
 ('bbbbbbbb-0000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000001',1500,'A.'),
 ('bbbbbbbb-0000-4000-a000-000000000002','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000002',800,'A.');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001','bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000101','x',600,2),
 ('cccccccc-0000-4000-a000-000000000002','bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000102','y',300,1),
 ('cccccccc-0000-4000-a000-000000000003','bbbbbbbb-0000-4000-a000-000000000002','20000000-0000-4000-a000-000000000201','z',800,1);

set local role authenticated;
-- Grocer accepts, item y unavailable. Grocer must not see the pharmacy part.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000501","role":"authenticated"}',true);
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000001', true, array['cccccccc-0000-4000-a000-000000000002'::uuid]);
insert into out select 'grocer sees 1 part, 0 orders', (select count(*) from public.order_parts where order_id = 'aaaaaaaa-0000-4000-a000-000000000001')||' parts, '||(select count(*) from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001')||' orders';
-- Pharmacy rejects.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000502","role":"authenticated"}',true);
select public.shop_respond('bbbbbbbb-0000-4000-a000-000000000002', false);
-- Driver 1: board shows the job without the address; claims it.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true);
insert into out select 'driver1 sees order before claim (want 0)', count(*)::text from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001';
insert into out select 'board', (select stops||' stop, '||dropoff_area||', '||array_to_string(shop_names,',') from public.job_board() where order_id = 'aaaaaaaa-0000-4000-a000-000000000001');
select public.claim_job('aaaaaaaa-0000-4000-a000-000000000001');
insert into out select 'driver1 sees address after claim', (select delivery_address from public.orders where id = 'aaaaaaaa-0000-4000-a000-000000000001');
-- Driver 2 tries to claim the same job.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d02","role":"authenticated"}',true);
do $$ begin perform public.claim_job('aaaaaaaa-0000-4000-a000-000000000001'); insert into out values ('driver2 claim','WRONGLY ALLOWED');
exception when others then insert into out values ('driver2 claim blocked', sqlerrm); end $$;
-- Customer cannot cancel now.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
do $$ begin perform public.cancel_my_order('aaaaaaaa-0000-4000-a000-000000000001'); insert into out values ('cancel after claim','WRONGLY ALLOWED');
exception when others then insert into out values ('cancel after claim blocked', sqlerrm); end $$;
insert into out select 'customer sees code rows (want 0)', count(*)::text from public.part_codes where part_id in (select id from public.order_parts where order_id = 'aaaaaaaa-0000-4000-a000-000000000001');
-- Driver 1 picks up: wrong code then right code.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true);
insert into out select 'wrong code', public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000001','xxxx')::text;
reset role;
insert into out select 'right code', (select public.confirm_pickup('bbbbbbbb-0000-4000-a000-000000000001', pickup_code) from public.part_codes where part_id = 'bbbbbbbb-0000-4000-a000-000000000001')::text
  from (select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true)) x;
set local role authenticated;
select public.complete_delivery('aaaaaaaa-0000-4000-a000-000000000001');
reset role;
insert into out select 'order status', status::text from public.orders where id='aaaaaaaa-0000-4000-a000-000000000001';
insert into out select 'refunds', string_agg(amount_cents||' '||reason, '; ' order by amount_cents) from public.refunds where order_id='aaaaaaaa-0000-4000-a000-000000000001';
insert into out select 'ledger', string_agg(kind||' '||amount_cents, '; ') from public.ledger_entries
  where part_id in ('bbbbbbbb-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000002');
insert into out select 'attempts', code_attempts::text from public.order_parts where id='bbbbbbbb-0000-4000-a000-000000000001';
select * from out;
rollback;
