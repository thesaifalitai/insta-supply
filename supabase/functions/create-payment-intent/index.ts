// Returns a PaymentSheet client secret for one of the caller's unpaid orders.
// The amount is always the order total computed by the database, never a number
// sent by the app (Q11). Retrying a failed payment reuses the same PaymentIntent (Q4).
import { admin, json, stripe } from '../_shared/clients.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth.user) return json({ error: 'not signed in' }, 401);

  const { order_id: orderId } = await req.json().catch(() => ({}));
  if (typeof orderId !== 'string') return json({ error: 'order_id is required' }, 400);

  const { data: order } = await admin
    .from('orders')
    .select('id, customer_id, status, total_cents, stripe_payment_intent_id')
    .eq('id', orderId)
    .maybeSingle();
  if (!order || order.customer_id !== auth.user.id) return json({ error: 'order not found' }, 404);
  if (!['pending_payment', 'payment_failed'].includes(order.status)) {
    return json({ error: 'order is already paid or closed' }, 409);
  }

  // Last-unit rule: hold the stock before showing the payment sheet. On a first
  // attempt create_order already reserved it; on a retry it may have been released.
  const { error: stockError } = await admin.rpc('reserve_stock_for_payment', { p_order: order.id });
  if (stockError) {
    return json({ error: stockError.message, code: stockError.hint ?? 'reserve_failed' }, 409);
  }

  if (order.stripe_payment_intent_id) {
    const existing = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
    if (existing.status !== 'canceled' && existing.status !== 'succeeded') {
      return json({ client_secret: existing.client_secret });
    }
  }

  // Idempotency key per order: a double tap or network retry cannot create two charges.
  const intent = await stripe.paymentIntents.create(
    {
      amount: order.total_cents,
      currency: 'usd',
      automatic_payment_methods: { enabled: true },
      metadata: { order_id: order.id },
    },
    { idempotencyKey: `order-${order.id}` },
  );
  const { error } = await admin.rpc('set_order_payment_intent', {
    p_order: order.id,
    p_payment_intent: intent.id,
  });
  if (error) return json({ error: 'could not save payment' }, 500);
  return json({ client_secret: intent.client_secret });
});
