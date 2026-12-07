import { Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';

import { QuantityStepper } from '@/components/quantity-stepper';
import { QueryState } from '@/components/query-state';
import { Card, EmptyState, Text, typography } from '@/components/ui';
import { useCart } from '@/features/cart/cart-context';
import { useShopProducts, useShops } from '@/features/catalog/api';
import { formatCents } from '@/lib/money';
import { colors, screen, spacing } from '@/theme';

export default function ShopProducts() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const shop = useShops().data?.find((s) => s.id === id);
  const products = useShopProducts(id);
  const { cart, dispatch } = useCart();

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: shop?.name ?? 'Shop' }} />
      {products.data ? (
        <FlatList
          data={products.data}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<EmptyState>No products right now.</EmptyState>}
          renderItem={({ item }) => {
            const quantity = cart.lines.find((l) => l.productId === item.id)?.quantity ?? 0;
            return (
              <Card style={styles.row}>
                <View style={styles.info}>
                  <Text style={typography.label}>{item.name}</Text>
                  <Text style={styles.price}>{formatCents(item.price_cents)}</Text>
                  <Text
                    style={item.stock > 0 ? typography.caption : [typography.caption, styles.out]}
                  >
                    {item.stock > 0 ? `${item.stock} in stock` : 'Out of stock'}
                  </Text>
                </View>
                <QuantityStepper
                  label={item.name}
                  quantity={quantity}
                  canAdd={quantity < item.stock}
                  onRemove={() => dispatch({ type: 'decrement', productId: item.id })}
                  onAdd={() =>
                    dispatch({
                      type: 'add',
                      line: {
                        productId: item.id,
                        shopId: item.shop_id,
                        shopName: shop?.name ?? '',
                        name: item.name,
                        unitPriceCents: item.price_cents,
                        maxQuantity: item.stock,
                      },
                    })
                  }
                />
              </Card>
            );
          }}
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
  list: { padding: screen.padding, gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  info: { flex: 1, gap: spacing[1] },
  price: { color: colors.primary.dark, fontWeight: '600' },
  out: { color: colors.error.dark },
});
