/**
 * Customer-facing order logic (Q20, Q21): the status steps, the "part isn't coming"
 * banners, and the receipt grouped by shop. Pure functions so they can be tested.
 */
export type ReceiptItem = {
  name: string;
  quantity: number;
  unit_price_cents: number;
  refunded: boolean;
  /** Why the customer did not get it: unavailable, wrong, damaged or missing. */
  flag?: string | null;
};
export type ReceiptPart = {
  status: string;
  arrived_at: string | null;
  shops: { name: string };
  order_items: ReceiptItem[];
};
export type ReceiptOrder = {
  id?: string;
  status: string;
  paid_at: string | null;
  cancel_reason?: string | null;
  total_cents: number;
  delivery_fee_cents: number;
  order_parts: ReceiptPart[];
  refunds: { amount_cents: number; reason: string; status: string }[];
};

const DROPPED = new Set(['rejected', 'timed_out', 'pickup_failed', 'cancelled', 'needs_recovery']);
// Parts the shop or pickup failed on. A part cancelled with the whole order gets the
// order-level cancellation banner instead (owner decision 4).
const SHOP_DROPPED = new Set(['rejected', 'timed_out', 'pickup_failed', 'needs_recovery']);
/** The refund reason the server writes when a payment lands on an order the customer cancelled. */
const PAID_AFTER_CANCEL = 'paid after the customer cancelled';

export type Step = { label: string; state: 'done' | 'current' | 'todo' };

export function orderSteps(order: ReceiptOrder): Step[] {
  const delivered = order.status === 'delivered';
  const partial =
    delivered &&
    order.order_parts.some((p) => DROPPED.has(p.status) || p.order_items.some((i) => i.refunded));
  const startedPickup = order.order_parts.some((p) => p.arrived_at || p.status === 'picked_up');
  const labels = [
    'Paid',
    'Waiting for shops',
    'Driver assigned',
    'Picking up',
    'Out for delivery',
    partial ? 'Partially delivered' : 'Delivered',
  ];
  const index: Record<string, number> = {
    awaiting_shops: 1,
    awaiting_driver: 1,
    picking_up: startedPickup ? 3 : 2,
    out_for_delivery: 4,
    delivery_failed: 4,
    delivered: 6,
  };
  const current = index[order.status] ?? -1;
  return labels.map((label, i) => ({
    label,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
  }));
}

const lineCents = (i: ReceiptItem) => i.unit_price_cents * i.quantity;

const sumCents = (items: ReceiptItem[]) => items.reduce((s, i) => s + lineCents(i), 0);

function cantSupply(shop: string, items: ReceiptItem[]) {
  const names = items.map((i) => `${i.quantity} × ${i.name}`).join(', ');
  return `${shop} can't supply ${names || 'your items'}. Refund: ${formatUsd(sumCents(items))}.`;
}

/**
 * One banner for everything that won't arrive, naming the shop, the items and the
 * refund (Q21), in the same words as the push the server sends:
 *  - a shop that dropped its whole part, or accepted but marked items unavailable;
 *  - a driver who dropped out with a shop's items on board (owner decision of
 *    7 December 2026: that is not the shop's doing, so it never reads "can't supply").
 * A part cancelled with the whole order gets the order-level banner instead.
 */
export function droppedBanners(order: ReceiptOrder): string[] {
  const feeBack = order.refunds.some(
    (r) => r.status !== 'failed' && r.reason.startsWith('delivery fee'),
  );
  return order.order_parts.flatMap((p) => {
    if (p.status === 'cancelled') return [];
    const refunded = p.order_items.filter((i) => i.refunded);
    const unavailable = refunded.filter((i) => i.flag === 'unavailable');
    if (p.status === 'needs_recovery') {
      const onBoard = refunded.filter((i) => i.flag !== 'unavailable');
      return [
        ...(unavailable.length > 0 ? [cantSupply(p.shops.name, unavailable)] : []),
        `The driver dropped out before delivering your items from ${p.shops.name}. ` +
          `Refund: ${formatUsd(sumCents(onBoard))}.` +
          (feeBack
            ? ` The ${formatUsd(order.delivery_fee_cents)} delivery fee is refunded as well.`
            : ''),
      ];
    }
    if (SHOP_DROPPED.has(p.status)) return [cantSupply(p.shops.name, refunded)];
    // The shop is supplying this part, but marked some of it unavailable when it accepted.
    return unavailable.length > 0 ? [cantSupply(p.shops.name, unavailable)] : [];
  });
}

