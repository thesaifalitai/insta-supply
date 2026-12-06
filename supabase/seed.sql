-- Test logins for the build test: 2 customers, 3 shops, 2 drivers.
-- Every account uses the test-only password below. These are seed values for a
-- test-mode project, not real credentials.
--   password: InstaTest!2026
-- Safe to run more than once.

do $$
declare
  u record;
  pw text := extensions.crypt('InstaTest!2026', extensions.gen_salt('bf'));
begin
  for u in
    select * from (values
      ('00000000-0000-4000-a000-000000000c01'::uuid, 'customer1@instasupply.test', 'customer', 'Casey Customer'),
      ('00000000-0000-4000-a000-000000000c02'::uuid, 'customer2@instasupply.test', 'customer', 'Chris Customer'),
      ('00000000-0000-4000-a000-000000000501'::uuid, 'grocer@instasupply.test',    'shop',     'Green Grocer'),
      ('00000000-0000-4000-a000-000000000502'::uuid, 'pharmacy@instasupply.test',  'shop',     'Corner Pharmacy'),
      ('00000000-0000-4000-a000-000000000503'::uuid, 'petshop@instasupply.test',   'shop',     'Paws Pet Shop'),
      ('00000000-0000-4000-a000-000000000d01'::uuid, 'driver1@instasupply.test',   'driver',   'Dana Driver'),
      ('00000000-0000-4000-a000-000000000d02'::uuid, 'driver2@instasupply.test',   'driver',   'Drew Driver')
    ) as t(id, email, role, full_name)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
      u.email, pw, now(),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role),
      jsonb_build_object('full_name', u.full_name),
      now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;

    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      u.id::text, u.id,
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
      'email', now(), now(), now()
    ) on conflict (provider_id, provider) do nothing;
  end loop;
end $$;

-- Shops (one per shop login) and their products.
insert into public.shops (id, owner_id, name, area) values
  ('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000501', 'Green Grocer',    'Kensington'),
  ('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000502', 'Corner Pharmacy', 'Queen West'),
  ('10000000-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000503', 'Paws Pet Shop',   'Little Italy')
on conflict (id) do nothing;

insert into public.shop_locations (shop_id, address, lat, lng) values
  ('10000000-0000-4000-a000-000000000001', '210 Augusta Ave',  43.6545, -79.4005),
  ('10000000-0000-4000-a000-000000000002', '590 Queen St W',   43.6475, -79.4040),
  ('10000000-0000-4000-a000-000000000003', '620 College St',   43.6555, -79.4140)
on conflict (shop_id) do nothing;

insert into public.products (id, shop_id, name, price_cents, stock) values
  ('20000000-0000-4000-a000-000000000101', '10000000-0000-4000-a000-000000000001', 'Bananas (1 lb)',        79, 100),
  ('20000000-0000-4000-a000-000000000102', '10000000-0000-4000-a000-000000000001', 'Avocados (2)',         399,  40),
  ('20000000-0000-4000-a000-000000000103', '10000000-0000-4000-a000-000000000001', 'Sourdough loaf',       549,  15),
  ('20000000-0000-4000-a000-000000000104', '10000000-0000-4000-a000-000000000001', 'Free-range eggs (12)', 649,  30),
  ('20000000-0000-4000-a000-000000000201', '10000000-0000-4000-a000-000000000002', 'Pain relief (24)',     899,  50),
  ('20000000-0000-4000-a000-000000000202', '10000000-0000-4000-a000-000000000002', 'Bandages (30)',        499,  60),
  ('20000000-0000-4000-a000-000000000203', '10000000-0000-4000-a000-000000000002', 'Hand sanitiser',       349,  80),
  ('20000000-0000-4000-a000-000000000204', '10000000-0000-4000-a000-000000000002', 'Vitamin D (90)',      1299,  25),
  ('20000000-0000-4000-a000-000000000301', '10000000-0000-4000-a000-000000000003', 'Dog food (2 kg)',     2499,  20),
  ('20000000-0000-4000-a000-000000000302', '10000000-0000-4000-a000-000000000003', 'Cat litter (5 kg)',   1599,  20),
  ('20000000-0000-4000-a000-000000000303', '10000000-0000-4000-a000-000000000003', 'Chew toy',             699,  35),
  ('20000000-0000-4000-a000-000000000304', '10000000-0000-4000-a000-000000000003', 'Fish flakes',          549,  30)
on conflict (id) do nothing;
