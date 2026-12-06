-- Orders, one part per shop, items, refunds and the shop ledger.
--
-- Clients never write these tables directly. Every change goes through a
-- SECURITY DEFINER function below that checks who is calling and whether the move is
-- allowed from the current status. Rules quoted as (Qn) refer to DECISIONS.md.
--
-- Money: integer US cents. The customer is charged once, in full, at payment (Q1);
-- anything dropped later is refunded by queueing a row in public.refunds, which the
-- process-refunds Edge Function sends to Stripe.

-- ── Types ──────────────────────────────────────────────────────────────────────

create type public.order_status as enum (
  'pending_payment',   -- created at checkout, not paid yet (Q4)
  'payment_failed',    -- Stripe reported failure; customer may retry with a new order
  'awaiting_shops',    -- paid; each shop has 10 minutes to answer (Q9)
  'awaiting_driver',   -- every shop answered, at least one accepted; on the job board (Q12)
  'picking_up',        -- a driver claimed it and is collecting from shops
  'out_for_delivery',  -- every accepted part is collected or failed; heading to the customer
  'delivered',         -- handed to the customer
  'delivery_failed',   -- customer absent or refused good items (Q16)
  'cancelled'          -- nothing will be delivered; refunds queued
);

create type public.part_status as enum (
  'pending',           -- waiting for the shop to answer
  'accepted',          -- shop will supply it (possibly with some items unavailable, Q3)
  'rejected',          -- shop said no (Q2)
  'timed_out',         -- shop did not answer in 10 minutes (Q9)
  'cancelled',         -- order cancelled before pickup
  'picked_up',         -- handed to the driver with the 4-digit code (Q7)
  'pickup_failed',     -- not ready / refused after the 5-minute wait (Q14)
  'delivered',
  'delivery_failed',
  'needs_recovery'     -- collected by a driver who then dropped out (Q15)
);

create type public.item_flag as enum ('unavailable', 'wrong', 'damaged', 'missing');

-- ── Tables ─────────────────────────────────────────────────────────────────────

