// Shared server-side clients. Secrets come only from Supabase function secrets:
// STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set with `supabase secrets set`;
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
import Stripe from 'npm:stripe@23';
import { createClient } from 'npm:@supabase/supabase-js@2';

export const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { maxNetworkRetries: 2 });

/** Service-role client: bypasses RLS, so every caller must be checked before use. */
export const admin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
);

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
