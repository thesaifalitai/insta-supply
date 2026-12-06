import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { useCreateClaim, useOrder, usePayOrder } from '@/features/checkout/api';
import { canClaim } from '@/features/checkout/claims';
import { formatCents } from '@/lib/money';

/** Order status per shop, items, and claims within 24 hours of delivery. */
export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  const pay = usePayOrder();
  const claim = useCreateClaim();
  const [error, setError] = useState<string | null>(null);

  if (!order.data) {
    return <QueryState isPending={order.isPending} error={order.error} onRetry={order.refetch} />;
  }
  const unpaid = order.data.status === 'pending_payment' || order.data.status === 'payment_failed';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Order' }} />
      <Text style={styles.status}>{order.data.status.replaceAll('_', ' ')}</Text>
      <Text>Total {formatCents(order.data.total_cents)}</Text>
      {order.data.order_parts.map((p) => (
        <View key={p.id} style={styles.part}>
          <View style={styles.row}>
            <Text style={styles.shop}>{p.shops.name}</Text>
            <Text>{p.status.replaceAll('_', ' ')}</Text>
          </View>
          {p.order_items.map((item) => {
            const claimed = order.data.claims.find((c) => c.item_id === item.id);
            return (
              <View key={item.id} style={styles.row}>
                <Text style={item.refunded ? styles.refunded : undefined}>
                  {item.quantity} × {item.name}
                  {item.refunded ? ' (refunded)' : ''}
                  {claimed ? ` · claim ${claimed.status.replaceAll('_', ' ')}` : ''}
                </Text>
                {canClaim(
                  item,
                  p.status,
                  order.data.delivered_at,
                  order.data.claims.map((c) => c.item_id),
                ) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      Alert.alert(`Problem with ${item.name}?`, undefined, [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'It was missing',
                          onPress: () => claim.mutate({ itemId: item.id, kind: 'missing' }),
                        },
                        {
                          text: 'It was wrong',
                          onPress: () => claim.mutate({ itemId: item.id, kind: 'wrong' }),
                        },
                      ])
                    }
                  >
                    <Text style={styles.link}>Report</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      {claim.error ? <Text style={styles.error}>{claim.error.message}</Text> : null}
      {unpaid ? (
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() =>
            pay(id)
              .then(() => order.refetch())
              .catch((e: Error) => setError(e.message))
          }
        >
          <Text style={styles.buttonText}>
            {order.data.status === 'payment_failed' ? 'Payment failed, try again' : 'Pay now'}
          </Text>
        </Pressable>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  status: { fontSize: 22, fontWeight: '700', textTransform: 'capitalize' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  part: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 6 },
  shop: { fontWeight: '600' },
  refunded: { opacity: 0.5 },
  link: { color: '#208AEF' },
  button: { backgroundColor: '#208AEF', padding: 14, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#b00020' },
});
