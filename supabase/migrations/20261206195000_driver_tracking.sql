-- Live driver location (Q19): the customer sees the driver's first name and position
-- from assignment until delivery, and nothing before or after.

create table public.driver_locations (
  driver_id   uuid primary key references public.profiles (id) on delete cascade,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  updated_at  timestamptz not null default now()
);
alter table public.driver_locations enable row level security;
-- No direct access at all: writes and reads go through the two functions below.
revoke all on public.driver_locations from anon, authenticated;

-- The driver's app calls this every few seconds, only while working an order.
create function public.update_my_location(p_lat double precision, p_lng double precision)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('driver');
  if not exists (select 1 from public.orders where driver_id = (select auth.uid())
                 and status in ('picking_up', 'out_for_delivery')) then
    return;  -- not on a job: location is not recorded
  end if;
  insert into public.driver_locations (driver_id, lat, lng, updated_at)
  values ((select auth.uid()), p_lat, p_lng, now())
  on conflict (driver_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
end;
$$;

-- The customer's view of their driver, only while the order is being worked.
create function public.my_order_driver(p_order uuid)
returns table (first_name text, lat double precision, lng double precision, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Your driver'),
         l.lat, l.lng, l.updated_at
    from public.orders o
    join public.profiles p on p.id = o.driver_id
    left join public.driver_locations l on l.driver_id = o.driver_id
   where o.id = p_order and o.customer_id = (select auth.uid())
     and o.status in ('picking_up', 'out_for_delivery');
$$;

revoke all on function public.update_my_location(double precision, double precision),
  public.my_order_driver(uuid) from public, anon;
grant execute on function public.update_my_location(double precision, double precision),
  public.my_order_driver(uuid) to authenticated;
