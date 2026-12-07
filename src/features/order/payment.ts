/**
 * The "Payment method" line of the customer's order page (owner decision, 7 December 2026):
 * "Not paid yet" while the order is unpaid; "No payment taken" when it was cancelled before
 * any payment; once paid, the card brand and last 4 digits, or the payment method's type,
 * or "Card" when nothing more is known.
 */
export type PaymentMethod = {
  method_type: string;
  card_brand: string | null;
  card_last4: string | null;
};

const UNPAID = new Set(['pending_payment', 'payment_failed']);

/** Stripe's card brand names, as people know them. */
const BRANDS: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  diners: 'Diners Club',
  jcb: 'JCB',
  unionpay: 'UnionPay',
  cartes_bancaires: 'Cartes Bancaires',
  eftpos_au: 'eftpos',
};

/** Stripe's payment method types that need more than a capital letter. */
const TYPES: Record<string, string> = {
  link: 'Link',
  cashapp: 'Cash App',
  paypal: 'PayPal',
  amazon_pay: 'Amazon Pay',
  us_bank_account: 'Bank account',
  afterpay_clearpay: 'Afterpay',
};

const FALLBACK = 'Card';

function typeName(type: string): string {
  const words = type.replaceAll('_', ' ').trim();
  if (!words) return FALLBACK;
  return TYPES[type] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

export function paymentLine(order: {
  status: string;
  paid_at: string | null;
  method: PaymentMethod | null;
}): string | null {
  if (UNPAID.has(order.status)) return 'Not paid yet';
  // Cancelled before any payment: the customer gets it in writing that nothing was charged.
  if (!order.paid_at) return order.status === 'cancelled' ? 'No payment taken' : null;
  const { method } = order;
  if (!method) return FALLBACK;
  if (method.method_type !== 'card') return typeName(method.method_type);
  const brand = BRANDS[method.card_brand ?? ''] ?? FALLBACK;
  return method.card_last4 ? `${brand} •••• ${method.card_last4}` : brand;
}
