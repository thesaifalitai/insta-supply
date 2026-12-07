import {
  isCartChanged,
  toDeliveryArgs,
  toOrderItems,
  validateDelivery,
} from '@/features/checkout/checkout';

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
  it('validates an address typed at checkout', () => {
    const form = {
      label: '',
      address: '1 King St W',
      area: 'Annex',
      phone: '+1 416 555 0100',
      notes: '',
    };
    expect(validateDelivery({ kind: 'typed', form, save: true })).toBeNull();
    expect(
      validateDelivery({ kind: 'typed', save: true, form: { ...form, phone: 'abc' } }),
    ).toMatch(/phone/i);
    expect(validateDelivery({ kind: 'typed', save: true, form: { ...form, address: '' } })).toMatch(
      /address/i,
    );
  });
  it('validates only the phone for a saved address', () => {
    expect(validateDelivery({ kind: 'saved', addressId: 'a1', phone: '555-0100' })).toBeNull();
    expect(validateDelivery({ kind: 'saved', addressId: 'a1', phone: '' })).toMatch(/phone/i);
  });
  it('sends a saved address by id with the phone for this order, never its text', () => {
    expect(toDeliveryArgs({ kind: 'saved', addressId: 'a1', phone: ' 555-0199 ' })).toEqual({
      p_address_id: 'a1',
      p_delivery_address: '',
      p_delivery_area: '',
      p_delivery_phone: '555-0199',
    });
  });
  it('sends a typed address with its notes, label and whether to save it', () => {
    const form = {
      label: 'Office',
      address: ' 1 King St W ',
      area: 'Annex',
      phone: '555-0100',
      notes: 'Buzzer 4',
    };
    expect(toDeliveryArgs({ kind: 'typed', form, save: false }).p_save_address).toBe(false);
    expect(toDeliveryArgs({ kind: 'typed', form, save: true })).toEqual({
      p_delivery_address: '1 King St W',
      p_delivery_area: 'Annex',
      p_delivery_phone: '555-0100',
      p_delivery_notes: 'Buzzer 4',
      p_address_label: 'Office',
      p_save_address: true,
    });
  });
});
