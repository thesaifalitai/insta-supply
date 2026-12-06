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
