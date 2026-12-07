-- The owner's decisions of 7 December 2026 on what a second code review found.
--  1. A shop accepts but marks items unavailable: the customer gets a push at once.
--  2. A driver drops out with items on board: the message says so, not "can't supply".
--  3. A refusal at the door still refunds the items the driver flagged wrong or damaged.
--  5. A driver never sees a shop that rejected or timed out on their order.
--  6. A payment that lands after the customer cancelled is refunded in full, keeps the
--     customer's own reason and sends one push.
-- (4, 7 and 8 are about what the app shows; nothing in the database changes for them.)

-- ── Which refunded items a push has already named ──────────────────────────────
-- A push describes one event, so it names only the items that event refunded. An item
-- a shop marked unavailable gets its push at once; if that shop's part is dropped later,
-- the second push must not count it again.
alter table public.order_items add column refund_notified boolean not null default false;

-- ── 1. Items a shop marks unavailable while accepting ──────────────────────────
-- Same function as before, plus the push.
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
      -- The customer is told at once which items this shop cannot supply and what comes
      -- back, in the same words as the banner on their order.
      if v_amount > 0 then
        insert into public.notifications (user_id, order_id, title, body)
        select v_order.customer_id, v_part.order_id,
               s.name || ' can''t supply part of your order',
               s.name || ' can''t supply '
                 || (select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.name)
                       from public.order_items i where i.part_id = p_part and i.id = any(p_unavailable))
                 || '. Refund: $' || to_char(v_amount / 100.0, 'FM999990.00') || '.'
          from public.shops s where s.id = v_part.shop_id;
        update public.order_items set refund_notified = true
         where part_id = p_part and id = any(p_unavailable);
      end if;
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

-- ── 2. What the push says when a part is dropped ───────────────────────────────
create or replace function private.notify_part_dropped()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_shop text;
  v_items text;
  v_cents integer;
  v_fee_back boolean;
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
    -- The fee comes back only when nothing in the order was delivered.
    select exists (select 1 from public.refunds r
                    where r.order_id = new.order_id and r.reason like 'delivery fee%' and r.status <> 'failed')
      into v_fee_back;
    insert into public.notifications (user_id, order_id, title, body)
    values (v_order.customer_id, new.order_id, 'Your driver dropped out',
            'The driver dropped out before delivering your items from ' || v_shop
            || '. Refund: $' || to_char(v_cents / 100.0, 'FM999990.00') || '.'
            || case when v_fee_back
                    then ' The $' || to_char(v_order.delivery_fee_cents / 100.0, 'FM999990.00')
                         || ' delivery fee is refunded as well.'
                    else '' end);
  else
    insert into public.notifications (user_id, order_id, title, body)
    values (v_order.customer_id, new.order_id,
            v_shop || ' can''t supply part of your order',
            coalesce(v_items, 'Your items') || ' · refund $' || to_char(v_cents / 100.0, 'FM999990.00'));
  end if;
  return new;
end;
$$;

