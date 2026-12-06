import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { useOrder, usePayOrder } from '@/features/checkout/api';
import { formatCents } from '@/lib/money';

/** Minimal order status; the full tracking view (Q20, map, receipt) comes in step 10. */
export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  const pay = usePayOrder();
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
        <View key={p.id} style={styles.row}>
          <Text>{p.shops.name}</Text>
          <Text>{p.status.replaceAll('_', ' ')}</Text>
        </View>
      ))}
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
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  button: { backgroundColor: '#208AEF', padding: 14, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#b00020' },
});
