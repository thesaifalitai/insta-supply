import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';

import { AmountRow, Divider, Banner, Button, Card, Field, Text, typography } from '@/components/ui';
import { cartTotals } from '@/features/cart/cart';
import { useCart } from '@/features/cart/cart-context';
import {
  CartChangedError,
  placeOrder,
  UnpaidOrderError,
  usePayOrder,
} from '@/features/checkout/api';
import { validateDelivery } from '@/features/checkout/checkout';
import { formatCents } from '@/lib/money';
import { screen } from '@/theme';

export default function Checkout() {
  const { cart, dispatch } = useCart();
  const totals = cartTotals(cart.lines);
  const pay = usePayOrder();
  const queryClient = useQueryClient();
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onPay() {
    const delivery = { address, area, phone };
    const invalid = validateDelivery(delivery);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      const orderId = await placeOrder(cart.lines, delivery, totals.totalCents);
      // The order exists now; the cart is done whether or not this payment attempt
      // succeeds, because a failed payment is retried from the order screen (Q4).
      dispatch({ type: 'clear' });
      await pay(orderId).catch(() => 'cancelled');
      router.replace({ pathname: '/customer/order/[id]', params: { id: orderId } });
    } catch (e) {
      if (e instanceof UnpaidOrderError) {
        setError('You already have an unpaid order. Pay for it or cancel it in My orders first.');
      } else if (e instanceof CartChangedError) {
        // Q11: prices or stock moved. Refresh the catalog and send them back to review.
        await queryClient.invalidateQueries({ queryKey: ['products'] });
        setError('Some prices or stock changed. Please review your cart and try again.');
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: 'Checkout', headerRight: () => null }} />
        <Card>
          <Text style={typography.heading}>Delivery</Text>
          <Field
            accessibilityLabel="Delivery address"
            label="Delivery address"
            placeholder="Delivery address"
            value={address}
            onChangeText={setAddress}
          />
          <Field
            accessibilityLabel="Neighbourhood"
            label="Neighbourhood"
            placeholder="Neighbourhood (shown to drivers)"
            value={area}
            onChangeText={setArea}
          />
          <Field
            accessibilityLabel="Phone"
            inputMode="tel"
            label="Phone"
            placeholder="Phone"
            value={phone}
            onChangeText={setPhone}
          />
        </Card>
        <Card>
          <AmountRow label="Items" value={formatCents(totals.itemsCents)} />
          <AmountRow label="Delivery" value={formatCents(totals.deliveryFeeCents)} />
          <Divider />
          <AmountRow label="Total" value={formatCents(totals.totalCents)} bold />
        </Card>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label="Pay" busy={busy} disabled={cart.lines.length === 0} onPress={onPay} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: screen.padding, gap: screen.gap },
});