-- ── 3. At the door ─────────────────────────────────────────────────────────────
-- Flags are handled in one place, for a delivery and for a refusal alike: a flagged
-- item is refunded; "wrong" is taken off what the shop is owed, "damaged" is not.
create function private.apply_door_flags(p_order uuid, p_flags jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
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
end;
$$;
revoke all on function private.apply_door_flags(uuid, jsonb) from public, anon, authenticated;

create or replace function public.complete_delivery(p_order uuid, p_flags jsonb default '[]')
returns void language plpgsql security definer set search_path = '' as $$
declare v_left integer;
begin
  perform private.driver_order(p_order);
  perform private.apply_door_flags(p_order, p_flags);

  update public.order_parts set status = 'delivered' where order_id = p_order and status = 'picked_up';
  -- If every collected item was flagged the customer received nothing: refund the fee too.
  select count(*) into v_left from public.order_items i
    join public.order_parts p on p.id = i.part_id
   where p.order_id = p_order and p.status = 'delivered' and not i.refunded;
  if v_left = 0 then
    perform private.refund_fee(p_order, 'nothing delivered');
  end if;
  update public.orders set status = 'delivered', delivered_at = now(), updated_at = now() where id = p_order;
end;
$$;

-- Customer absent or refuses after the 5-minute wait. Good items: no refund, shops stay
-- paid, the fee is kept. Items the driver flagged wrong or damaged are refunded as above.
-- If every collected item was flagged, there was nothing good to accept: the fee goes back.
drop function public.fail_delivery(uuid);
create function public.fail_delivery(p_order uuid, p_flags jsonb default '[]')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders := private.driver_order(p_order);
  v_left integer;
begin
  if v_order.door_arrived_at is null or now() < v_order.door_arrived_at + interval '5 minutes' then
    raise exception 'wait 5 minutes at the door first' using errcode = 'P0001';
  end if;
  perform private.apply_door_flags(p_order, p_flags);

  update public.order_parts set status = 'delivery_failed' where order_id = p_order and status = 'picked_up';
  select count(*) into v_left from public.order_items i
    join public.order_parts p on p.id = i.part_id
   where p.order_id = p_order and p.status = 'delivery_failed' and not i.refunded;
  if v_left = 0 then
    perform private.refund_fee(p_order, 'every item wrong or damaged at the door');
  end if;
  update public.orders set status = 'delivery_failed', updated_at = now() where id = p_order;
end;
$$;
revoke all on function public.fail_delivery(uuid, jsonb) from public, anon;
grant execute on function public.fail_delivery(uuid, jsonb) to authenticated;

-- ── 5. A driver sees only the shops they collect from ──────────────────────────
-- A part whose shop rejected it or never answered is not on the driver's route: its
-- row, its items and that shop's address are hidden from the driver.
create function private.part_on_route(p_part uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.order_parts p
                  where p.id = p_part and p.status not in ('rejected', 'timed_out'));
$$;
revoke all on function private.part_on_route(uuid) from public, anon;
grant execute on function private.part_on_route(uuid) to authenticated;

drop policy "parts: active driver" on public.order_parts;
create policy "parts: active driver" on public.order_parts for select to authenticated
  using (status not in ('rejected', 'timed_out') and private.is_active_driver(order_id));

drop policy "items: active driver" on public.order_items;
create policy "items: active driver" on public.order_items for select to authenticated
  using (private.part_on_route(part_id) and private.is_active_driver(private.part_order(part_id)));

drop policy "shop_locations: active driver" on public.shop_locations;
create policy "shop_locations: active driver" on public.shop_locations for select to authenticated
  using (exists (
    select 1 from public.order_parts p
    where p.shop_id = shop_locations.shop_id and p.status not in ('rejected', 'timed_out')
      and private.is_active_driver(p.order_id)
  ));

-- ── 6. A payment that lands after the customer cancelled ───────────────────────
-- Same function as before, with its own branch for an order the customer cancelled.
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

  if v_order.status = 'cancelled' then
    -- The customer cancelled while this payment was going through. Everything goes
    -- back, the reason stays theirs ("You cancelled the order"), and one push says so.
    update public.order_parts set status = 'cancelled'
     where order_id = v_order.id and status in ('pending', 'accepted');
    perform private.refund_part_items(p.id, 'unavailable', 'paid after the customer cancelled')
       from public.order_parts p where p.order_id = v_order.id;
    perform private.refund_fee(v_order.id, 'paid after the customer cancelled');
    insert into public.notifications (user_id, order_id, title, body)
    values (v_order.customer_id, v_order.id, 'Order cancelled',
            'You cancelled this order, so your payment of $' || to_char(v_order.total_cents / 100.0, 'FM999990.00')
            || ' (including the $' || to_char(v_order.delivery_fee_cents / 100.0, 'FM999990.00')
            || ' delivery fee) is being refunded.');
    return;
  end if;

  if not v_order.stock_reserved then
    begin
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

notify pgrst, 'reload schema';
