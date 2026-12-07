import { useStripe } from '@stripe/stripe-react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { isAddressMissing } from '@/features/addresses/addresses';
import type { CartLine } from '@/features/cart/cart';
import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';

import {
  type DeliveryChoice,
  isCartChanged,
  isUnpaidOrder,
  toDeliveryArgs,
  toOrderItems,
} from './checkout';

export class CartChangedError extends Error {}
export class UnpaidOrderError extends Error {}
export class AddressMissingError extends Error {}

/** Creates a pending_payment order. The server re-prices the cart and rejects stale totals. */
export async function placeOrder(lines: CartLine[], delivery: DeliveryChoice, totalCents: number) {
  const { data, error } = await supabase.rpc('create_order', {
    p_items: toOrderItems(lines),
    ...toDeliveryArgs(delivery),
    p_expected_total_cents: totalCents,
  });
  if (isCartChanged(error)) throw new CartChangedError(error!.message);
  if (isUnpaidOrder(error)) throw new UnpaidOrderError(error!.message);
  if (isAddressMissing(error)) throw new AddressMissingError(error!.message);
  if (error) throw error;
  return z.uuid().parse(data);
}

/** create-payment-intent answers this code when the order's payment already succeeded at Stripe. */
const PAYMENT_CONFIRMING = 'payment_confirming';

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
      // An earlier attempt already went through and is waiting for its confirmation:
      // the same state as a card Stripe has just accepted.
      if (body?.code === PAYMENT_CONFIRMING) return 'paid';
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

const PaymentMethodSchema = z.object({
  method_type: z.string(),
  card_brand: z.string().nullable(),
  card_last4: z.string().nullable(),
});

const OrderSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  total_cents: z.number().int(),
  delivery_fee_cents: z.number().int(),
  delivered_at: z.string().nullable(),
  paid_at: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  created_at: z.string(),
  delivery_address: z.string(),
  delivery_area: z.string(),
  delivery_phone: z.string(),
  delivery_notes: z.string(),
  // One row at most, written by the Stripe webhook. Read as an object or a list,
  // whichever the API returns for a one-to-one table.
  order_payment_methods: z
    .union([PaymentMethodSchema, z.array(PaymentMethodSchema)])
    .nullable()
    .transform((value) => (Array.isArray(value) ? (value[0] ?? null) : value)),
  order_parts: z.array(
    z.object({
      id: z.uuid(),
      status: z.string(),
      arrived_at: z.string().nullable(),
      shops: z.object({ name: z.string() }),
      order_items: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          quantity: z.number().int(),
          unit_price_cents: z.number().int(),
          refunded: z.boolean(),
          flag: z.string().nullable(),
        }),
      ),
    }),
  ),
  claims: z.array(z.object({ item_id: z.uuid(), status: z.string() })),
  refunds: z.array(
    z.object({ amount_cents: z.number().int(), reason: z.string(), status: z.string() }),
  ),
});
export type CustomerOrder = z.infer<typeof OrderSchema>;

/**
 * The customer's view of one order, polled every 5 seconds, or faster while the screen
 * waits for a payment confirmation.
 */
export function useOrder(orderId: string, refetchInterval = 5000) {
  return useQuery({
    queryKey: ['order', orderId],
    refetchInterval,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, status, total_cents, delivery_fee_cents, delivered_at, paid_at, cancel_reason, ' +
            'created_at, delivery_address, delivery_area, delivery_phone, delivery_notes, ' +
            'order_payment_methods(method_type, card_brand, card_last4), ' +
            'order_parts(id, status, arrived_at, shops(name), ' +
            'order_items(id, name, quantity, unit_price_cents, refunded, flag)), ' +
            'claims(item_id, status), refunds(amount_cents, reason, status)',
        )
        .eq('id', orderId)
        .single();
      if (error) throw error;
      return OrderSchema.parse(data);
    },
  });
}

/** Cancel an order. The server allows it only until a driver is assigned (Q10). */
export function useCancelOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc('cancel_my_order', { p_order: orderId });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['order'] }),
  });
}

/** Report a missing or wrong item; open for 24 hours after delivery. */
export function useCreateClaim() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: { itemId: string; kind: 'missing' | 'wrong' }) => {
      const { error } = await supabase.rpc('create_claim', {
        p_item: args.itemId,
        p_kind: args.kind,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['order'] }),
  });
}

const DriverSchema = z.object({
  first_name: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  updated_at: z.string().nullable(),
});

/** The assigned driver's first name and live position, only while the order is in progress (Q19). */
export function useOrderDriver(orderId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['order-driver', orderId],
    enabled,
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_order_driver', { p_order: orderId });
      if (error) throw error;
      return z.array(DriverSchema).parse(data)[0] ?? null;
    },
  });
}
