-- Shops and their products.
--
-- Visibility (DECISIONS.md, "Who sees what"):
--   * Every signed-in user can see shop names and areas and the product catalog.
--   * A shop's street address and coordinates live in shop_locations, readable by the
--     shop itself; drivers get access only while assigned to an order (added with the
--     order model). Customers never read it directly.
--   * A shop can change price, stock and availability of its own products only.

create table public.shops (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null unique references public.profiles (id) on delete restrict,
  name       text not null,
  area       text not null,
  created_at timestamptz not null default now()
);

create table public.shop_locations (
  shop_id  uuid primary key references public.shops (id) on delete cascade,
  address  text not null,
  lat      double precision not null,
  lng      double precision not null
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete restrict,
  name        text not null,
  -- Money is always integer cents (USD) to avoid floating-point rounding.
  price_cents integer not null check (price_cents > 0),
  stock       integer not null check (stock >= 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create index products_shop_id_idx on public.products (shop_id);

alter table public.shops enable row level security;
alter table public.shop_locations enable row level security;
alter table public.products enable row level security;

revoke all on public.shops, public.shop_locations, public.products from anon;

-- Shops: names and areas are visible to every signed-in user.
create policy "shops: read for signed-in users"
  on public.shops for select to authenticated
  using (true);

-- Shop locations: only the owning shop for now.
create policy "shop_locations: read own"
  on public.shop_locations for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())));

-- Products: catalog is visible to every signed-in user; a shop also sees its inactive items.
create policy "products: read active, or own"
  on public.products for select to authenticated
  using (
    active
    or shop_id in (select id from public.shops where owner_id = (select auth.uid()))
  );

create policy "products: shop updates own"
  on public.products for update to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())))
  with check (shop_id in (select id from public.shops where owner_id = (select auth.uid())));

revoke insert, update, delete on public.shops, public.shop_locations, public.products from authenticated;
grant update (price_cents, stock, active) on public.products to authenticated;
