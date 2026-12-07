-- The owner's answers to the five review questions (DECISIONS.md, "After review").

-- Decision 3: payments that cannot be applied, kept for the operator to refund in Stripe.
create table public.payment_anomalies (
  id                     bigint generated always as identity primary key,
  payment_intent_id      text not null,
  order_id               uuid references public.orders (id),
  amount_received_cents  integer not null,
  order_total_cents      integer,
  reason                 text not null,
  resolved_at            timestamptz,
  created_at             timestamptz not null default now(),
  unique (payment_intent_id, reason)
);
alter table public.payment_anomalies enable row level security;  -- no policies: operator only
revoke all on public.payment_anomalies from anon, authenticated;

-- Decision 4: why an order was cancelled, shown on the order screen.
alter table public.orders add column cancel_reason text;

-- Push: "Order cancelled", the reason and the exact refund (fee included when refunded).
create function private.notify_order_cancelled(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_refund integer;
  v_fee boolean;
begin
  select * into v_order from public.orders where id = p_order;
  select coalesce(sum(amount_cents), 0), bool_or(reason like 'delivery fee%')
    into v_refund, v_fee
    from public.refunds where order_id = p_order and status <> 'failed';
  insert into public.notifications (user_id, order_id, title, body)
  values (v_order.customer_id, p_order, 'Order cancelled',
          coalesce(v_order.cancel_reason, 'Your order was cancelled') || '. '
          || case when v_order.paid_at is null then 'You were not charged.'
                  else 'Refund: $' || to_char(v_refund / 100.0, 'FM999990.00')
                       || case when coalesce(v_fee, false)
                               then ' (includes the $' || to_char(v_order.delivery_fee_cents / 100.0, 'FM999990.00') || ' delivery fee).'
                               else '.' end
             end);
end;
$$;
revoke all on function private.notify_order_cancelled(uuid) from public, anon, authenticated;

create or replace function private.cancel_order(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order for update;
  -- Owner decision 2: a paid order cancelled before handover puts back the stock of
  -- items still waiting at a shop (pending or accepted parts, not marked unavailable).
  -- Only when the stock was really taken: a late payment that found no stock never
  -- took any. Rejected, timed-out, unavailable or collected items are never restocked.
  if v_order.paid_at is not null and v_order.stock_reserved then
    for r in select i.product_id, sum(i.quantity)::integer as quantity
               from public.order_items i join public.order_parts p on p.id = i.part_id
              where p.order_id = p_order and p.status in ('pending', 'accepted') and not i.refunded
              group by i.product_id order by i.product_id loop
      update public.products set stock = stock + r.quantity where id = r.product_id;
    end loop;
    update public.orders set stock_reserved = false where id = p_order;
  end if;
  for r in select id from public.order_parts
           where order_id = p_order and status in ('pending', 'accepted') loop
    update public.order_parts set status = 'cancelled' where id = r.id;
  end loop;
  for r in select id from public.order_parts where order_id = p_order loop
    perform private.refund_part_items(r.id, 'unavailable', p_reason);
  end loop;
  perform private.refund_fee(p_order, p_reason);
  update public.orders
     set status = 'cancelled', updated_at = now(),
         cancel_reason = case p_reason
           when 'cancelled by customer' then 'You cancelled the order'
           when 'no driver available' then 'No driver took the order within 20 minutes'
           when 'items no longer available at payment' then 'Your payment arrived after the 10-minute hold and the items were gone'
           when 'driver dropped out, nothing left to collect' then 'Your driver dropped out and nothing was left to collect'
           when 'nothing could be collected' then 'The driver could not collect any of your items'
           when 'no shop accepted' then 'None of the shops could supply your order'
           else p_reason end
   where id = p_order;
  -- Owner decision 4: every cancellation not caused by the shops gets a push and a
  -- banner with the reason and the refund. Shop failures already sent one per shop.
  if p_reason <> 'no shop accepted' then
    perform private.notify_order_cancelled(p_order);
  end if;
end;
$$;

-- Cancelled parts now get the order-level message above instead of "<shop> can't supply".
drop trigger part_dropped_push on public.order_parts;
create constraint trigger part_dropped_push
  after update of status on public.order_parts
  deferrable initially deferred
  for each row
  when (new.status in ('rejected', 'timed_out', 'pickup_failed', 'needs_recovery')
        and old.status is distinct from new.status)
  execute function private.notify_part_dropped();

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
    update public.orders set status = 'cancelled', cancel_reason = 'You cancelled the order', updated_at = now()
     where id = p_order;
    perform private.notify_order_cancelled(p_order);
  elsif v_order.status in ('awaiting_shops', 'awaiting_driver') then
    perform private.cancel_order(p_order, 'cancelled by customer');
  else
    raise exception 'a driver is already assigned; this order can no longer be cancelled' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent for update;
  if v_order.id is null then
    -- Owner decision 3: record it for the operator, never fail the webhook.
    insert into public.payment_anomalies (payment_intent_id, amount_received_cents, reason)
    values (p_payment_intent, p_amount_cents, 'no order for this payment')
    on conflict (payment_intent_id, reason) do nothing;
    return;
  end if;
  if v_order.status not in ('pending_payment', 'payment_failed', 'cancelled') or v_order.paid_at is not null then
    return;  -- already processed
  end if;
  if p_amount_cents <> v_order.total_cents then
    -- Owner decision 3: never mark it paid; the operator refunds it in Stripe.
    insert into public.payment_anomalies (payment_intent_id, order_id, amount_received_cents, order_total_cents, reason)
    values (p_payment_intent, v_order.id, p_amount_cents, v_order.total_cents, 'amount does not match order total')
    on conflict (payment_intent_id, reason) do nothing;
    return;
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

-- Decision 5: one unpaid order per customer.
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

  -- Owner decision 5: one unpaid order at a time. The lock stops two checkouts from
  -- the same customer racing past the check together.
  perform pg_advisory_xact_lock(hashtext('unpaid-order:' || (select auth.uid())::text));
  if exists (select 1 from public.orders
              where customer_id = (select auth.uid()) and status in ('pending_payment', 'payment_failed')) then
    raise exception 'you already have an unpaid order: pay for it or cancel it first'
      using errcode = 'P0001', hint = 'unpaid_order';
  end if;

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
