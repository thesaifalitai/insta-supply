import {
  type AddressForm,
  inCheckoutOrder,
  isAddressLimit,
  isAddressMissing,
  preselectedAddress,
  type SavedAddress,
  validateAddress,
  validatePhone,
} from '@/features/addresses/addresses';

const form: AddressForm = {
  label: '',
  address: '1 King St W',
  area: 'Annex',
  phone: '+1 416 555 0100',
  notes: '',
};

function saved(id: string, patch: Partial<SavedAddress> = {}): SavedAddress {
  return {
    id,
    label: 'Home',
    address: `${id} Test St`,
    area: 'Annex',
    phone: '555-0100',
    notes: '',
    is_default: false,
    last_used_at: null,
    created_at: '2026-12-01T10:00:00Z',
    ...patch,
  };
}

describe('address form (owner decision 1)', () => {
  it('needs an address, a neighbourhood and a phone', () => {
    expect(validateAddress(form)).toBeNull();
    expect(validateAddress({ ...form, address: '' })).toMatch(/address/i);
    expect(validateAddress({ ...form, area: ' ' })).toMatch(/neighbourhood/i);
    expect(validateAddress({ ...form, phone: 'abc' })).toMatch(/phone/i);
  });
  it('lets the label and the delivery notes stay empty', () => {
    expect(validateAddress({ ...form, label: '', notes: '' })).toBeNull();
    expect(validateAddress({ ...form, label: 'Office', notes: 'Buzzer 4' })).toBeNull();
  });
  it('holds the lengths the database holds', () => {
    expect(validateAddress({ ...form, label: 'x'.repeat(41) })).toMatch(/label/i);
    expect(validateAddress({ ...form, notes: 'x'.repeat(301) })).toMatch(/notes/i);
  });
  it('checks a phone on its own, for an order placed with a saved address', () => {
    expect(validatePhone('555-0100')).toBeNull();
    expect(validatePhone('')).toMatch(/phone/i);
  });
});

describe('which address checkout starts on (owner decision 5)', () => {
  it('is the default when one is marked', () => {
    const list = [
      saved('a', { last_used_at: '2026-12-07T10:00:00Z' }),
      saved('b', { is_default: true }),
    ];
    expect(preselectedAddress(list)?.id).toBe('b');
  });
  it('is the most recently used one when none is marked default', () => {
    const list = [
      saved('a', { last_used_at: '2026-12-05T10:00:00Z' }),
      saved('b', { last_used_at: '2026-12-06T10:00:00Z' }),
      saved('c', { created_at: '2026-12-04T10:00:00Z' }),
    ];
    expect(preselectedAddress(list)?.id).toBe('b');
  });
  it('counts an address that was never used by when it was created', () => {
    const list = [
      saved('a', { last_used_at: '2026-12-05T10:00:00Z' }),
      saved('b', { created_at: '2026-12-06T10:00:00Z' }),
    ];
    expect(preselectedAddress(list)?.id).toBe('b');
  });
  it('is nothing when the address book is empty', () => {
    expect(preselectedAddress([])).toBeNull();
  });
  it('lists the pre-selected address first, then the most recent', () => {
    const list = [
      saved('a', { created_at: '2026-12-02T10:00:00Z' }),
      saved('b', { created_at: '2026-12-03T10:00:00Z' }),
      saved('c', { is_default: true }),
    ];
    expect(inCheckoutOrder(list).map((a) => a.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('address errors from the server', () => {
  it('detects the limit of five and a saved address that was deleted', () => {
    expect(isAddressLimit({ hint: 'address_limit' })).toBe(true);
    expect(isAddressLimit({ hint: null })).toBe(false);
    expect(isAddressMissing({ hint: 'address_missing' })).toBe(true);
    expect(isAddressMissing(null)).toBe(false);
  });
});
