-- Checkout and payment state (Q1, Q4, Q11).
--
-- 1. The app calls create_order() with the cart and the total it showed the customer.
--    The server re-prices everything from live data and refuses if anything changed.
-- 2. The create-payment-intent Edge Function charges the server-computed total.
-- 3. Only the Stripe webhook (service role) can mark an order paid or failed.

-- ── create_order (customer) ────────────────────────────────────────────────────

create function public.create_order(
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

  -- Live lines: merge duplicates, join current product data.
  create temp table cart on commit drop as
    select c.product_id, sum(c.quantity)::integer as quantity, p.shop_id, p.name,
           p.price_cents, p.stock, p.active
      from jsonb_to_recordset(p_items) as c(product_id uuid, quantity integer)
      left join public.products p on p.id = c.product_id
     group by c.product_id, p.shop_id, p.name, p.price_cents, p.stock, p.active;

  if exists (select 1 from cart where quantity is null or quantity <= 0) then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;
  -- Q11: anything unavailable, out of stock or re-priced stops checkout.
  if exists (select 1 from cart where shop_id is null or not active or stock < quantity) then
    raise exception 'cart changed: an item is no longer available in that quantity'
      using errcode = 'P0001', hint = 'cart_changed';
  end if;
  select sum(price_cents * quantity) into v_items from cart;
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
             from cart group by shop_id loop
    with part as (
      insert into public.order_parts (order_id, shop_id, subtotal_cents, customer_label)
      values (v_order, r.shop_id, r.subtotal, v_label)
      returning id
    )
    insert into public.order_items (part_id, product_id, name, unit_price_cents, quantity)
    select part.id, c.product_id, c.name, c.price_cents, c.quantity
      from part, cart c where c.shop_id = r.shop_id;
  end loop;

  -- Stock is not reserved or decremented here yet: what happens when two customers
  -- pay for the last unit is an open decision (see README, "Unfinished").
  return v_order;
end;
$$;

-- ── Payment state (service role only: the Edge Functions) ──────────────────────

create function public.set_order_payment_intent(p_order uuid, p_payment_intent text)
returns void language sql security definer set search_path = '' as $$
  update public.orders set stripe_payment_intent_id = p_payment_intent, updated_at = now()
   where id = p_order and status in ('pending_payment', 'payment_failed');
$$;

-- Called by the webhook on payment_intent.succeeded. Idempotent: Stripe may deliver
-- the same event more than once. Starts the 10-minute shop timer (Q9).
create function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent for update;
  if v_order.id is null then
    raise exception 'no order for payment intent %', p_payment_intent;
  end if;
  if v_order.status not in ('pending_payment', 'payment_failed') then
    return;  -- already processed
  end if;
  if p_amount_cents <> v_order.total_cents then
    raise exception 'amount % does not match order total %', p_amount_cents, v_order.total_cents;
  end if;
  update public.orders
     set status = 'awaiting_shops', paid_at = now(),
         shops_deadline = now() + interval '10 minutes', updated_at = now()
   where id = v_order.id;
end;
$$;

-- payment_intent.payment_failed: the customer can retry with the same order (Q4).
create function public.mark_order_payment_failed(p_payment_intent text)
returns void language sql security definer set search_path = '' as $$
  update public.orders set status = 'payment_failed', updated_at = now()
   where stripe_payment_intent_id = p_payment_intent and status = 'pending_payment';
$$;

-- Lease up to p_limit refunds for the process-refunds function. A leased row is not
-- handed out again for 60 seconds, so two runs never work on the same refund; Stripe's
-- idempotency key (the refund id) is the second guard against a double refund.
create function public.lease_refunds(p_limit integer default 20)
returns table (id uuid, amount_cents integer, attempts integer, stripe_payment_intent_id text)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id from public.refunds r
     where r.status = 'pending' and (r.attempts = 0 or r.updated_at < now() - interval '60 seconds')
     order by r.created_at
     limit p_limit
     for update skip locked
  )
  update public.refunds r
     set attempts = r.attempts + 1, updated_at = now()
    from picked, public.orders o
   where r.id = picked.id and o.id = r.order_id
  returning r.id, r.amount_cents, r.attempts, o.stripe_payment_intent_id;
$$;

revoke all on function public.set_order_payment_intent(uuid, text), public.mark_order_paid(text, integer),
  public.mark_order_payment_failed(text), public.lease_refunds(integer)
  from public, anon, authenticated;
grant execute on function public.set_order_payment_intent(uuid, text), public.mark_order_paid(text, integer),
  public.mark_order_payment_failed(text), public.lease_refunds(integer)
  to service_role;

revoke all on function public.create_order(jsonb, text, text, text, integer) from public, anon;
grant execute on function public.create_order(jsonb, text, text, text, integer) to authenticated;
