-- Shops must not see an order until it is paid: an unpaid checkout may never become
-- an order (Q4). Tighten the shop policies on parts, items and pickup codes.
create function private.is_paid(p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders where id = p_order and paid_at is not null);
$$;
revoke all on function private.is_paid(uuid) from public, anon;
grant execute on function private.is_paid(uuid) to authenticated;

drop policy "parts: shop" on public.order_parts;
create policy "parts: shop" on public.order_parts for select to authenticated
  using (shop_id = private.my_shop_id() and private.is_paid(order_id));

drop policy "items: shop" on public.order_items;
create policy "items: shop" on public.order_items for select to authenticated
  using (exists (select 1 from public.order_parts p
                 where p.id = part_id and p.shop_id = private.my_shop_id() and private.is_paid(p.order_id)));

drop policy "codes: shop" on public.part_codes;
create policy "codes: shop" on public.part_codes for select to authenticated
  using (exists (select 1 from public.order_parts p
                 where p.id = part_id and p.shop_id = private.my_shop_id() and private.is_paid(p.order_id)));
