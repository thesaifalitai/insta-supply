// Sends queued refunds to Stripe. Called every minute by pg_cron. It takes no input
// and only works through refunds the database already queued, so calling it is safe
// for anyone; it is deployed with verify_jwt = false so cron needs no secret.
import { admin, json, stripe } from '../_shared/clients.ts';

const MAX_ATTEMPTS = 5;

Deno.serve(async () => {
  const { data: refunds, error } = await admin.rpc('lease_refunds', { p_limit: 20 });
  if (error) return json({ error: error.message }, 500);

  let sent = 0;
  let unrecorded = 0;
  for (const refund of refunds ?? []) {
    try {
      // Idempotency key = our refund id: a retry can never refund twice.
      const result = await stripe.refunds.create(
        { payment_intent: refund.stripe_payment_intent_id, amount: refund.amount_cents },
        { idempotencyKey: `refund-${refund.id}` },
      );
      const saved = await admin
        .from('refunds')
        .update({ status: 'succeeded', stripe_refund_id: result.id, last_error: null })
        .eq('id', refund.id);
      if (saved.error) {
        // Stripe has refunded; only our record is behind. The next run sends the same
        // idempotency key, gets the same refund back and records it then.
        console.error('refund sent but not recorded', refund.id, saved.error.message);
        unrecorded++;
        continue;
      }
      sent++;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const saved = await admin
        .from('refunds')
        .update({
          last_error: message,
          status: refund.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
        })
        .eq('id', refund.id);
      if (saved.error) {
        console.error('refund failure not recorded', refund.id, saved.error.message);
        unrecorded++;
      }
    }
  }
  // A run that could not write its results answers 500, so it shows up in the cron log.
  return json({ leased: refunds?.length ?? 0, sent, unrecorded }, unrecorded > 0 ? 500 : 200);
});
