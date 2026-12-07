import { router, Stack } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { QuantityStepper } from '@/components/quantity-stepper';
import { AmountRow, Divider, Button, Card, EmptyState, Text, typography } from '@/components/ui';
import { cartTotals, groupByShop } from '@/features/cart/cart';
import { useCart } from '@/features/cart/cart-context';
import { formatCents } from '@/lib/money';
import { screen, spacing } from '@/theme';

/** One cart, grouped by shop, with the delivery fee and total. */
export default function Cart() {
  const { cart, dispatch } = useCart();
  const groups = groupByShop(cart.lines);
  const totals = cartTotals(cart.lines);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Cart', headerRight: () => null }} />
      {groups.length === 0 ? <EmptyState>Your cart is empty.</EmptyState> : null}
      {groups.map((group) => (
        <Card key={group.shopId}>
          <Text style={typography.heading}>{group.shopName}</Text>
          {group.lines.map((line) => (
            <View key={line.productId} style={styles.row}>
              <View style={styles.info}>
                <Text style={typography.label}>{line.name}</Text>
                <Text style={typography.caption}>{formatCents(line.unitPriceCents)} each</Text>
              </View>
              <QuantityStepper
                label={line.name}
                quantity={line.quantity}
                canAdd={line.quantity < line.maxQuantity}
                onRemove={() => dispatch({ type: 'decrement', productId: line.productId })}
                onAdd={() => dispatch({ type: 'add', line })}
              />
            </View>
          ))}
          <Divider />
          <AmountRow label="Subtotal" value={formatCents(group.subtotalCents)} />
        </Card>
      ))}
      {groups.length > 0 ? (
        <Card>
          <AmountRow label="Items" value={formatCents(totals.itemsCents)} />
          <AmountRow label="Delivery" value={formatCents(totals.deliveryFeeCents)} />
          <Divider />
          <AmountRow label="Total" value={formatCents(totals.totalCents)} bold />
          <Button
            label="Checkout"
            style={styles.checkout}
            onPress={() => router.push('/customer/checkout')}
          />
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: screen.padding, gap: screen.gap },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[1] },
  info: { flex: 1, gap: 2 },
  checkout: { marginTop: spacing[2] },
});
