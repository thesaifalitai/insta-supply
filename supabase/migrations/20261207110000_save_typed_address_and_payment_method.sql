-- Owner decisions of 7 December 2026, second round.
--
-- A. An address typed at checkout by a customer who already has saved addresses:
--    - under 5 saved: it is added to their address book when the order is created, if they
--      left "Save this address" on. Their default stays where it is. Switched off, the
--      address is used for that order only.
--    - at 5 saved: the order still goes through, for that order only. Nothing is saved.
-- B. The order page shows how an order was paid: the card brand and last 4 digits, or the
--    payment method's type. Those three small facts are all that is kept, written by the
--    Stripe webhook when the payment succeeds. Never a full card number.

-- ── A. Checkout ────────────────────────────────────────────────────────────────
-- One more parameter, with a default, so an app build from before this change keeps
-- working: it sends no p_save_address, and a typed address is then not added to a book
-- that already has addresses. Everything else in the function is as it was.
drop function public.create_order(jsonb, text, text, text, integer, text, text, uuid);

create function public.create_order(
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

revoke all on function public.create_order(jsonb, text, text, text, integer, text, text, uuid, boolean) from public, anon;
grant execute on function public.create_order(jsonb, text, text, text, integer, text, text, uuid, boolean) to authenticated;

-- ── B. How an order was paid ───────────────────────────────────────────────────
-- Its own table, not columns on orders: a driver can read the order they are delivering,
-- and must not learn anything about the customer's card from it.
create table public.order_payment_methods (
  order_id     uuid primary key references public.orders (id) on delete cascade,
  -- Stripe's name for the method: card, link, us_bank_account…
  method_type  text not null check (method_type ~ '^[a-z][a-z0-9_]{0,39}$' and method_type !~ '[0-9]{5}'),
  -- Stripe's name for the card brand: visa, mastercard, amex… Letters only.
  card_brand   text check (card_brand ~ '^[a-z_]{1,30}$'),
  -- Exactly four digits. A full card number cannot fit in any column of this table.
  card_last4   text check (card_last4 ~ '^[0-9]{4}$'),
  recorded_at  timestamptz not null default now()
);
alter table public.order_payment_methods enable row level security;
revoke all on public.order_payment_methods from anon, authenticated;
grant select on public.order_payment_methods to authenticated;
create policy "payment method: customer of the order" on public.order_payment_methods
  for select to authenticated using (private.is_my_order(order_id));

-- Called by the Stripe webhook after it has marked the order paid. Anything that is not
-- a plain method name, brand name or four digits is dropped rather than stored.
create function public.record_payment_method(
  p_payment_intent text,
  p_type text,
  p_card_brand text default null,
  p_card_last4 text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_type text := lower(trim(coalesce(p_type, '')));
  v_brand text := lower(trim(coalesce(p_card_brand, '')));
  v_last4 text := trim(coalesce(p_card_last4, ''));
begin
  if v_type !~ '^[a-z][a-z0-9_]{0,39}$' or v_type ~ '[0-9]{5}' then
    return;
  end if;
  insert into public.order_payment_methods (order_id, method_type, card_brand, card_last4)
  select o.id, v_type,
         case when v_brand ~ '^[a-z_]{1,30}$' then v_brand end,
         case when v_last4 ~ '^[0-9]{4}$' then v_last4 end
    from public.orders o
   where o.stripe_payment_intent_id = p_payment_intent and o.paid_at is not null
  on conflict (order_id) do update
    set method_type = excluded.method_type, card_brand = excluded.card_brand,
        card_last4 = excluded.card_last4, recorded_at = now();
end;
$$;
revoke all on function public.record_payment_method(text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_payment_method(text, text, text, text) to service_role;

notify pgrst, 'reload schema';
