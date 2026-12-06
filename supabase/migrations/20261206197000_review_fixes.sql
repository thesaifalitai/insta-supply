-- Fixes from the code review before submission. No product rule changes.

-- 1. Stock reservation: lock the order row so two pay taps cannot both take stock,
--    refuse orders that are no longer waiting for payment, and stop each pay tap from
--    pushing the 10-minute hold further out (the rule: unpaid for 10 minutes, stock
--    goes back). A late payment is still handled by mark_order_paid.
create or replace function private.reserve_order_stock(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  r record;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.status not in ('pending_payment', 'payment_failed') then
    raise exception 'this order is no longer waiting for payment' using errcode = 'P0001';
  end if;
  if v_order.stock_reserved then
    return;
  end if;
  for r in select i.product_id, sum(i.quantity)::integer as quantity
             from public.order_items i join public.order_parts p on p.id = i.part_id
            where p.order_id = p_order group by i.product_id order by i.product_id loop
    update public.products set stock = stock - r.quantity
     where id = r.product_id and active and stock >= r.quantity;
    if not found then
      -- The whole function rolls back, so stock taken for earlier items is returned.
      raise exception 'cart changed: an item is no longer available in that quantity'
        using errcode = 'P0001', hint = 'cart_changed';
    end if;
  end loop;
  update public.orders set stock_reserved = true, reserved_until = now() + interval '10 minutes'
   where id = p_order;
end;
$$;

-- 2. Delivery flags: one flag per item.
create or replace function public.complete_delivery(p_order uuid, p_flags jsonb default '[]')
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_amount integer;
begin
  perform private.driver_order(p_order);
  -- The same item listed twice would be refunded twice: refuse the whole call.
  if (select count(*) from jsonb_array_elements(p_flags))
     <> (select count(distinct f->>'item_id') from jsonb_array_elements(p_flags) f) then
    raise exception 'each item can be flagged only once' using errcode = '22023';
  end if;
  for r in
    select i.id, i.unit_price_cents * i.quantity as cents, (f->>'flag')::public.item_flag as flag, p.id as part_id, p.shop_id
      from jsonb_array_elements(p_flags) f
      join public.order_items i on i.id = (f->>'item_id')::uuid
      join public.order_parts p on p.id = i.part_id
     where p.order_id = p_order and p.status = 'picked_up' and not i.refunded
  loop
    if r.flag not in ('wrong', 'damaged') then
      raise exception 'flag must be wrong or damaged' using errcode = '22023';
    end if;
    update public.order_items set flag = r.flag, refunded = true where id = r.id;
    perform private.queue_refund(p_order, r.cents, 'item ' || r.flag || ' at delivery');
    if r.flag = 'wrong' then
      insert into public.ledger_entries (shop_id, part_id, item_id, kind, amount_cents)
      values (r.shop_id, r.part_id, r.id, 'wrong_item_debit', -r.cents);
    end if;
  end loop;

  update public.order_parts set status = 'delivered' where order_id = p_order and status = 'picked_up';
  -- If every collected item was flagged the customer received nothing: refund the fee too.
  select count(*) into v_amount from public.order_items i
    join public.order_parts p on p.id = i.part_id
   where p.order_id = p_order and p.status = 'delivered' and not i.refunded;
  if v_amount = 0 then
    perform private.refund_fee(p_order, 'nothing delivered');
  end if;
  update public.orders set status = 'delivered', delivered_at = now(), updated_at = now() where id = p_order;
end;
$$;

-- 3. Shop answer: same lock order as cancel and timeouts.
create or replace function public.shop_respond(p_part uuid, p_accept boolean, p_unavailable uuid[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_part public.order_parts;
  v_order public.orders;
  v_amount integer;
  v_left integer;
  v_bytes bytea;
begin
  perform private.require_role('shop');
  -- Lock the order before the part, the same order cancel_my_order and the timeout
  -- job use, so a shop answering at the moment of a cancel cannot deadlock.
  select * into v_order from public.orders
   where id = (select order_id from public.order_parts where id = p_part) for update;
  select * into v_part from public.order_parts where id = p_part for update;
  if v_part.id is null or v_part.shop_id is distinct from private.my_shop_id() then
    raise exception 'part not found' using errcode = 'P0002';
  end if;
  if v_part.status <> 'pending' or v_order.status <> 'awaiting_shops' or now() > v_order.shops_deadline then
    raise exception 'this part can no longer be answered' using errcode = 'P0001';
  end if;

  if p_accept then
    if exists (select 1 from unnest(p_unavailable) u(id)
               where u.id not in (select id from public.order_items where part_id = p_part)) then
      raise exception 'unknown item' using errcode = '22023';
    end if;
    -- Q3: refund only what the shop marked unavailable.
    select coalesce(sum(unit_price_cents * quantity), 0) into v_amount
      from public.order_items where part_id = p_part and id = any(p_unavailable) and not refunded;
    update public.order_items set flag = 'unavailable', refunded = true
     where part_id = p_part and id = any(p_unavailable) and not refunded;
    perform private.queue_refund(v_part.order_id, v_amount, 'items unavailable');

    select count(*) into v_left from public.order_items where part_id = p_part and not refunded;
    if v_left = 0 then
      -- Nothing left to supply: same outcome as a rejection.
      update public.order_parts set status = 'rejected', responded_at = now() where id = p_part;
    else
      update public.order_parts set status = 'accepted', responded_at = now() where id = p_part;
      v_bytes := extensions.gen_random_bytes(2);
      insert into public.part_codes (part_id, pickup_code)
      values (p_part, lpad(((get_byte(v_bytes, 0) * 256 + get_byte(v_bytes, 1)) % 10000)::text, 4, '0'));
    end if;
  else
    -- Q2: drop only this shop's part.
    update public.order_parts set status = 'rejected', responded_at = now() where id = p_part;
    perform private.refund_part_items(p_part, 'unavailable', 'shop rejected');
  end if;

  perform private.after_shop_answer(v_part.order_id);
end;
$$;

-- 4. Push retries are spaced from the last attempt, not from when the push was queued,
--    so two overlapping runs cannot send the same push twice.
alter table public.notifications add column last_attempt_at timestamptz;
create or replace function public.lease_notifications(p_limit integer default 50)
returns table (id bigint, title text, body text, order_id uuid, tokens text[])
language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notifications n
     where n.sent_at is null and n.attempts < 5
       and (n.last_attempt_at is null or n.last_attempt_at < now() - interval '1 minute')
     order by n.id limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1, last_attempt_at = now()
      from picked where n.id = picked.id
    returning n.id, n.title, n.body, n.order_id, n.user_id
  )
  select b.id, b.title, b.body, b.order_id,
         coalesce(array_agg(t.token) filter (where t.token is not null), '{}')
    from bumped b left join public.push_tokens t on t.user_id = b.user_id
   group by b.id, b.title, b.body, b.order_id;
$$;
