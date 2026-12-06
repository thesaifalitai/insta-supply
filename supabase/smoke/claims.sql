-- Claims (24-hour rule), rolled back at the end.
begin;
create temp table out (step text, ok text); grant all on out to authenticated;
create temp table ids (k text, id uuid); grant all on ids to authenticated;
insert into public.orders (id, customer_id, status, delivery_address, delivery_area, delivery_phone, items_cents, delivery_fee_cents, paid_at, delivered_at, stripe_payment_intent_id)
values ('aaaaaaaa-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000c01','delivered','1 Test St','Annex','555',1800,500,now(),now(),'pi_t1');
insert into public.order_parts (id, order_id, shop_id, subtotal_cents, customer_label, status) values
 ('bbbbbbbb-0000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-000000000001','10000000-0000-4000-a000-000000000001',1800,'A','delivered');
insert into public.order_items (id, part_id, product_id, name, unit_price_cents, quantity) values
 ('cccccccc-0000-4000-a000-000000000001','bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000101','x',500,1),
 ('cccccccc-0000-4000-a000-000000000002','bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000102','y',600,1),
 ('cccccccc-0000-4000-a000-000000000003','bbbbbbbb-0000-4000-a000-000000000001','20000000-0000-4000-a000-000000000103','z',700,1);
insert into public.ledger_entries (shop_id, part_id, kind, amount_cents) values ('10000000-0000-4000-a000-000000000001','bbbbbbbb-0000-4000-a000-000000000001','handover_credit',1800);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c02","role":"authenticated"}',true);
do $$ begin perform public.create_claim('cccccccc-0000-4000-a000-000000000001','missing'); insert into out values ('1. other customer claim','WRONGLY ALLOWED');
exception when others then insert into out values ('1. other customer blocked', sqlerrm); end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
insert into ids select 'x', public.create_claim('cccccccc-0000-4000-a000-000000000001','missing','not in the bag');
insert into ids select 'y', public.create_claim('cccccccc-0000-4000-a000-000000000002','wrong');
insert into ids select 'z', public.create_claim('cccccccc-0000-4000-a000-000000000003','missing');
do $$ begin perform public.create_claim('cccccccc-0000-4000-a000-000000000001','wrong'); insert into out values ('2. duplicate claim','WRONGLY ALLOWED');
exception when others then insert into out values ('2. duplicate claim blocked', sqlerrm); end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000502","role":"authenticated"}',true);
insert into out select '3. pharmacy sees grocer claims (want 0)', count(*)::text from public.claims;
do $$ begin perform public.respond_claim((select id from ids where k='x'), true); insert into out values ('4. pharmacy responds','WRONGLY ALLOWED');
exception when others then insert into out values ('4. pharmacy blocked', sqlerrm); end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000501","role":"authenticated"}',true);
select public.respond_claim((select id from ids where k='x'), true);
select public.respond_claim((select id from ids where k='y'), false);
reset role;
update public.claims set created_at = now() - interval '25 hours' where id=(select id from ids where k='z');
select private.auto_confirm_claims();
update public.orders set delivered_at = now() - interval '25 hours' where id='aaaaaaaa-0000-4000-a000-000000000001';
insert into out select '5. claim statuses x,y,z', string_agg(c.status::text, ',' order by i.k) from public.claims c join ids i on i.id=c.id;
insert into out select '6. refunds', string_agg(amount_cents||' '||reason, '; ' order by amount_cents) from public.refunds;
insert into out select '7. grocer ledger net', sum(amount_cents)::text||' ('||string_agg(kind||' '||amount_cents, '; ' order by id)||')' from public.ledger_entries where shop_id='10000000-0000-4000-a000-000000000001' and part_id='bbbbbbbb-0000-4000-a000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
do $$ begin perform public.create_claim('cccccccc-0000-4000-a000-000000000002','missing'); insert into out values ('8. claim after 24h','WRONGLY ALLOWED');
exception when others then insert into out values ('8. late claim blocked', sqlerrm); end $$;
reset role;
select * from out order by step;
rollback;
