/**
 * Customer-facing order logic (Q20, Q21): the status steps, the "part isn't coming"
 * banners, and the receipt grouped by shop. Pure functions so they can be tested.
 */
export type ReceiptItem = {
  name: string;
  quantity: number;
  unit_price_cents: number;
  refunded: boolean;
};
export type ReceiptPart = {
  status: string;
  arrived_at: string | null;
  shops: { name: string };
  order_items: ReceiptItem[];
};
export type ReceiptOrder = {
  status: string;
  total_cents: number;
  delivery_fee_cents: number;
  order_parts: ReceiptPart[];
  refunds: { amount_cents: number; reason: string; status: string }[];
};

const DROPPED = new Set(['rejected', 'timed_out', 'pickup_failed', 'cancelled', 'needs_recovery']);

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

/** One banner per shop part that won't arrive, naming the items and the refund (Q21). */
export function droppedBanners(order: ReceiptOrder): string[] {
  return order.order_parts
    .filter((p) => DROPPED.has(p.status))
    .map((p) => {
      const items = p.order_items.filter((i) => i.refunded);
      const cents = items.reduce((s, i) => s + lineCents(i), 0);
      const names = items.map((i) => `${i.quantity} × ${i.name}`).join(', ');
      return `${p.shops.name} can't supply ${names || 'your items'}. Refund: ${formatUsd(cents)}.`;
    });
}

export type ReceiptGroup = {
  shop: string;
  label: 'Fulfilled' | 'Partly refunded' | 'Cancelled / Refunded' | 'In progress';
  items: { name: string; quantity: number; cents: number; refunded: boolean }[];
};

export function receipt(order: ReceiptOrder) {
  const groups: ReceiptGroup[] = order.order_parts.map((p) => {
    const anyRefunded = p.order_items.some((i) => i.refunded);
    let label: ReceiptGroup['label'] = 'In progress';
    if (DROPPED.has(p.status)) label = 'Cancelled / Refunded';
    else if (p.status === 'delivered' || p.status === 'delivery_failed') {
      label = anyRefunded ? 'Partly refunded' : 'Fulfilled';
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
  return {
    groups,
    chargedCents: order.total_cents,
    deliveryFeeCents: order.delivery_fee_cents,
    refundedCents,
    pendingRefundCents: counted
      .filter((r) => r.status === 'pending')
      .reduce((s, r) => s + r.amount_cents, 0),
    netCents: order.total_cents - refundedCents,
  };
}

function formatUsd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}