create table public.orders (
  id                   uuid primary key default gen_random_uuid(),
  customer_id          uuid not null references public.profiles (id),
  status               public.order_status not null default 'pending_payment',
  delivery_address     text not null,
  delivery_area        text not null,      -- neighbourhood shown to drivers before they accept (Q18)
  delivery_phone       text not null,
  items_cents          integer not null check (items_cents > 0),
  delivery_fee_cents   integer not null check (delivery_fee_cents >= 0),
  total_cents          integer generated always as (items_cents + delivery_fee_cents) stored,
  stripe_payment_intent_id text unique,
  driver_id            uuid references public.profiles (id),
  shops_deadline       timestamptz,        -- paid_at + 10 min (Q9)
  driver_deadline      timestamptz,        -- when the job board wait ends (Q13)
  door_arrived_at      timestamptz,        -- starts the 5-minute wait at the door (Q16)
  paid_at              timestamptz,
  delivered_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index orders_customer_idx on public.orders (customer_id);
create index orders_driver_idx on public.orders (driver_id);
create index orders_status_idx on public.orders (status);

create table public.order_parts (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders (id) on delete cascade,
  shop_id         uuid not null references public.shops (id),
  status          public.part_status not null default 'pending',
  subtotal_cents  integer not null check (subtotal_cents > 0),
  customer_label  text not null,          -- first name or initial only (Q17)
  responded_at    timestamptz,
  arrived_at      timestamptz,            -- driver at the shop; starts the 5-minute wait (Q14)
  picked_up_at    timestamptz,
  code_attempts   integer not null default 0,
  unique (order_id, shop_id)
);

create index order_parts_shop_idx on public.order_parts (shop_id);

-- Kept apart so RLS can show it to the shop and to nobody else (Q7).
create table public.part_codes (
  part_id      uuid primary key references public.order_parts (id) on delete cascade,
  pickup_code  text not null check (pickup_code ~ '^[0-9]{4}$')
);

create table public.order_items (
  id                uuid primary key default gen_random_uuid(),
  part_id           uuid not null references public.order_parts (id) on delete cascade,
  product_id        uuid not null references public.products (id),
  name              text not null,        -- snapshot at checkout
  unit_price_cents  integer not null check (unit_price_cents > 0),
  quantity          integer not null check (quantity > 0),
  flag              public.item_flag,     -- why the customer did not get it, if they didn't
  refunded          boolean not null default false
);

create index order_items_part_idx on public.order_items (part_id);

create type public.refund_status as enum ('pending', 'succeeded', 'failed');

create table public.refunds (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders (id),
  amount_cents     integer not null check (amount_cents > 0),
  reason           text not null,
  status           public.refund_status not null default 'pending',
  stripe_refund_id text,
  last_error       text,
  attempts         integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index refunds_order_idx on public.refunds (order_id);
create index refunds_pending_idx on public.refunds (status) where status <> 'succeeded';

create type public.ledger_kind as enum ('handover_credit', 'wrong_item_debit', 'missing_item_debit');

-- What each shop is owed (Q6–Q8). Append-only: rows are never updated or deleted.
create table public.ledger_entries (
  id            bigint generated always as identity primary key,
  shop_id       uuid not null references public.shops (id),
  part_id       uuid not null references public.order_parts (id),
  item_id       uuid references public.order_items (id),
  kind          public.ledger_kind not null,
  amount_cents  integer not null check (amount_cents <> 0),
  created_at    timestamptz not null default now(),
  -- At most one credit per part and one debit per item, so retries cannot double-count.
  unique (part_id, kind, item_id)
);

create unique index ledger_one_credit_per_part
  on public.ledger_entries (part_id) where kind = 'handover_credit';

create index ledger_shop_idx on public.ledger_entries (shop_id);

create function private.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end;
$$;

create trigger ledger_append_only
  before update or delete on public.ledger_entries
  for each row execute function private.forbid_change();

-- ── Row Level Security (Q17–Q19) ───────────────────────────────────────────────

alter table public.orders enable row level security;
alter table public.order_parts enable row level security;
alter table public.part_codes enable row level security;
alter table public.order_items enable row level security;
alter table public.refunds enable row level security;
alter table public.ledger_entries enable row level security;

revoke all on public.orders, public.order_parts, public.part_codes, public.order_items,
  public.refunds, public.ledger_entries from anon, authenticated;
grant select on public.orders, public.order_parts, public.part_codes, public.order_items,
  public.refunds, public.ledger_entries to authenticated;

create function private.my_shop_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.shops where owner_id = (select auth.uid());
$$;

-- The order a driver is actively working (claimed, not yet finished).
create function private.is_active_driver(p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order and o.driver_id = (select auth.uid())
      and o.status in ('picking_up', 'out_for_delivery')
  );
$$;

create function private.is_my_order(p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.id = p_order and o.customer_id = (select auth.uid()));
$$;

create function private.part_order(p_part uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select order_id from public.order_parts where id = p_part;
$$;

revoke all on function private.my_shop_id(), private.is_active_driver(uuid),
  private.is_my_order(uuid), private.part_order(uuid) from public, anon;
grant execute on function private.my_shop_id(), private.is_active_driver(uuid),
  private.is_my_order(uuid), private.part_order(uuid) to authenticated;

-- Orders: the customer sees their own. The driver sees the full order, including the
-- address and phone, only while actively working it. Shops never read orders.
create policy "orders: customer reads own" on public.orders for select to authenticated
  using (customer_id = (select auth.uid()));
create policy "orders: active driver reads" on public.orders for select to authenticated
  using (driver_id = (select auth.uid()) and status in ('picking_up', 'out_for_delivery'));

-- Parts: the customer (own order), the shop (own part), the active driver.
create policy "parts: customer" on public.order_parts for select to authenticated
  using (private.is_my_order(order_id));
create policy "parts: shop" on public.order_parts for select to authenticated
  using (shop_id = private.my_shop_id());
create policy "parts: active driver" on public.order_parts for select to authenticated
  using (private.is_active_driver(order_id));

-- Pickup code: the shop only.
create policy "codes: shop" on public.part_codes for select to authenticated
  using (exists (select 1 from public.order_parts p where p.id = part_id and p.shop_id = private.my_shop_id()));

-- Items follow their part.
create policy "items: customer" on public.order_items for select to authenticated
  using (private.is_my_order(private.part_order(part_id)));
create policy "items: shop" on public.order_items for select to authenticated
  using (exists (select 1 from public.order_parts p where p.id = part_id and p.shop_id = private.my_shop_id()));
create policy "items: active driver" on public.order_items for select to authenticated
  using (private.is_active_driver(private.part_order(part_id)));

-- Refunds: the customer of the order.
create policy "refunds: customer" on public.refunds for select to authenticated
  using (private.is_my_order(order_id));

-- Ledger: each shop sees only its own entries.
create policy "ledger: shop" on public.ledger_entries for select to authenticated
  using (shop_id = private.my_shop_id());

-- Shop addresses: the active driver may read the shops on their current order.
create policy "shop_locations: active driver" on public.shop_locations for select to authenticated
  using (exists (
    select 1 from public.order_parts p
    where p.shop_id = shop_locations.shop_id and private.is_active_driver(p.order_id)
  ));

-- ── Internal helpers (not callable by clients) ─────────────────────────────────

create function private.touch(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.orders set updated_at = now() where id = p_order;
$$;

-- Queue a refund. Never lets total refunds exceed what was charged.
create function private.queue_refund(p_order uuid, p_amount integer, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_total integer;
  v_refunded integer;
begin
  if p_amount <= 0 then return; end if;
  select total_cents into v_total from public.orders where id = p_order for update;
  select coalesce(sum(amount_cents), 0) into v_refunded
    from public.refunds where order_id = p_order and status <> 'failed';
  if v_refunded + p_amount > v_total then
    raise exception 'refund of % would exceed amount charged on order %', p_amount, p_order;
  end if;
  insert into public.refunds (order_id, amount_cents, reason) values (p_order, p_amount, p_reason);
end;
$$;

-- Refund every not-yet-refunded item in a part and flag them. Returns the amount.
create function private.refund_part_items(p_part uuid, p_flag public.item_flag, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_order uuid := private.part_order(p_part);
  v_amount integer;
begin
  select coalesce(sum(unit_price_cents * quantity), 0) into v_amount
    from public.order_items where part_id = p_part and not refunded;
  update public.order_items
     set refunded = true, flag = coalesce(flag, p_flag)
   where part_id = p_part and not refunded;
  perform private.queue_refund(v_order, v_amount, p_reason);
  return v_amount;
end;
$$;

-- Refund the delivery fee when the customer ends up receiving nothing (Q5, and the
-- brief's rule that nobody pays for something they do not receive).
create function private.refund_fee(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee integer;
begin
  select delivery_fee_cents into v_fee from public.orders where id = p_order;
  if not exists (select 1 from public.refunds where order_id = p_order and reason like 'delivery fee%') then
    perform private.queue_refund(p_order, v_fee, 'delivery fee: ' || p_reason);
  end if;
end;
$$;

-- Cancel an order: refund every item not yet refunded, plus the fee.
create function private.cancel_order(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.order_parts
           where order_id = p_order and status in ('pending', 'accepted') loop
    update public.order_parts set status = 'cancelled' where id = r.id;
  end loop;
  for r in select id from public.order_parts where order_id = p_order loop
    perform private.refund_part_items(r.id, 'unavailable', p_reason);
  end loop;
  perform private.refund_fee(p_order, p_reason);
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
end;
$$;

-- After a shop answers or times out: once every shop has answered, either put the
-- order on the job board or, if nobody accepted, cancel it with a full refund (Q2, Q5).
create function private.after_shop_answer(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.order_parts where order_id = p_order and status = 'pending') then
    perform private.touch(p_order);
    return;
  end if;
  if exists (select 1 from public.order_parts where order_id = p_order and status = 'accepted') then
    update public.orders
       set status = 'awaiting_driver', driver_deadline = now() + interval '20 minutes', updated_at = now()
     where id = p_order and status = 'awaiting_shops';
  else
    perform private.cancel_order(p_order, 'no shop accepted');
  end if;
end;
$$;

-- After a pickup succeeds or fails: once every accepted part is resolved, the driver
-- may head to the customer; if nothing was collected, the order is cancelled.
create function private.after_pickup(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.order_parts where order_id = p_order and status = 'accepted') then
    perform private.touch(p_order);
    return;
  end if;
  if exists (select 1 from public.order_parts where order_id = p_order and status = 'picked_up') then
    update public.orders set status = 'out_for_delivery', updated_at = now()
     where id = p_order and status = 'picking_up';
  else
    perform private.cancel_order(p_order, 'nothing could be collected');
  end if;
end;
$$;

revoke all on function private.touch(uuid), private.queue_refund(uuid, integer, text),
  private.refund_part_items(uuid, public.item_flag, text), private.refund_fee(uuid, text),
  private.cancel_order(uuid, text), private.after_shop_answer(uuid), private.after_pickup(uuid),
  private.forbid_change()
  from public, anon, authenticated;

create function private.require_role(p_role public.app_role) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select role from public.profiles where id = (select auth.uid())) is distinct from p_role then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.require_role(public.app_role) from public, anon;
grant execute on function private.require_role(public.app_role) to authenticated;
