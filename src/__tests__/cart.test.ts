import {
  cartReducer,
  cartTotals,
  DELIVERY_FEE_CENTS,
  emptyCart,
  groupByShop,
  itemCount,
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
