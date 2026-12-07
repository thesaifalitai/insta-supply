// Sends queued notifications through Expo's push service. Called every minute by
// pg_cron; takes no input and only sends what the database queued, so it is deployed
// with verify_jwt = false and needs no secret.
import { admin, json } from '../_shared/clients.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

type Leased = {
  id: number;
  title: string;
  body: string;
  order_id: string | null;
  tokens: string[];
};
type Ticket = { status: 'ok' | 'error'; details?: { error?: string } };

Deno.serve(async () => {
  const { data, error } = await admin.rpc('lease_notifications', { p_limit: 50 });
  if (error) return json({ error: error.message }, 500);
  const leased = (data ?? []) as Leased[];

  // A user with no registered device still counts as sent: the in-app banner shows it.
  // Each message remembers its notification, so a notification is marked sent only
  // when Expo took every one of its messages.
  const messages = leased.flatMap((n) =>
    n.tokens.map((to) => ({
      id: n.id,
      push: { to, title: n.title, body: n.body, sound: 'default', data: { order_id: n.order_id } },
    })),
  );

  // Expo accepts at most 100 messages per request.
  const deadTokens: string[] = [];
  const unsent = new Set<number>();
  let failedStatus: number | null = null;
  for (let start = 0; start < messages.length; start += 100) {
    const batch = messages.slice(start, start + 100);
    const res: Response | null =
      failedStatus === null
        ? await fetch(EXPO_PUSH_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(batch.map((m) => m.push)),
          }).catch(() => null) // no answer from Expo counts as a failed batch
        : null;
    if (!res?.ok) {
      // This batch and the ones after it wait for the next run. The batches Expo
      // already took are still marked sent below, so nobody gets the same push twice.
      failedStatus ??= res?.status ?? 0;
      batch.forEach((m) => unsent.add(m.id));
      continue;
    }
    const tickets = ((await res.json()).data ?? []) as Ticket[];
    tickets.forEach((t, i) => {
      if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered') {
        deadTokens.push(batch[i].push.to);
      }
    });
  }

  if (deadTokens.length > 0) await admin.rpc('forget_push_tokens', { p_tokens: deadTokens });
  const sent = leased.filter((n) => !unsent.has(n.id)).map((n) => n.id);
  if (sent.length > 0) {
    const marked = await admin.rpc('mark_notifications_sent', { p_ids: sent });
    if (marked.error) return json({ error: marked.error.message }, 500);
  }
  if (failedStatus !== null) {
    return json({ error: `expo push ${failedStatus}`, notifications: sent.length }, 502);
  }
  return json({ notifications: leased.length, pushes: messages.length });
});
