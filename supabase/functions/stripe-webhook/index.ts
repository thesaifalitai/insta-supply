// Stripe webhook: the only thing that can mark an order paid (Q4). Deployed with
// verify_jwt = false because Stripe cannot send a Supabase token; the Stripe signature
// on the raw body is the authentication instead.
import Stripe from 'npm:stripe@23';
import { admin, json, stripe } from '../_shared/clients.ts';

const cryptoProvider = Stripe.createSubtleCryptoProvider();
// Without a secret anyone could sign events with an empty key, so refuse everything.
const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');

Deno.serve(async (req) => {
  if (!webhookSecret) return json({ error: 'webhook secret not configured' }, 500);
  const signature = req.headers.get('Stripe-Signature');
  if (!signature) return json({ error: 'missing signature' }, 400);

  const body = await req.text(); // raw body: required for signature checking
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      webhookSecret,
      undefined,
      cryptoProvider,
    );
  } catch {
    return json({ error: 'bad signature' }, 400);
  }

  if (event.type === 'payment_intent.succeeded') {
    const intent = event.data.object;
    const { error } = await admin.rpc('mark_order_paid', {
      p_payment_intent: intent.id,
      p_amount_cents: intent.amount_received,
    });
    // A non-2xx makes Stripe retry later, which is what we want on a DB error.
    if (error) return json({ error: error.message }, 500);
    await recordPaymentMethod(intent);
  } else if (event.type === 'payment_intent.payment_failed') {
    const { error } = await admin.rpc('mark_order_payment_failed', {
      p_payment_intent: event.data.object.id,
    });
    if (error) return json({ error: error.message }, 500);
  }
  return json({ received: true });
});

/**
 * Keeps what the customer's order page shows under "Payment method": the method's type,
 * and for a card its brand and last 4 digits. Nothing else about the card leaves Stripe.
 * The order is already marked paid when this runs, so a failure here is logged and the
 * webhook still answers 200: the order page then falls back to "Card".
 */
async function recordPaymentMethod(intent: Stripe.PaymentIntent) {
  const chargeId =
    typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id;
  if (!chargeId) return;
  try {
    const details = (await stripe.charges.retrieve(chargeId)).payment_method_details;
    if (!details) return;
    const { error } = await admin.rpc('record_payment_method', {
      p_payment_intent: intent.id,
      p_type: details.type,
      p_card_brand: details.card?.brand ?? null,
      p_card_last4: details.card?.last4 ?? null,
    });
    if (error) console.error('record_payment_method failed', intent.id, error.message);
  } catch (e) {
    console.error('payment method lookup failed', intent.id, e instanceof Error ? e.message : e);
  }
}
