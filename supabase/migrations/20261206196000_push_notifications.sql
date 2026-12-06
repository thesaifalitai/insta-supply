-- Push notifications (Q21): when a shop's part won't arrive, the customer gets a push
-- naming the shop, the items and the refund. Notifications are queued here by a
-- trigger and sent by the send-push Edge Function through Expo's push service.

create table public.push_tokens (
  token       text primary key check (token like 'ExponentPushToken[%' or token like 'ExpoPushToken[%'),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  updated_at  timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  order_id    uuid references public.orders (id),
  title       text not null,
  body        text not null,
  sent_at     timestamptz,
  attempts    integer not null default 0,
  created_at  timestamptz not null default now()
);
create index notifications_unsent_idx on public.notifications (created_at) where sent_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
create policy "notifications: own" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

-- The app registers its device token after sign-in. A token moves to whoever signed
-- in last on that device, so a shared phone never gets someone else's pushes.
create function public.register_push_token(p_token text)
returns void language sql security definer set search_path = '' as $$
  insert into public.push_tokens (token, user_id) values (p_token, (select auth.uid()))
  on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
$$;
create function public.unregister_push_token(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = (select auth.uid());
$$;
revoke all on function public.register_push_token(text), public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text), public.unregister_push_token(text) to authenticated;

-- Queue a push when a part moves to a dropped status. Runs after the refund rows are
-- written in the same transaction, so the amount in the message is the real one.
create function private.notify_part_dropped()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_shop text;
  v_items text;
  v_cents integer;
begin
  select o.customer_id into v_customer from public.orders o where o.id = new.order_id;
  select s.name into v_shop from public.shops s where s.id = new.shop_id;
  select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.name),
         coalesce(sum(i.unit_price_cents * i.quantity), 0)
    into v_items, v_cents
    from public.order_items i where i.part_id = new.id and i.refunded;
  insert into public.notifications (user_id, order_id, title, body)
  values (v_customer, new.order_id,
          v_shop || ' can''t supply part of your order',
          coalesce(v_items, 'Your items') || ' · refund $' || to_char(v_cents / 100.0, 'FM999990.00'));
  return new;
end;
$$;
revoke all on function private.notify_part_dropped() from public, anon, authenticated;

-- Deferred to the end of the transaction so the refunded flags are already set.
create constraint trigger part_dropped_push
  after update of status on public.order_parts
  deferrable initially deferred
  for each row
  when (new.status in ('rejected', 'timed_out', 'pickup_failed', 'cancelled', 'needs_recovery')
        and old.status is distinct from new.status)
  execute function private.notify_part_dropped();

-- Lease unsent notifications for send-push (same pattern as refunds).
create function public.lease_notifications(p_limit integer default 50)
returns table (id bigint, title text, body text, order_id uuid, tokens text[])
language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notifications n
     where n.sent_at is null and n.attempts < 5
       and (n.attempts = 0 or n.created_at < now() - interval '1 minute')
     order by n.id limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1
      from picked where n.id = picked.id
    returning n.id, n.title, n.body, n.order_id, n.user_id
  )
  select b.id, b.title, b.body, b.order_id,
         coalesce(array_agg(t.token) filter (where t.token is not null), '{}')
    from bumped b left join public.push_tokens t on t.user_id = b.user_id
   group by b.id, b.title, b.body, b.order_id;
$$;
create function public.mark_notifications_sent(p_ids bigint[])
returns void language sql security definer set search_path = '' as $$
  update public.notifications set sent_at = now() where id = any(p_ids);
$$;
create function public.forget_push_tokens(p_tokens text[])
returns void language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = any(p_tokens);
$$;
revoke all on function public.lease_notifications(integer), public.mark_notifications_sent(bigint[]),
  public.forget_push_tokens(text[]) from public, anon, authenticated;
grant execute on function public.lease_notifications(integer), public.mark_notifications_sent(bigint[]),
  public.forget_push_tokens(text[]) to service_role;

select cron.schedule(
  'send-push',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://wnwtxngqzxouookcfvgd.supabase.co/functions/v1/send-push',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{}'::jsonb
     ) $$
);
