import { droppedBanners, orderSteps, receipt, type ReceiptOrder } from '@/features/order/receipt';

const order: ReceiptOrder = {
  status: 'delivered',
  total_cents: 2800,
  delivery_fee_cents: 500,
  order_parts: [
    {
      status: 'delivered',
      arrived_at: '2026-12-07T10:00:00Z',
      shops: { name: 'Green Grocer' },
      order_items: [
        { name: 'Milk', quantity: 2, unit_price_cents: 500, refunded: false },
        { name: 'Eggs', quantity: 1, unit_price_cents: 500, refunded: true },
      ],
    },
    {
      status: 'rejected',
      arrived_at: null,
      shops: { name: 'Corner Pharmacy' },
      order_items: [{ name: 'Tape', quantity: 1, unit_price_cents: 800, refunded: true }],
    },
  ],
  refunds: [
    { amount_cents: 500, reason: 'items unavailable', status: 'succeeded' },
    { amount_cents: 800, reason: 'shop rejected', status: 'pending' },
    { amount_cents: 999, reason: 'broken', status: 'failed' },
  ],
};

const current = (o: ReceiptOrder) => orderSteps(o).find((s) => s.state === 'current')?.label;

describe('order receipt', () => {
  it('groups by shop with Fulfilled / Cancelled labels', () => {
    expect(receipt(order).groups.map((g) => g.label)).toEqual([
      'Partly refunded',
      'Cancelled / Refunded',
    ]);
  });

  it('nets refunds (ignoring failed ones) against the charge, fee included', () => {
    const r = receipt(order);
    expect(r.chargedCents).toBe(2800);
    expect(r.deliveryFeeCents).toBe(500);
    expect(r.refundedCents).toBe(1300);
    expect(r.pendingRefundCents).toBe(800);
    expect(r.netCents).toBe(1500);
  });

  it('names the shop, items and refund in the banner', () => {
    expect(droppedBanners(order)).toEqual([
      "Corner Pharmacy can't supply 1 × Tape. Refund: $8.00.",
    ]);
  });

  it('marks the steps, ending in Partially delivered', () => {
    expect(orderSteps(order).at(-1)).toEqual({ label: 'Partially delivered', state: 'done' });
    expect(current({ ...order, status: 'picking_up' })).toBe('Picking up');
    expect(current({ ...order, status: 'picking_up', order_parts: [order.order_parts[1]] })).toBe(
      'Driver assigned',
    );
    expect(current({ ...order, status: 'awaiting_shops' })).toBe('Waiting for shops');
  });
});
