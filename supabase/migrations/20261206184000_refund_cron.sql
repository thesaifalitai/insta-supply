-- Every minute, ask the process-refunds Edge Function to send queued refunds to Stripe.
-- The function needs no token (it only processes refunds the database queued), so no
-- secret is stored here. The URL is the project's public functions endpoint.
create extension if not exists pg_net;

select cron.schedule(
  'process-refunds',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://wnwtxngqzxouookcfvgd.supabase.co/functions/v1/process-refunds',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{}'::jsonb
     ) $$
);
