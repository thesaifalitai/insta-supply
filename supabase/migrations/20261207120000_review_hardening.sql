-- Fixes from a code review of 7 December 2026. No rule changes: each one makes the
-- database hold a rule from DECISIONS.md in a case it missed.

-- ── A missing number is not a matching number ──────────────────────────────────
-- "x <> null" is null, and "if null" does not run, so a null total or amount used to
-- skip the check. "is distinct from" treats null as different.

-- Price or stock changes: checkout stops unless the total the customer saw is the
-- total the server computes. Same function as before with that one comparison fixed.
create or replace function public.create_order(
  p_items jsonb,               -- [{"product_id": "...", "quantity": 2}, ...]
  p_delivery_address text,
  p_delivery_area text,
  p_delivery_phone text,
  p_expected_total_cents integer,
  p_delivery_notes text default '',
  p_address_label text default '',
  p_address_id uuid default null,
  p_save_address boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_order uuid;
  v_items integer;
  v_fee constant integer := 500;   -- flat $5.00 (Q5)
  v_label text;
  v_address text := trim(coalesce(p_delivery_address, ''));
  v_area text := trim(coalesce(p_delivery_area, ''));
  v_phone text := trim(coalesce(p_delivery_phone, ''));
  v_notes text := trim(coalesce(p_delivery_notes, ''));
  v_saved public.addresses;
  v_book integer;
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

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'cart is empty' using errcode = '22023';
  end if;

  if p_address_id is not null then
    select * into v_saved from public.addresses
     where id = p_address_id and customer_id = (select auth.uid());
    if not found then
      raise exception 'that saved address no longer exists: choose another one'
        using errcode = 'P0001', hint = 'address_missing';
    end if;
    v_address := v_saved.address;
    v_area := v_saved.area;
    v_notes := v_saved.notes;
    if v_phone = '' then
      v_phone := v_saved.phone;
    end if;
  end if;
  if v_address = '' or v_area = '' or v_phone = '' then
    raise exception 'address, area and phone are required' using errcode = '22023';
  end if;
  if length(v_address) > 200 or length(v_area) > 80 or length(v_phone) > 30
     or length(v_notes) > 300 or length(trim(coalesce(p_address_label, ''))) > 40 then
    raise exception 'a delivery detail is too long' using errcode = '22023';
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
  if v_items + v_fee is distinct from p_expected_total_cents then
    raise exception 'cart changed: prices were updated'
      using errcode = 'P0001', hint = 'cart_changed';
  end if;

  -- Shops see only a first name or initial (Q17).
  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Customer') into v_label
    from public.profiles where id = (select auth.uid());

  insert into public.orders (customer_id, delivery_address, delivery_area, delivery_phone,
                             delivery_notes, items_cents, delivery_fee_cents)
  values ((select auth.uid()), v_address, v_area, v_phone, v_notes, v_items, v_fee)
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

  -- The address book follows the order: it changes only when the order was created.
  if p_address_id is not null then
    update public.addresses set last_used_at = now() where id = v_saved.id;
  else
    -- Adds by one customer take turns on this lock (the table's trigger takes it too),
    -- so the count read here still holds when the row is added.
    perform pg_advisory_xact_lock(hashtext('addresses:' || (select auth.uid())::text));
    select count(*) into v_book from public.addresses where customer_id = (select auth.uid());
    if v_book = 0 then
      -- First address: saved as the default (decision 4).
      insert into public.addresses (customer_id, label, address, area, phone, notes, is_default, last_used_at)
      values ((select auth.uid()), coalesce(p_address_label, ''), v_address, v_area, v_phone, v_notes, true, now());
    elsif coalesce(p_save_address, false) and v_book < 5 then
      -- "Save this address" was left on: added to the book, the default stays where it is.
      insert into public.addresses (customer_id, label, address, area, phone, notes, is_default, last_used_at)
      values ((select auth.uid()), coalesce(p_address_label, ''), v_address, v_area, v_phone, v_notes, false, now());
    end if;
    -- With 5 saved already, the order goes through and nothing is saved.
  end if;

  return v_order;
end;
$$;

-- A payment whose amount is not the order total is never marked paid.
create or replace function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent for update;
  if v_order.id is null then
    -- Owner decision 3: record it for the operator, never fail the webhook.
    insert into public.payment_anomalies (payment_intent_id, amount_received_cents, reason)
    values (p_payment_intent, coalesce(p_amount_cents, 0), 'no order for this payment')
    on conflict (payment_intent_id, reason) do nothing;
    return;
  end if;
  if v_order.status not in ('pending_payment', 'payment_failed', 'cancelled') or v_order.paid_at is not null then
    return;  -- already processed
  end if;
  if p_amount_cents is distinct from v_order.total_cents then
    -- Owner decision 3: never mark it paid; the operator refunds it in Stripe.
    insert into public.payment_anomalies (payment_intent_id, order_id, amount_received_cents, order_total_cents, reason)
    values (p_payment_intent, v_order.id, coalesce(p_amount_cents, 0), v_order.total_cents, 'amount does not match order total')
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

-- ── No driver after 20 minutes ─────────────────────────────────────────────────
-- The timeout runs once a minute. In the gap after the deadline a driver could still
-- see and take the job, which would stop the cancel and refund. Now the deadline
-- itself closes the job, the same way a shop's answer is refused after its deadline.
create or replace function public.job_board()
returns table (order_id uuid, shop_names text[], shop_areas text[], stops integer,
               dropoff_area text, deadline timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role('driver');
  return query
    select o.id, array_agg(s.name order by s.name), array_agg(s.area order by s.name),
           count(*)::integer, o.delivery_area, o.driver_deadline
      from public.orders o
      join public.order_parts p on p.order_id = o.id and p.status = 'accepted'
      join public.shops s on s.id = p.shop_id
     where o.status = 'awaiting_driver' and o.driver_id is null
       and (o.driver_deadline is null or o.driver_deadline >= now())
     group by o.id
     order by o.driver_deadline;
end;
$$;

create or replace function public.claim_job(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('driver');
  -- Serialise claims by the same driver, so two taps on two jobs at once can't both win.
  perform pg_advisory_xact_lock(hashtext('claim:' || (select auth.uid())::text));
  if exists (select 1 from public.orders
             where driver_id = (select auth.uid()) and status in ('picking_up', 'out_for_delivery')) then
    raise exception 'finish your current order before taking another' using errcode = 'P0001';
  end if;
  update public.orders
     set driver_id = (select auth.uid()), status = 'picking_up', updated_at = now()
   where id = p_order and status = 'awaiting_driver' and driver_id is null
     and (driver_deadline is null or driver_deadline >= now());
  if not found then
    raise exception 'this job is no longer available' using errcode = 'P0001';
  end if;
end;
$$;

-- ── Giving stock back ──────────────────────────────────────────────────────────
-- Rows are updated in product id order, the same order reserve_order_stock uses, so
-- a release and a reservation that share products can never wait on each other.
create or replace function private.release_order_stock(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not (select stock_reserved from public.orders where id = p_order for update) then
    return;
  end if;
  for r in select i.product_id, sum(i.quantity)::integer as quantity
             from public.order_items i join public.order_parts p on p.id = i.part_id
            where p.order_id = p_order group by i.product_id order by i.product_id loop
    update public.products set stock = stock + r.quantity where id = r.product_id;
  end loop;
  update public.orders set stock_reserved = false, reserved_until = null where id = p_order;
end;
$$;

-- ── What a shop is owed ────────────────────────────────────────────────────────
-- The whole ledger added up in the database. The app used to add up the rows it had
-- loaded, which stops being the balance once a shop has more rows than one page.
-- It runs as the caller, so row level security limits it to the caller's own shop.
create function public.shop_balance()
returns bigint language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(amount_cents), 0)::bigint from public.ledger_entries;
$$;
revoke all on function public.shop_balance() from public, anon;
grant execute on function public.shop_balance() to authenticated;

notify pgrst, 'reload schema';
