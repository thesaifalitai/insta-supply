-- Shops can't read orders, so give each part its own creation time for sorting.
alter table public.order_parts add column created_at timestamptz not null default now();