/**
 * Why the order was cancelled and what comes back (owner decision 4). Same wording as
 * the push the server sends.
 */
export function cancelBanner(order: ReceiptOrder): string | null {
  if (order.status !== 'cancelled') return null;
  const reason = order.cancel_reason ?? 'Your order was cancelled';
  if (!order.paid_at) return `${reason}. You were not charged.`;
  // Owner decision of 7 December 2026: a payment that went through after the customer
  // cancelled is refunded in full, and the banner says exactly that.
  if (order.refunds.some((r) => r.reason.includes(PAID_AFTER_CANCEL))) {
    return (
      `You cancelled this order, so your payment of ${formatUsd(order.total_cents)} ` +
      `(including the ${formatUsd(order.delivery_fee_cents)} delivery fee) is being refunded.`
    );
  }
  const counted = order.refunds.filter((r) => r.status !== 'failed');
  const cents = counted.reduce((s, r) => s + r.amount_cents, 0);
  const fee = counted.some((r) => r.reason.startsWith('delivery fee'));
  return `${reason}. Refund: ${formatUsd(cents)}${
    fee ? ` (includes the ${formatUsd(order.delivery_fee_cents)} delivery fee)` : ''
  }.`;
}

export type ReceiptGroup = {
  shop: string;
  label:
    | 'Fulfilled'
    | 'Partly refunded'
    | 'Cancelled / Refunded'
    | 'Cancelled'
    | 'Pending'
    | 'Accepted'
    | 'Picked up'
    | 'In progress';
  items: { name: string; quantity: number; cents: number; refunded: boolean }[];
};

export function receipt(order: ReceiptOrder) {
  const groups: ReceiptGroup[] = order.order_parts.map((p) => {
    const anyRefunded = p.order_items.some((i) => i.refunded);
    let label: ReceiptGroup['label'] = 'In progress';
    // Cancelled before any payment: nothing was charged, so nothing is "refunded".
    if (order.status === 'cancelled' && !order.paid_at) label = 'Cancelled';
    else if (DROPPED.has(p.status)) label = 'Cancelled / Refunded';
    else if (p.status === 'delivered' || p.status === 'delivery_failed') {
      label = anyRefunded ? 'Partly refunded' : 'Fulfilled';
    } else if (order.paid_at && order.status !== 'cancelled') {
      // A paid order shows where each shop's part is: asked, accepted, collected.
      if (p.status === 'pending') label = 'Pending';
      else if (p.status === 'accepted') label = 'Accepted';
      else if (p.status === 'picked_up') label = 'Picked up';
    }
    return {
      shop: p.shops.name,
      label,
      items: p.order_items.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        cents: lineCents(i),
        refunded: i.refunded,
      })),
    };
  });
  // Failed refunds never left; pending ones are on their way.
  const counted = order.refunds.filter((r) => r.status !== 'failed');
  const refundedCents = counted.reduce((s, r) => s + r.amount_cents, 0);
  // Owner decision (7 December 2026): until the payment is confirmed nothing was charged,
  // so the receipt shows what the order comes to and "You paid $0.00".
  const paid = Boolean(order.paid_at);
  return {
    groups,
    paid,
    itemsCents: order.total_cents - order.delivery_fee_cents,
    totalCents: order.total_cents,
    chargedCents: paid ? order.total_cents : 0,
    deliveryFeeCents: order.delivery_fee_cents,
    refundedCents,
    pendingRefundCents: counted
      .filter((r) => r.status === 'pending')
      .reduce((s, r) => s + r.amount_cents, 0),
    netCents: paid ? order.total_cents - refundedCents : 0,
    // Owner decision 1: a refund Stripe gave up on is shown as failed, never as refunded.
    failedRefundCents: order.refunds
      .filter((r) => r.status === 'failed')
      .reduce((s, r) => s + r.amount_cents, 0),
  };
}

function formatUsd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}
