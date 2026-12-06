import { useStripe } from '@stripe/stripe-react-native';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import type { CartLine } from '@/features/cart/cart';
import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';

import { type DeliveryInput, isCartChanged, toOrderItems } from './checkout';

export class CartChangedError extends Error {}

/** Creates a pending_payment order. The server re-prices the cart and rejects stale totals. */
export async function placeOrder(lines: CartLine[], delivery: DeliveryInput, totalCents: number) {
  const { data, error } = await supabase.rpc('create_order', {
    p_items: toOrderItems(lines),
    p_delivery_address: delivery.address.trim(),
    p_delivery_area: delivery.area.trim(),
    p_delivery_phone: delivery.phone.trim(),
    p_expected_total_cents: totalCents,
  });
  if (isCartChanged(error)) throw new CartChangedError(error!.message);
  if (error) throw error;
  return z.uuid().parse(data);
}

/**
 * Opens Stripe's PaymentSheet for an unpaid order. Resolves 'paid' when Stripe accepts
 * the card; the order itself only becomes paid when the webhook confirms it, so the
 * order screen watches the database rather than trusting this result.
 */
export function usePayOrder() {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  return async (orderId: string): Promise<'paid' | 'cancelled'> => {
    if (!env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY) throw new Error('Payments are not set up yet.');
    const { data, error } = await supabase.functions.invoke('create-payment-intent', {
      body: { order_id: orderId },
    });
    if (error) {
      // Show the function's own message (e.g. stock gone on retry) instead of a
      // generic "non-2xx" error.
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
      throw new Error(body?.error ?? error.message);
    }
    const { client_secret } = z.object({ client_secret: z.string() }).parse(data);
    const init = await initPaymentSheet({
      merchantDisplayName: 'InstaSupply',
      paymentIntentClientSecret: client_secret,
    });
    if (init.error) throw new Error(init.error.message);
    const result = await presentPaymentSheet();
    if (result.error) {
      if (result.error.code === 'Canceled') return 'cancelled';
      throw new Error(result.error.message);
    }
    return 'paid';
  };
}

const OrderSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  total_cents: z.number().int(),
  order_parts: z.array(
    z.object({ id: z.uuid(), status: z.string(), shops: z.object({ name: z.string() }) }),
  ),
});

/** The customer's view of one order. Polls until Realtime tracking lands (step 10). */
export function useOrder(orderId: string) {
  return useQuery({
    queryKey: ['order', orderId],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('id, status, total_cents, order_parts(id, status, shops(name))')
        .eq('id', orderId)
        .single();
      if (error) throw error;
      return OrderSchema.parse(data);
    },
  });
}
