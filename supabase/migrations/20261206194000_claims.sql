-- Claims (DECISIONS.md): within 24 hours of delivery the customer can report items
-- that were missing or wrong. The shop reviews each claim: confirming it, or not
-- answering within 24 hours, refunds the customer and debits the shop's ledger; a
-- dispute marks the claim needs_review for the platform operator (Supabase dashboard).

create type public.claim_kind as enum ('missing', 'wrong');
create type public.claim_status as enum ('open', 'confirmed', 'auto_confirmed', 'needs_review');

create table public.claims (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id),
  part_id      uuid not null references public.order_parts (id),
  item_id      uuid not null unique references public.order_items (id),  -- one claim per item
  kind         public.claim_kind not null,
  note         text check (length(note) <= 500),
  status       public.claim_status not null default 'open',
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
create index claims_part_idx on public.claims (part_id);
create index claims_open_idx on public.claims (created_at) where status = 'open';

alter table public.claims enable row level security;
revoke all on public.claims from anon, authenticated;
grant select on public.claims to authenticated;

create policy "claims: customer" on public.claims for select to authenticated
  using (private.is_my_order(order_id));
create policy "claims: shop" on public.claims for select to authenticated
  using (exists (select 1 from public.order_parts p
                 where p.id = part_id and p.shop_id = private.my_shop_id()));

-- Refund the item and debit the shop. Shared by confirm and the 24-hour timeout.
create function private.settle_claim(p_claim uuid, p_status public.claim_status)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.claims;
  i public.order_items;
  v_shop uuid;
  v_cents integer;
begin
  select * into c from public.claims where id = p_claim for update;
  if c.status <> 'open' then return; end if;
  select * into i from public.order_items where id = c.item_id for update;
  select shop_id into v_shop from public.order_parts where id = c.part_id;
  v_cents := i.unit_price_cents * i.quantity;

  update public.claims set status = p_status, resolved_at = now() where id = p_claim;
  if not i.refunded then
    update public.order_items set refunded = true, flag = c.kind::text::public.item_flag where id = i.id;
    perform private.queue_refund(c.order_id, v_cents, 'claim: item ' || c.kind);
  end if;
  insert into public.ledger_entries (shop_id, part_id, item_id, kind, amount_cents)
  values (v_shop, c.part_id, i.id,
          case c.kind when 'missing' then 'missing_item_debit'::public.ledger_kind
                      else 'wrong_item_debit'::public.ledger_kind end,
          -v_cents)
  on conflict do nothing;
end;
$$;
revoke all on function private.settle_claim(uuid, public.claim_status) from public, anon, authenticated;

create function public.create_claim(p_item uuid, p_kind public.claim_kind, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_part public.order_parts;
  v_order public.orders;
  v_item public.order_items;
  v_id uuid;
begin
  perform private.require_role('customer');
  select * into v_item from public.order_items where id = p_item;
  select * into v_part from public.order_parts where id = v_item.part_id;
  select * into v_order from public.orders where id = v_part.order_id;
  if v_order.id is null or v_order.customer_id <> (select auth.uid()) then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
  if v_part.status <> 'delivered' or v_item.refunded then
    raise exception 'this item can''t be claimed' using errcode = 'P0001';
  end if;
  if now() > v_order.delivered_at + interval '24 hours' then
    raise exception 'claims close 24 hours after delivery' using errcode = 'P0001';
  end if;
  insert into public.claims (order_id, part_id, item_id, kind, note)
  values (v_order.id, v_part.id, p_item, p_kind, nullif(trim(p_note), ''))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'this item already has a claim' using errcode = 'P0001';
end;
$$;

create function public.respond_claim(p_claim uuid, p_confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.claims;
begin
  perform private.require_role('shop');
  select * into c from public.claims where id = p_claim for update;
  if c.id is null or not exists (select 1 from public.order_parts
                                 where id = c.part_id and shop_id = private.my_shop_id()) then
    raise exception 'claim not found' using errcode = 'P0002';
  end if;
  if c.status <> 'open' then
    raise exception 'this claim is already settled' using errcode = 'P0001';
  end if;
  if p_confirm then
    perform private.settle_claim(p_claim, 'confirmed');
  else
    update public.claims set status = 'needs_review', resolved_at = now() where id = p_claim;
  end if;
end;
$$;

-- No answer from the shop within 24 hours counts as confirmed.
create function private.auto_confirm_claims()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.claims where status = 'open' and created_at < now() - interval '24 hours'
           for update skip locked loop
    perform private.settle_claim(r.id, 'auto_confirmed');
  end loop;
end;
$$;
revoke all on function private.auto_confirm_claims() from public, anon, authenticated;
select cron.schedule('auto-confirm-claims', '*/5 * * * *', 'select private.auto_confirm_claims()');

revoke all on function public.create_claim(uuid, public.claim_kind, text), public.respond_claim(uuid, boolean)
  from public, anon;
grant execute on function public.create_claim(uuid, public.claim_kind, text), public.respond_claim(uuid, boolean)
  to authenticated;
