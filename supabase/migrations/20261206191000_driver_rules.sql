-- Driver rules (DECISIONS.md): one active order per driver, a 5-attempt limit on
-- pickup codes, and what happens when a driver drops out mid-route (Q15).

-- ── One active order per driver ────────────────────────────────────────────────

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
   where id = p_order and status = 'awaiting_driver' and driver_id is null;
  if not found then
    raise exception 'this job is no longer available' using errcode = 'P0001';
  end if;
end;
$$;

-- ── Pickup code: 5 attempts per part ───────────────────────────────────────────

-- Returns true on a correct code, false on a wrong one. The 5th wrong code fails the
-- pickup (its items are refunded) so a handover can't be brute-forced. Returning
-- instead of raising keeps the attempt count, which a raise would roll back.
create or replace function public.confirm_pickup(p_part uuid, p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_part public.order_parts := private.driver_part(p_part);
  v_amount integer;
  v_max constant integer := 5;
begin
  if not exists (select 1 from public.part_codes where part_id = p_part and pickup_code = p_code) then
    update public.order_parts set code_attempts = code_attempts + 1 where id = p_part
    returning code_attempts into v_part.code_attempts;
    if v_part.code_attempts >= v_max then
      update public.order_parts set status = 'pickup_failed' where id = p_part;
      perform private.refund_part_items(p_part, 'unavailable', 'pickup code failed 5 times');
      perform private.after_pickup(v_part.order_id);
    end if;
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

-- ── Driver drops out mid-route (Q15) ───────────────────────────────────────────

-- Items already collected go to needs_recovery and are refunded; the shop keeps its
-- handover credit. Parts not yet collected go back on the job board with a fresh
-- 20-minute deadline; if nobody claims them, the Q13 timer cancels and refunds them,
-- and the delivery fee too, since nothing was delivered. If nothing is left to
-- collect, the order is cancelled now.
create function public.drop_job(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  r record;
begin
  perform private.require_role('driver');
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or v_order.driver_id is distinct from (select auth.uid())
     or v_order.status not in ('picking_up', 'out_for_delivery') then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  for r in select id from public.order_parts where order_id = p_order and status = 'picked_up' loop
    update public.order_parts set status = 'needs_recovery' where id = r.id;
    perform private.refund_part_items(r.id, 'missing', 'driver dropped out; items need recovery');
  end loop;

  if exists (select 1 from public.order_parts where order_id = p_order and status = 'accepted') then
    update public.order_parts set arrived_at = null where order_id = p_order and status = 'accepted';
    update public.orders
       set status = 'awaiting_driver', driver_id = null, door_arrived_at = null,
           driver_deadline = now() + interval '20 minutes', updated_at = now()
     where id = p_order;
  else
    perform private.cancel_order(p_order, 'driver dropped out, nothing left to collect');
  end if;
end;
$$;

revoke all on function public.drop_job(uuid) from public, anon;
grant execute on function public.drop_job(uuid) to authenticated;
