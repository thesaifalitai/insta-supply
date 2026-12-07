-- Checkout re-pricing and payment permissions, rolled back at the end.
begin;
create temp table out (step text, ok text); grant all on out to authenticated;
create temp table t as select
  (select price_cents from public.products where id='20000000-0000-4000-a000-000000000101')*2
 +(select price_cents from public.products where id='20000000-0000-4000-a000-000000000201') + 500 as total;
grant select on t to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000c01","role":"authenticated"}',true);
do $$ begin perform public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]','a','b','c',1);
  insert into out values ('stale total','WRONGLY ALLOWED');
exception when others then insert into out values ('stale total blocked', sqlerrm); end $$;
do $$ begin perform public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":100000}]','a','b','c',1);
  insert into out values ('over stock','WRONGLY ALLOWED');
exception when others then insert into out values ('over stock blocked', sqlerrm); end $$;
do $$ declare v uuid; begin
  v := public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1},{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1},{"product_id":"20000000-0000-4000-a000-000000000201","quantity":1}]',
     '1 Test St','Annex','555-0100',(select total from t));
  insert into out select 'created', status||' total '||total_cents||' parts '||(select count(*) from public.order_parts where order_id=v)||' label '||(select min(customer_label) from public.order_parts where order_id=v) from public.orders where id=v;
end $$;
do $$ begin perform public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]','a','b','c',1);
  insert into out values ('second unpaid order','WRONGLY ALLOWED');
exception when others then insert into out values ('second unpaid order blocked', sqlerrm); end $$;
do $$ begin perform public.mark_order_paid('pi_x', 1); insert into out values ('customer mark paid','WRONGLY ALLOWED');
exception when others then insert into out values ('customer mark paid blocked', sqlerrm); end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a000-000000000d01","role":"authenticated"}',true);
do $$ begin perform public.create_order('[{"product_id":"20000000-0000-4000-a000-000000000101","quantity":1}]','a','b','c',1);
  insert into out values ('driver order','WRONGLY ALLOWED');
exception when others then insert into out values ('driver order blocked', sqlerrm); end $$;
reset role;
select * from out;
rollback;
