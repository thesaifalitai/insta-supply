-- The owner's decision of 7 December 2026 on a driver who drops out with nothing left to
-- deliver: the customer gets one "Order cancelled" push with the total refund, the
-- delivery fee included, and no "Your driver dropped out" push per shop on top of it.
-- The per-shop push is sent only when the rest of the order goes on.
create or replace function private.notify_part_dropped()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_shop text;
  v_items text;
  v_cents integer;
begin
  select * into v_order from public.orders o where o.id = new.order_id;
  select s.name into v_shop from public.shops s where s.id = new.shop_id;
  -- Only what this change refunded: an item the shop marked unavailable earlier has
  -- already had its own push and is not counted again.
  select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.name),
         coalesce(sum(i.unit_price_cents * i.quantity), 0)
    into v_items, v_cents
    from public.order_items i
   where i.part_id = new.id and i.refunded and not i.refund_notified;
  update public.order_items set refund_notified = true
   where part_id = new.id and refunded and not refund_notified;

  if new.status = 'needs_recovery' then
    -- Only while the rest of the order goes on. When nothing is left to deliver the
    -- order is cancelled, and its "Order cancelled" push already gives the whole refund.
    if v_order.status <> 'cancelled' then
      insert into public.notifications (user_id, order_id, title, body)
      values (v_order.customer_id, new.order_id, 'Your driver dropped out',
              'The driver dropped out before delivering your items from ' || v_shop
              || '. Refund: $' || to_char(v_cents / 100.0, 'FM999990.00') || '.');
    end if;
  else
    insert into public.notifications (user_id, order_id, title, body)
    values (v_order.customer_id, new.order_id,
            v_shop || ' can''t supply part of your order',
            coalesce(v_items, 'Your items') || ' · refund $' || to_char(v_cents / 100.0, 'FM999990.00'));
  end if;
  return new;
end;
$$;
