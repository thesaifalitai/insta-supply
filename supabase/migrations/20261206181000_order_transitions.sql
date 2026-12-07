-- Order state transitions. Each function is the only way to make its move: it checks
-- the caller's role, that the row is theirs, and that the current status allows it.
-- Rule references (Qn) point to DECISIONS.md.

create extension if not exists pg_cron;

-- ── Shop answers (Q2, Q3, Q7) ──────────────────────────────────────────────────

create function public.shop_respond(p_part uuid, p_accept boolean, p_unavailable uuid[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_part public.order_parts;
  v_order public.orders;
  v_amount integer;
  v_left integer;
  v_bytes bytea;
begin
  perform private.require_role('shop');
  select * into v_part from public.order_parts where id = p_part for update;
  if v_part.id is null or v_part.shop_id is distinct from private.my_shop_id() then
    raise exception 'part not found' using errcode = 'P0002';
  end if;
  select * into v_order from public.orders where id = v_part.order_id for update;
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

-- ── Customer cancels (Q10) ─────────────────────────────────────────────────────

create function public.cancel_my_order(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.require_role('customer');
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or v_order.customer_id <> (select auth.uid()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status in ('pending_payment', 'payment_failed') then
    -- Never charged, so nothing to refund.
    update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
  elsif v_order.status in ('awaiting_shops', 'awaiting_driver') then
    perform private.cancel_order(p_order, 'cancelled by customer');
  else
    raise exception 'a driver is already assigned; this order can no longer be cancelled' using errcode = 'P0001';
  end if;
end;
$$;

-- ── Job board and claim (Q12, Q18) ─────────────────────────────────────────────

-- What a driver sees before accepting: shop names and areas, number of stops,
-- drop-off area. No addresses, items or customer details.
create function public.job_board()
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
     group by o.id
     order by o.driver_deadline;
end;
$$;

-- First driver to claim wins: the conditional UPDATE is atomic, so two drivers
-- racing for the same job cannot both get it.
create function public.claim_job(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('driver');
  update public.orders
     set driver_id = (select auth.uid()), status = 'picking_up', updated_at = now()
   where id = p_order and status = 'awaiting_driver' and driver_id is null;
  if not found then
    raise exception 'this job is no longer available' using errcode = 'P0001';
  end if;
end;
$$;

-- ── Pickup (Q6, Q7, Q14) ───────────────────────────────────────────────────────

create function private.driver_part(p_part uuid) returns public.order_parts
language plpgsql security definer set search_path = '' as $$
declare v_part public.order_parts;
begin
  perform private.require_role('driver');
  select * into v_part from public.order_parts where id = p_part for update;
  if v_part.id is null or not private.is_active_driver(v_part.order_id) then
    raise exception 'part not found' using errcode = 'P0002';
  end if;
  if v_part.status <> 'accepted' then
    raise exception 'this pickup is already finished' using errcode = 'P0001';
  end if;
  return v_part;
end;
$$;
revoke all on function private.driver_part(uuid) from public, anon, authenticated;

-- Starts the 5-minute wait at the shop.
create function public.arrive_at_shop(p_part uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.driver_part(p_part);
  update public.order_parts set arrived_at = coalesce(arrived_at, now()) where id = p_part;
end;
$$;

-- Handover: the driver types the code shown on the shop's screen. On success the
-- shop is credited for what it handed over (append-only ledger). Returns false on a
-- wrong code instead of raising, because raising would roll back the attempt count.
create function public.confirm_pickup(p_part uuid, p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_part public.order_parts := private.driver_part(p_part);
  v_amount integer;
begin
  if not exists (select 1 from public.part_codes where part_id = p_part and pickup_code = p_code) then
    update public.order_parts set code_attempts = code_attempts + 1 where id = p_part;
    return false;
  end if;
  update public.order_parts set status = 'picked_up', picked_up_at = now() where id = p_part;
  select sum(unit_price_cents * quantity) into v_amount
    from public.order_items where part_id = p_part and not refunded;
  insert into public.ledger_entries (shop_id, part_id, kind, amount_cents)
  values (v_part.shop_id, p_part, 'handover_credit', v_amount);
  perform private.after_pickup(v_part.order_id);
  return true;
end;
$$;

-- After waiting 5 minutes the driver may give up on this shop; its part is refunded.
create function public.fail_pickup(p_part uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_part public.order_parts := private.driver_part(p_part);
begin
  if v_part.arrived_at is null or now() < v_part.arrived_at + interval '5 minutes' then
    raise exception 'wait 5 minutes at the shop first' using errcode = 'P0001';
  end if;
  update public.order_parts set status = 'pickup_failed' where id = p_part;
  perform private.refund_part_items(p_part, 'unavailable', 'shop could not hand over');
  perform private.after_pickup(v_part.order_id);
end;
$$;

-- ── Delivery (Q8, Q16) ─────────────────────────────────────────────────────────

create function private.driver_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.require_role('driver');
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or v_order.driver_id is distinct from (select auth.uid()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'out_for_delivery' then
    raise exception 'this order is not out for delivery' using errcode = 'P0001';
  end if;
  return v_order;
end;
$$;
revoke all on function private.driver_order(uuid) from public, anon, authenticated;

-- Starts the 5-minute wait at the customer's door.
create function public.arrive_at_door(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.driver_order(p_order);
  update public.orders set door_arrived_at = coalesce(door_arrived_at, now()), updated_at = now()
   where id = p_order;
end;
$$;

-- Hand over to the customer. p_flags lists items the driver flagged at the door:
-- [{"item_id": "...", "flag": "wrong" | "damaged"}]. Flagged items are refunded.
-- Wrong items were the shop's mistake and are debited from the shop; damage in
-- transit is not (Q8).
create function public.complete_delivery(p_order uuid, p_flags jsonb default '[]')
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_amount integer;
begin
  perform private.driver_order(p_order);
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

-- Customer absent or refused good items after the 5-minute wait: no refund, shops
-- stay paid (Q16).
create function public.fail_delivery(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders := private.driver_order(p_order);
begin
  if v_order.door_arrived_at is null or now() < v_order.door_arrived_at + interval '5 minutes' then
    raise exception 'wait 5 minutes at the door first' using errcode = 'P0001';
  end if;
  update public.order_parts set status = 'delivery_failed' where order_id = p_order and status = 'picked_up';
  update public.orders set status = 'delivery_failed', updated_at = now() where id = p_order;
end;
$$;

-- ── Timers (Q9, Q13) ───────────────────────────────────────────────────────────

-- Runs every minute from pg_cron. Each order is handled in its own locked step so a
-- slow one cannot block the rest, and a shop answering at the same moment is safe:
-- both paths lock the order row first.
create function private.run_timeouts()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- Q9: a shop that hasn't answered in 10 minutes times out; its part is refunded.
  for r in select id from public.orders
           where status = 'awaiting_shops' and shops_deadline < now()
           for update skip locked loop
    update public.order_parts set status = 'timed_out', responded_at = now()
     where order_id = r.id and status = 'pending';
    perform private.refund_part_items(p.id, 'unavailable', 'shop did not answer')
       from public.order_parts p where p.order_id = r.id and p.status = 'timed_out';
    perform private.after_shop_answer(r.id);
  end loop;

  -- Q13: no driver within 20 minutes: cancel with a full refund.
  for r in select id from public.orders
           where status = 'awaiting_driver' and driver_deadline < now()
           for update skip locked loop
    perform private.cancel_order(r.id, 'no driver available');
  end loop;
end;
$$;
revoke all on function private.run_timeouts() from public, anon, authenticated;

select cron.schedule('order-timeouts', '* * * * *', 'select private.run_timeouts()');

-- ── Who may call what ──────────────────────────────────────────────────────────

revoke all on function public.shop_respond(uuid, boolean, uuid[]), public.cancel_my_order(uuid),
  public.job_board(), public.claim_job(uuid), public.arrive_at_shop(uuid),
  public.confirm_pickup(uuid, text), public.fail_pickup(uuid), public.arrive_at_door(uuid),
  public.complete_delivery(uuid, jsonb), public.fail_delivery(uuid)
  from public, anon;
grant execute on function public.shop_respond(uuid, boolean, uuid[]), public.cancel_my_order(uuid),
  public.job_board(), public.claim_job(uuid), public.arrive_at_shop(uuid),
  public.confirm_pickup(uuid, text), public.fail_pickup(uuid), public.arrive_at_door(uuid),
  public.complete_delivery(uuid, jsonb), public.fail_delivery(uuid)
  to authenticated;
