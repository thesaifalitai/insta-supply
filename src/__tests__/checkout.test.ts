import { isCartChanged, toOrderItems, validateDelivery } from '@/features/checkout/checkout';

describe('checkout helpers', () => {
  it('sends only ids and quantities, never prices', () => {
    const items = toOrderItems([
      {
        productId: 'p1',
        shopId: 's1',
        shopName: 'S',
        name: 'Milk',
        unitPriceCents: 1,
        quantity: 2,
        maxQuantity: 9,
      },
    ]);
    expect(items).toEqual([{ product_id: 'p1', quantity: 2 }]);
  });
  it('detects the cart_changed hint', () => {
    expect(isCartChanged({ hint: 'cart_changed' })).toBe(true);
    expect(isCartChanged({ hint: null })).toBe(false);
    expect(isCartChanged(null)).toBe(false);
  });
  it('validates delivery details', () => {
    const ok = { address: '1 King St W', area: 'Annex', phone: '+1 416 555 0100' };
    expect(validateDelivery(ok)).toBeNull();
    expect(validateDelivery({ ...ok, phone: 'abc' })).toMatch(/phone/i);
    expect(validateDelivery({ ...ok, address: '' })).toMatch(/address/i);
  });
});
