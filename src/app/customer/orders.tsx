import { useQuery } from '@tanstack/react-query';
import { Link, Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { z } from 'zod';

import { QueryState } from '@/components/query-state';
import { EmptyState, PressableCard, StatusChip, Text, typography } from '@/components/ui';
import { formatCents } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { screen, spacing } from '@/theme';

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

  // An order changes while this list sits under its own page (paid, cancelled, delivered),
  // so the list is read again every time the customer comes back to it.
  const { refetch } = orders;
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch]),
  );

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'My orders', headerRight: () => null }} />
      {orders.data ? (
        <FlatList
          data={orders.data}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<EmptyState>No orders yet.</EmptyState>}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/customer/order/[id]', params: { id: item.id } }} asChild>
              <PressableCard>
                <View style={styles.row}>
                  <Text style={[typography.label, styles.date]}>
                    {new Date(item.created_at).toLocaleString()}
                  </Text>
                  <Text style={typography.label}>{formatCents(item.total_cents)}</Text>
                </View>
                <StatusChip status={item.status} />
              </PressableCard>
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
  list: { padding: screen.padding, gap: screen.gap },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
  },
  date: { flex: 1 },
});
