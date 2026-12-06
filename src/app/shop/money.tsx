import { Stack } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { useRespondClaim, useShopMoney } from '@/features/shop/api';
import { formatCents } from '@/lib/money';

const KIND_LABEL: Record<string, string> = {
  handover_credit: 'Handed to driver',
  wrong_item_debit: 'Wrong item',
  missing_item_debit: 'Missing item',
};

/** Balance from the append-only ledger, and customer claims to review. */
export default function ShopMoney() {
  const money = useShopMoney();
  const respond = useRespondClaim();
  if (!money.data) {
    return <QueryState isPending={money.isPending} error={money.error} onRetry={money.refetch} />;
  }
  const balance = money.data.ledger.reduce((sum, e) => sum + e.amount_cents, 0);
  const answer = (claimId: string, confirm: boolean) =>
    respond.mutate(
      { claimId, confirm },
      { onError: (e) => Alert.alert('Could not send', e.message) },
    );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Money and claims' }} />
      <Text style={styles.balance}>Owed to you: {formatCents(balance)}</Text>

      <Text style={styles.heading}>Claims</Text>
      {money.data.claims.length === 0 ? <Text style={styles.muted}>No claims.</Text> : null}
      {money.data.claims.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.title}>
            {c.order_items.quantity} × {c.order_items.name}: {c.kind}
          </Text>
          {c.note ? <Text style={styles.muted}>“{c.note}”</Text> : null}
          <Text style={styles.muted}>{c.status.replaceAll('_', ' ')}</Text>
          {c.status === 'open' ? (
            <>
              <Text style={styles.muted}>No answer within 24 hours counts as accepted.</Text>
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={respond.isPending}
                  onPress={() => answer(c.id, false)}
                  style={[styles.button, styles.dispute]}
                >
                  <Text>Dispute</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={respond.isPending}
                  onPress={() => answer(c.id, true)}
                  style={[styles.button, styles.accept]}
                >
                  <Text style={styles.acceptText}>Accept and refund</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>
      ))}

      <Text style={styles.heading}>Ledger</Text>
      {money.data.ledger.map((e) => (
        <View key={e.id} style={styles.row}>
          <Text>{KIND_LABEL[e.kind] ?? e.kind}</Text>
          <Text>{formatCents(e.amount_cents)}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  balance: { fontSize: 22, fontWeight: '700' },
  heading: { fontSize: 18, fontWeight: '600', marginTop: 12 },
  muted: { opacity: 0.7 },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 6 },
  title: { fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, padding: 10, borderRadius: 8, alignItems: 'center' },
  dispute: { borderWidth: 1, borderColor: '#999' },
  accept: { backgroundColor: '#208AEF' },
  acceptText: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
