import { z } from 'zod';

import type { CartLine } from '@/features/cart/cart';

export const DeliverySchema = z.object({
  address: z.string().trim().min(5, 'Enter the full delivery address.'),
  area: z.string().trim().min(2, 'Enter the neighbourhood.'),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s()-]{6,}$/, 'Enter a valid phone number.'),
});

export type DeliveryInput = z.infer<typeof DeliverySchema>;

export function validateDelivery(input: DeliveryInput): string | null {
  const result = DeliverySchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid input.');
}

/** What create_order receives: ids and quantities only. Prices are re-read on the server. */
export function toOrderItems(lines: CartLine[]) {
  return lines.map((l) => ({ product_id: l.productId, quantity: l.quantity }));
}

/** create_order tags "your cart is out of date" errors with hint = 'cart_changed'. */
export function isCartChanged(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'cart_changed';
}

/** The server allows one unpaid order per customer (owner decision 5). */
export function isUnpaidOrder(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'unpaid_order';
}
