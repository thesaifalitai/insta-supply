-- Last-unit rule (DECISIONS.md): stock is reserved atomically at checkout, before
-- Stripe charges. If the payment fails, or the order is still unpaid 10 minutes later,
-- the stock goes back. A retry reserves again, and is refused if the stock is gone.

alter table public.orders
  add column stock_reserved boolean not null default false,
  add column reserved_until timestamptz;

-- Take stock for every item of the order, or raise cart_changed and take nothing.
create function private.reserve_order_stock(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if (select stock_reserved from public.orders where id = p_order) then
    update public.orders set reserved_until = now() + interval '10 minutes' where id = p_order;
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

-- Give reserved stock back (failed, expired or cancelled before payment).
create function private.release_order_stock(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select stock_reserved from public.orders where id = p_order for update) then
    return;
  end if;
  update public.products pr set stock = pr.stock + x.quantity
    from (select i.product_id, sum(i.quantity)::integer as quantity
            from public.order_items i join public.order_parts p on p.id = i.part_id
           where p.order_id = p_order group by i.product_id) x
   where pr.id = x.product_id;
  update public.orders set stock_reserved = false, reserved_until = null where id = p_order;
end;
$$;

revoke all on function private.reserve_order_stock(uuid), private.release_order_stock(uuid)
  from public, anon, authenticated;

create or replace function public.create_order(
  p_items jsonb,               -- [{"product_id": "...", "quantity": 2}, ...]
  p_delivery_address text,
  p_delivery_area text,
  p_delivery_phone text,
  p_expected_total_cents integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_order uuid;
  v_items integer;
  v_fee constant integer := 500;   -- flat $5.00 (Q5)
  v_label text;
  r record;
begin
  perform private.require_role('customer');

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'cart is empty' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_delivery_address, ''))) = 0
     or length(trim(coalesce(p_delivery_area, ''))) = 0
     or length(trim(coalesce(p_delivery_phone, ''))) = 0 then
    raise exception 'address, area and phone are required' using errcode = '22023';
  end if;

  -- Live lines: merge duplicates, join current product data. Dropped first so two
  -- calls in one transaction don't collide.
  drop table if exists pg_temp.checkout_cart;
  create temp table checkout_cart on commit drop as
    select c.product_id, sum(c.quantity)::integer as quantity, p.shop_id, p.name,
           p.price_cents, p.stock, p.active
      from jsonb_to_recordset(p_items) as c(product_id uuid, quantity integer)
      left join public.products p on p.id = c.product_id
     group by c.product_id, p.shop_id, p.name, p.price_cents, p.stock, p.active;

  if exists (select 1 from checkout_cart where quantity is null or quantity <= 0) then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;
  -- Q11: anything unavailable, out of stock or re-priced stops checkout.
  if exists (select 1 from checkout_cart where shop_id is null or not active or stock < quantity) then
    raise exception 'cart changed: an item is no longer available in that quantity'
      using errcode = 'P0001', hint = 'cart_changed';
  end if;
  select sum(price_cents * quantity) into v_items from checkout_cart;
  if v_items + v_fee <> p_expected_total_cents then
    raise exception 'cart changed: prices were updated'
      using errcode = 'P0001', hint = 'cart_changed';
  end if;

  -- Shops see only a first name or initial (Q17).
  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Customer') into v_label
    from public.profiles where id = (select auth.uid());

  insert into public.orders (customer_id, delivery_address, delivery_area, delivery_phone,
                             items_cents, delivery_fee_cents)
  values ((select auth.uid()), trim(p_delivery_address), trim(p_delivery_area),
          trim(p_delivery_phone), v_items, v_fee)
  returning id into v_order;

  for r in select shop_id, sum(price_cents * quantity)::integer as subtotal
             from checkout_cart group by shop_id loop
    with part as (
      insert into public.order_parts (order_id, shop_id, subtotal_cents, customer_label)
      values (v_order, r.shop_id, r.subtotal, v_label)
      returning id
    )
    insert into public.order_items (part_id, product_id, name, unit_price_cents, quantity)
    select part.id, c.product_id, c.name, c.price_cents, c.quantity
      from part, checkout_cart c where c.shop_id = r.shop_id;
  end loop;

  -- Last-unit rule: reserve stock now, before any charge. The conditional UPDATE is
  -- atomic per row, so when two customers race for the last unit exactly one wins;
  -- the other gets cart_changed and is never charged. Rows are locked in id order so
  -- two carts with the same items cannot deadlock.
  perform private.reserve_order_stock(v_order);
  return v_order;
end;
$$;

-- Retry (Q4): the payment function reserves again before showing the payment sheet.
create function public.reserve_stock_for_payment(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.reserve_order_stock(p_order);
end;
$$;
revoke all on function public.reserve_stock_for_payment(uuid) from public, anon, authenticated;
grant execute on function public.reserve_stock_for_payment(uuid) to service_role;

-- A failed payment releases its stock straight away.
create or replace function public.mark_order_payment_failed(p_payment_intent text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  update public.orders set status = 'payment_failed', updated_at = now()
   where stripe_payment_intent_id = p_payment_intent and status = 'pending_payment'
  returning id into v_order;
  if v_order is not null then
    perform private.release_order_stock(v_order);
  end if;
end;
$$;

-- Paid. If the reservation had already expired (the customer sat on the payment sheet
-- past 10 minutes), try to take the stock again; if it's gone, the customer was charged
-- for something nobody can supply, so the order is cancelled with a full refund.
create or replace function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent for update;
  if v_order.id is null then
    raise exception 'no order for payment intent %', p_payment_intent;
  end if;
  if v_order.status not in ('pending_payment', 'payment_failed', 'cancelled') or v_order.paid_at is not null then
    return;  -- already processed
  end if;
  if p_amount_cents <> v_order.total_cents then
    raise exception 'amount % does not match order total %', p_amount_cents, v_order.total_cents;
  end if;
  update public.orders set paid_at = now(), updated_at = now() where id = v_order.id;

  if v_order.status = 'cancelled' or not v_order.stock_reserved then
    begin
      if v_order.status = 'cancelled' then
        raise exception 'order was cancelled' using hint = 'cart_changed';
      end if;
      perform private.reserve_order_stock(v_order.id);
    exception when others then
      update public.orders set status = 'awaiting_shops' where id = v_order.id;  -- so cancel_order may refund
      perform private.cancel_order(v_order.id, 'items no longer available at payment');
      return;
    end;
  end if;

  update public.orders
     set status = 'awaiting_shops', shops_deadline = now() + interval '10 minutes', updated_at = now()
   where id = v_order.id;
end;
$$;

-- Unpaid orders: release stock 10 minutes after the last reservation.
create or replace function private.release_expired_reservations()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.orders
            where status in ('pending_payment', 'payment_failed') and stock_reserved
              and reserved_until < now()
            for update skip locked loop
    perform private.release_order_stock(r.id);
  end loop;
end;
$$;
revoke all on function private.release_expired_reservations() from public, anon, authenticated;
select cron.schedule('release-reservations', '* * * * *', 'select private.release_expired_reservations()');

-- Cancelling an unpaid order gives its stock back.
create or replace function public.cancel_my_order(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.require_role('customer');
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or v_order.customer_id <> (select auth.uid()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status in ('pending_payment', 'payment_failed') then
    perform private.release_order_stock(p_order);
    update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
  elsif v_order.status in ('awaiting_shops', 'awaiting_driver') then
    perform private.cancel_order(p_order, 'cancelled by customer');
  else
    raise exception 'a driver is already assigned; this order can no longer be cancelled' using errcode = 'P0001';
  end if;
end;
$$;
