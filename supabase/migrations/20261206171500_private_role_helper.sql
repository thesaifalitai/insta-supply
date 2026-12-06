-- Move the role helper out of the API-exposed public schema. RLS policies can call
-- private.my_role(), but it is no longer reachable as /rest/v1/rpc/my_role.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create function private.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid());
$$;

revoke all on function private.my_role() from public, anon;
grant execute on function private.my_role() to authenticated;

drop function public.my_role();
