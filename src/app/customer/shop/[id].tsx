import { Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { useShopProducts, useShops } from '@/features/catalog/api';
import { formatCents } from '@/lib/money';

export default function ShopProducts() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const shop = useShops().data?.find((s) => s.id === id);
  const products = useShopProducts(id);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: shop?.name ?? 'Shop' }} />
      {products.data ? (
        <FlatList
          data={products.data}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>No products right now.</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.info}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>
                  {item.stock > 0 ? `${item.stock} in stock` : 'Out of stock'}
                </Text>
              </View>
              <Text style={styles.price}>{formatCents(item.price_cents)}</Text>
            </View>
          )}
        />
      ) : (
        <QueryState
          isPending={products.isPending}
          error={products.error}
          onRetry={products.refetch}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    borderColor: '#eee',
  },
  info: { flex: 1 },
  name: { fontSize: 16, fontWeight: '500' },
  meta: { fontSize: 13, opacity: 0.6, marginTop: 2 },
  price: { fontSize: 16, fontWeight: '600' },
  empty: { textAlign: 'center', opacity: 0.6, marginTop: 24 },
});
