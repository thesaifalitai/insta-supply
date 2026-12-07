import {
  cancelBanner,
  droppedBanners,
  orderSteps,
  receipt,
  type ReceiptOrder,
} from '@/features/order/receipt';

const order: ReceiptOrder = {
  status: 'delivered',
  paid_at: '2026-12-07T09:00:00Z',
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
    expect(r.paid).toBe(true);
  });

  it("shows each shop's answer while a paid order waits on its shops", () => {
    const waiting: ReceiptOrder = {
      ...order,
      status: 'awaiting_shops',
      refunds: [],
      order_parts: [
        { ...order.order_parts[0], status: 'pending' },
        { ...order.order_parts[1], status: 'accepted' },
      ],
    };
    expect(receipt(waiting).groups.map((g) => g.label)).toEqual(['Pending', 'Accepted']);
    // Before payment no shop has been asked yet.
    const unpaid = { ...waiting, status: 'pending_payment', paid_at: null };
    expect(receipt(unpaid).groups.map((g) => g.label)).toEqual(['In progress', 'In progress']);
  });

  it('before payment shows the order total and that nothing was paid', () => {
    const unpaid = { ...order, paid_at: null, refunds: [] };
    for (const status of ['pending_payment', 'payment_failed', 'cancelled']) {
      const r = receipt({ ...unpaid, status });
      expect(r.paid).toBe(false);
      expect(r.itemsCents).toBe(2300);
      expect(r.deliveryFeeCents).toBe(500);
      expect(r.totalCents).toBe(2800);
      expect(r.chargedCents).toBe(0);
      expect(r.refundedCents).toBe(0);
      expect(r.netCents).toBe(0);
    }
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

  it('shows a failed refund as failed, never as refunded (owner decision 1)', () => {
    const r = receipt(order);
    expect(r.failedRefundCents).toBe(999);
    expect(r.refundedCents).toBe(1300);
  });

  it('gives cancelled parts the order banner, not a shop banner (owner decision 4)', () => {
    const cancelledOrder: ReceiptOrder = {
      ...order,
      status: 'cancelled',
      paid_at: '2026-12-07T09:00:00Z',
      cancel_reason: 'No driver took the order within 20 minutes',
      order_parts: [{ ...order.order_parts[0], status: 'cancelled' }],
      refunds: [
        { amount_cents: 1500, reason: 'no driver available', status: 'pending' },
        { amount_cents: 500, reason: 'delivery fee: no driver available', status: 'pending' },
        { amount_cents: 700, reason: 'broken', status: 'failed' },
      ],
    };
    expect(droppedBanners(cancelledOrder)).toEqual([]);
    expect(cancelBanner(cancelledOrder)).toBe(
      'No driver took the order within 20 minutes. Refund: $20.00 (includes the $5.00 delivery fee).',
    );
    expect(
      cancelBanner({ ...cancelledOrder, paid_at: null, cancel_reason: 'You cancelled the order' }),
    ).toBe('You cancelled the order. You were not charged.');
    expect(cancelBanner(order)).toBeNull();
  });
});
