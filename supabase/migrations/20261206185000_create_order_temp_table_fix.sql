-- create_order: avoid a temp-table name clash when called twice in one transaction.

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

  -- Stock is not reserved or decremented here yet: what happens when two customers
  -- pay for the last unit is an open decision (see README, "Unfinished").
  return v_order;
end;
$$;
