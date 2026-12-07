import { paymentLine } from '@/features/order/payment';

const paid = { status: 'awaiting_shops', paid_at: '2026-12-07T10:00:00Z' };
const visa = { method_type: 'card', card_brand: 'visa', card_last4: '4242' };

describe('payment method on the order page', () => {
  it('says "Not paid yet" while the order is unpaid', () => {
    expect(paymentLine({ status: 'pending_payment', paid_at: null, method: null })).toBe(
      'Not paid yet',
    );
    expect(paymentLine({ status: 'payment_failed', paid_at: null, method: null })).toBe(
      'Not paid yet',
    );
  });
  it('shows the card brand and last 4 digits once paid', () => {
    expect(paymentLine({ ...paid, method: visa })).toBe('Visa •••• 4242');
    expect(paymentLine({ ...paid, status: 'delivered', method: visa })).toBe('Visa •••• 4242');
    expect(
      paymentLine({ ...paid, method: { ...visa, card_brand: 'amex', card_last4: '0005' } }),
    ).toBe('American Express •••• 0005');
  });
  it('falls back to "Card" for a brand it does not know or when nothing was recorded', () => {
    expect(paymentLine({ ...paid, method: { ...visa, card_brand: 'unknown' } })).toBe(
      'Card •••• 4242',
    );
    expect(paymentLine({ ...paid, method: { ...visa, card_brand: null, card_last4: null } })).toBe(
      'Card',
    );
    expect(paymentLine({ ...paid, method: null })).toBe('Card');
  });
  it('shows the method type when it was not a card', () => {
    const other = { card_brand: null, card_last4: null };
    expect(paymentLine({ ...paid, method: { ...other, method_type: 'link' } })).toBe('Link');
    expect(paymentLine({ ...paid, method: { ...other, method_type: 'us_bank_account' } })).toBe(
      'Bank account',
    );
    expect(paymentLine({ ...paid, method: { ...other, method_type: 'sepa_debit' } })).toBe(
      'Sepa debit',
    );
  });
  it('says "No payment taken" for an order cancelled before it was paid', () => {
    expect(paymentLine({ status: 'cancelled', paid_at: null, method: null })).toBe(
      'No payment taken',
    );
  });
  it('still shows the card for an order cancelled after it was paid', () => {
    expect(paymentLine({ ...paid, status: 'cancelled', method: visa })).toBe('Visa •••• 4242');
  });
});
