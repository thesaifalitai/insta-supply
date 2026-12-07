-- Saved delivery addresses (owner decisions of 7 December 2026).
--  1. Required: address, neighbourhood, phone. Optional: label (default "Home") and delivery notes.
--  2. Only the owning customer reads or changes a saved address. Shops and drivers never do.
--     A driver sees an order's address, notes and phone only while the job is theirs.
--  3. The phone is stored on the saved address and copied onto the order, where it may differ.
--  4. A customer with no saved address: the address typed at checkout is saved as their default.
--  6. An order keeps its own copy of address, notes and phone, and that copy never changes.
--  7. At most 5 saved addresses per customer.
-- (5 is about which address checkout pre-selects; that is decided in the app from these rows.)

create table public.addresses (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  label         text not null default 'Home' check (length(label) between 1 and 40),
  address       text not null check (length(address) between 1 and 200),
  area          text not null check (length(area) between 1 and 80),
  phone         text not null check (length(phone) between 1 and 30),
  notes         text not null default '' check (length(notes) <= 300),
  is_default    boolean not null default false,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now()
);
create index addresses_customer_idx on public.addresses (customer_id);
-- One default per customer at most. None is allowed (for example after deleting it).
create unique index addresses_one_default_idx on public.addresses (customer_id) where is_default;

-- Tidy every write, hold the limit of 5, and keep a single default.
create function private.address_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.label   := coalesce(nullif(trim(new.label), ''), 'Home');
  new.address := trim(new.address);
  new.area    := trim(new.area);
  new.phone   := trim(new.phone);
  new.notes   := trim(coalesce(new.notes, ''));

  if tg_op = 'INSERT' then
    -- Two adds by the same customer take turns here, so the count below cannot be raced past.
    perform pg_advisory_xact_lock(hashtext('addresses:' || new.customer_id::text));
    if (select count(*) from public.addresses where customer_id = new.customer_id) >= 5 then
      raise exception 'you can save up to 5 addresses: delete one to add another'
        using errcode = 'P0001', hint = 'address_limit';
    end if;
  else
    new.customer_id := old.customer_id;
    new.created_at  := old.created_at;
  end if;

  if new.is_default and (tg_op = 'INSERT' or not old.is_default) then
    update public.addresses set is_default = false
     where customer_id = new.customer_id and is_default and id <> new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.address_before_write() from public, anon, authenticated;

create trigger addresses_before_write
  before insert or update on public.addresses
  for each row execute function private.address_before_write();

-- Owner-only access. The customer writes these rows directly, so row level security is
-- the rule itself here: there is no function in between.
alter table public.addresses enable row level security;
revoke all on public.addresses from anon, authenticated;
grant select, delete on public.addresses to authenticated;
-- customer_id and last_used_at are not writable: the first is always the signed-in
-- user, the second is set only when an order is placed with the address.
grant insert (label, address, area, phone, notes, is_default) on public.addresses to authenticated;
grant update (label, address, area, phone, notes, is_default) on public.addresses to authenticated;

create policy "addresses: owner reads" on public.addresses for select to authenticated
  using (customer_id = (select auth.uid()));
create policy "addresses: customer adds own" on public.addresses for insert to authenticated
  with check (customer_id = (select auth.uid()) and (select private.my_role()) = 'customer');
create policy "addresses: owner edits" on public.addresses for update to authenticated
  using (customer_id = (select auth.uid()))
  with check (customer_id = (select auth.uid()));
create policy "addresses: owner deletes" on public.addresses for delete to authenticated
  using (customer_id = (select auth.uid()));

-- ── The order's own copy ───────────────────────────────────────────────────────
-- Orders never point at a saved address. They hold the text itself, so editing or
-- deleting a saved address cannot reach an order, past or active.
alter table public.orders
  add column delivery_notes text not null default '' check (length(delivery_notes) <= 300);

create function private.keep_delivery_snapshot()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.delivery_address is distinct from old.delivery_address
     or new.delivery_area is distinct from old.delivery_area
     or new.delivery_phone is distinct from old.delivery_phone
     or new.delivery_notes is distinct from old.delivery_notes then
    raise exception 'the delivery details of an order cannot change after it is placed'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.keep_delivery_snapshot() from public, anon, authenticated;

create trigger orders_delivery_snapshot
  before update on public.orders
  for each row execute function private.keep_delivery_snapshot();

-- ── Checkout ───────────────────────────────────────────────────────────────────
-- Same checks as before, plus the delivery choice. The three new parameters have
-- defaults, so an app build from before this change keeps working.
--   p_address_id given: deliver to that saved address of the caller. Address,
--     neighbourhood and notes come from the saved row; the phone is the one sent
--     (decision 3), or the saved one when none is sent.
--   p_address_id null: deliver to the typed address. When the customer has no saved
--     address yet, it is saved as their default (decision 4).
drop function public.create_order(jsonb, text, text, text, integer);

create function public.create_order(
  p_items jsonb,               -- [{"product_id": "...", "quantity": 2}, ...]
  p_delivery_address text,
  p_delivery_area text,
  p_delivery_phone text,
  p_expected_total_cents integer,
  p_delivery_notes text default '',
  p_address_label text default '',
  p_address_id uuid default null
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
  if v_items + v_fee <> p_expected_total_cents then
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
  elsif not exists (select 1 from public.addresses where customer_id = (select auth.uid())) then
    insert into public.addresses (customer_id, label, address, area, phone, notes, is_default, last_used_at)
    values ((select auth.uid()), coalesce(p_address_label, ''), v_address, v_area, v_phone, v_notes, true, now());
  end if;

  return v_order;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text, integer, text, text, uuid) from public, anon;
grant execute on function public.create_order(jsonb, text, text, text, integer, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
