import { useQuery } from '@tanstack/react-query';
import { Link, Stack } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';

import { QueryState } from '@/components/query-state';
import { formatCents } from '@/lib/money';
import { supabase } from '@/lib/supabase';

const RowSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  total_cents: z.number().int(),
  created_at: z.string(),
});

/** The customer's orders, newest first. RLS returns only their own. */
export default function MyOrders() {
  const orders = useQuery({
    queryKey: ['my-orders'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('id, status, total_cents, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return z.array(RowSchema).parse(data);
    },
  });

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'My orders' }} />
      {orders.data ? (
        <FlatList
          data={orders.data}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>No orders yet.</Text>}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/customer/order/[id]', params: { id: item.id } }} asChild>
              <Pressable accessibilityRole="button" style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.title}>{new Date(item.created_at).toLocaleString()}</Text>
                  <Text>{formatCents(item.total_cents)}</Text>
                </View>
                <Text style={styles.status}>{item.status.replaceAll('_', ' ')}</Text>
              </Pressable>
            </Link>
          )}
        />
      ) : (
        <QueryState isPending={orders.isPending} error={orders.error} onRetry={orders.refetch} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', opacity: 0.6, marginTop: 24 },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontWeight: '600' },
  status: { opacity: 0.7, textTransform: 'capitalize' },
});
