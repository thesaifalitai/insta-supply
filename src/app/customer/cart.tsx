import { Link, Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { QuantityStepper } from '@/components/quantity-stepper';
import { cartTotals, groupByShop } from '@/features/cart/cart';
import { useCart } from '@/features/cart/cart-context';
import { formatCents } from '@/lib/money';

/** One cart, grouped by shop, with the delivery fee and total. */
export default function Cart() {
  const { cart, dispatch } = useCart();
  const groups = groupByShop(cart.lines);
  const totals = cartTotals(cart.lines);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Cart', headerRight: () => null }} />
      {groups.length === 0 ? <Text style={styles.empty}>Your cart is empty.</Text> : null}
      {groups.map((group) => (
        <View key={group.shopId} style={styles.group}>
          <Text style={styles.shop}>{group.shopName}</Text>
          {group.lines.map((line) => (
            <View key={line.productId} style={styles.row}>
              <View style={styles.info}>
                <Text style={styles.name}>{line.name}</Text>
                <Text style={styles.meta}>{formatCents(line.unitPriceCents)} each</Text>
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
          <Text style={styles.subtotal}>Subtotal {formatCents(group.subtotalCents)}</Text>
        </View>
      ))}
      {groups.length > 0 ? (
        <View style={styles.totals}>
          <Row label="Items" value={formatCents(totals.itemsCents)} />
          <Row label="Delivery" value={formatCents(totals.deliveryFeeCents)} />
          <Row label="Total" value={formatCents(totals.totalCents)} bold />
          <Link href="/customer/checkout" asChild>
            <Pressable accessibilityRole="button" style={styles.checkout}>
              <Text style={styles.checkoutText}>Checkout</Text>
            </Pressable>
          </Link>
        </View>
      ) : null}
    </ScrollView>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={bold ? styles.bold : undefined}>{label}</Text>
      <Text style={bold ? styles.bold : undefined}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16 },
  empty: { textAlign: 'center', opacity: 0.6, marginTop: 24 },
  group: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 8 },
  shop: { fontSize: 18, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center' },
  info: { flex: 1 },
  name: { fontSize: 16 },
  meta: { fontSize: 13, opacity: 0.6 },
  subtotal: { textAlign: 'right', fontWeight: '500' },
  totals: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: '#ddd' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontWeight: '700', fontSize: 16 },
  checkout: {
    backgroundColor: '#208AEF',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  checkoutText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
