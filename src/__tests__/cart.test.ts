import {
  cartReducer,
  cartTotals,
  DELIVERY_FEE_CENTS,
  emptyCart,
  groupByShop,
  itemCount,
  syncCart,
  type CartLine,
} from '@/features/cart/cart';

const banana = {
  productId: 'p1',
  shopId: 's1',
  shopName: 'Grocer',
  name: 'Bananas',
  unitPriceCents: 79,
  maxQuantity: 2,
};
const bandage = {
  productId: 'p2',
  shopId: 's2',
  shopName: 'Pharmacy',
  name: 'Bandages',
  unitPriceCents: 499,
  maxQuantity: 5,
};

describe('cartReducer', () => {
  it('adds items from several shops into one cart', () => {
    let s = cartReducer(emptyCart, { type: 'add', line: banana });
    s = cartReducer(s, { type: 'add', line: bandage });
    expect(s.lines.map((l) => l.shopId)).toEqual(['s1', 's2']);
  });

  it('never goes above the stock it last saw', () => {
    let s = emptyCart;
    for (let i = 0; i < 5; i++) s = cartReducer(s, { type: 'add', line: banana });
    expect(s.lines[0].quantity).toBe(2);
  });

  it('does not add an out-of-stock item', () => {
    const s = cartReducer(emptyCart, { type: 'add', line: { ...banana, maxQuantity: 0 } });
    expect(s.lines).toHaveLength(0);
  });

  it('removes a line when its quantity reaches zero', () => {
    let s = cartReducer(emptyCart, { type: 'add', line: banana });
    s = cartReducer(s, { type: 'decrement', productId: 'p1' });
    expect(s.lines).toHaveLength(0);
  });

  it('replaces lines with the server-corrected cart, dropping zero quantities', () => {
    const corrected: CartLine[] = [
      { ...banana, quantity: 0 },
      { ...bandage, unitPriceCents: 549, quantity: 1 },
    ];
    const s = cartReducer(emptyCart, { type: 'replace', lines: corrected });
    expect(s.lines).toEqual([{ ...bandage, unitPriceCents: 549, quantity: 1 }]);
  });
});

describe('syncing the cart with the live catalog (owner decision, 7 December 2026)', () => {
  const egg = { ...banana, productId: 'p3', name: 'Eggs', unitPriceCents: 649, maxQuantity: 9 };
  const tape = { ...bandage, productId: 'p4', name: 'Tape', unitPriceCents: 300 };
  const lines: CartLine[] = [
    { ...banana, quantity: 2 },
    { ...bandage, quantity: 4 },
    { ...egg, quantity: 1 },
    { ...tape, quantity: 1 },
  ];
  const live = [
    { id: 'p1', price_cents: 99, stock: 12 }, // re-priced
    { id: 'p2', price_cents: 499, stock: 3 }, // fewer left than in the cart
    { id: 'p3', price_cents: 649, stock: 0 }, // out of stock
    // p4 is no longer sold, so the catalog does not return it
  ];

  it('updates prices, cuts quantities to the stock left and removes what is gone', () => {
    const synced = syncCart(lines, live);
    expect(synced.lines).toEqual([
      { ...banana, unitPriceCents: 99, maxQuantity: 12, quantity: 2 },
      { ...bandage, maxQuantity: 3, quantity: 3 },
    ]);
    expect(synced.changes).toEqual([
      'Bananas: price changed from $0.79 to $0.99.',
      'Bandages: quantity reduced from 4 to 3 (only 3 in stock).',
      'Eggs: removed, out of stock.',
      'Tape: removed, no longer available.',
    ]);
  });

  it('reports nothing when the cart already matches the catalog', () => {
    const upToDate = [{ id: 'p1', price_cents: 79, stock: 2 }];
    expect(syncCart([{ ...banana, quantity: 2 }], upToDate)).toEqual({
      lines: [{ ...banana, quantity: 2 }],
      changes: [],
    });
  });

  it('keeps the list of changes on the cart until the customer changes it', () => {
    const synced = syncCart(lines, live);
    let s = cartReducer(emptyCart, { type: 'replace', ...synced });
    expect(s.changes).toHaveLength(4);
    s = cartReducer(s, { type: 'decrement', productId: 'p2' });
    expect(s.changes).toEqual([]);
  });
});

describe('totals and grouping', () => {
  const lines: CartLine[] = [
    { ...banana, quantity: 2 },
    { ...bandage, quantity: 1 },
  ];

  it('adds one flat delivery fee per order', () => {
    expect(cartTotals(lines)).toEqual({
      itemsCents: 2 * 79 + 499,
      deliveryFeeCents: DELIVERY_FEE_CENTS,
      totalCents: 2 * 79 + 499 + DELIVERY_FEE_CENTS,
    });
  });

  it('charges nothing for an empty cart', () => {
    expect(cartTotals([]).totalCents).toBe(0);
  });

  it('groups by shop with subtotals', () => {
    expect(groupByShop(lines).map((g) => [g.shopName, g.subtotalCents])).toEqual([
      ['Grocer', 158],
      ['Pharmacy', 499],
    ]);
    expect(itemCount(lines)).toBe(3);
  });
});
