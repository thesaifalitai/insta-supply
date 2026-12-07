-- Profiles and roles.
--
-- Every signed-in person has exactly one role: customer, shop or driver.
-- The role lives in auth.users.raw_app_meta_data ("app_metadata"), which only the
-- service role can write, and is copied into public.profiles by a trigger. A user
-- can never choose or change their own role from the app.

create type public.app_role as enum ('customer', 'shop', 'driver');

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.app_role not null,
  full_name   text not null default '',
  phone       text,
  created_at  timestamptz not null default now()
);

comment on table public.profiles is
  'One row per user. role is set from app_metadata by handle_new_user() and cannot be changed by the user.';

alter table public.profiles enable row level security;

-- A user reads and edits only their own profile. Whether anyone else may see parts
-- of a profile (shops, drivers, customers) is added per decision in later migrations.
create policy "profiles: read own"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

create policy "profiles: update own"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Column-level guard: users may only update their name and phone, never role or id.
revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated, anon;
revoke all on public.profiles from anon;

-- Helper used by later RLS policies. SECURITY DEFINER so it can read profiles
-- without recursing through profiles' own RLS; it only ever returns the caller's role.
create function public.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid());
$$;

revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- Create the profile when an auth user is created, but only if app_metadata carries a
-- valid role. Users without one get no profile and therefore no access to app data.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested text := new.raw_app_meta_data ->> 'role';
begin
  if requested in ('customer', 'shop', 'driver') then
    insert into public.profiles (id, role, full_name)
    values (
      new.id,
      requested::public.app_role,
      coalesce(new.raw_user_meta_data ->> 'full_name', '')
    );
  end if;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
