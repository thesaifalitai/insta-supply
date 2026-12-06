-- Account creation (DECISIONS.md): anyone may sign up in the app, and is always a
-- customer. Shops and drivers are created only by the platform operator, who sets
-- app_metadata.role with the service role (seed or Supabase dashboard).
--
-- A public sign-up cannot set app_metadata: the Auth API only accepts user_metadata
-- from clients, so any "role" a client sends lands in user_metadata and is ignored.
-- This trigger runs before the insert and fills in role = customer when none was set
-- server-side; the existing handle_new_user() trigger then creates the profile.

create function private.default_role_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'role', '') not in ('customer', 'shop', 'driver') then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || '{"role":"customer"}';
  end if;
  return new;
end;
$$;
revoke all on function private.default_role_customer() from public, anon, authenticated;

create trigger before_auth_user_created
  before insert on auth.users
  for each row execute function private.default_role_customer();
