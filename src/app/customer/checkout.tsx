import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';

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
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Checkout', headerRight: () => null }} />
      <TextInput
        accessibilityLabel="Delivery address"
        placeholder="Delivery address"
        value={address}
        onChangeText={setAddress}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Neighbourhood"
        placeholder="Neighbourhood (shown to drivers)"
        value={area}
        onChangeText={setArea}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Phone"
        inputMode="tel"
        placeholder="Phone"
        value={phone}
        onChangeText={setPhone}
        style={styles.input}
      />
      <Text style={styles.total}>Total {formatCents(totals.totalCents)}</Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={busy || cart.lines.length === 0}
        onPress={onPay}
        style={[styles.button, (busy || cart.lines.length === 0) && styles.disabled]}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Pay</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, fontSize: 16 },
  total: { fontSize: 18, fontWeight: '700', textAlign: 'right' },
  error: { color: '#b00020' },
  button: { backgroundColor: '#208AEF', padding: 14, borderRadius: 8, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
