import { useQueryClient } from '@tanstack/react-query';
import { Link, router, Stack } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { AddressFields } from '@/components/address-fields';
import { QueryState } from '@/components/query-state';
import {
  AmountRow,
  Banner,
  Button,
  Card,
  Checkbox,
  ChoiceRow,
  Divider,
  Field,
  Text,
  typography,
} from '@/components/ui';
import {
  type AddressForm,
  EMPTY_ADDRESS,
  inCheckoutOrder,
  MAX_ADDRESSES,
  preselectedAddress,
} from '@/features/addresses/addresses';
import { useAddresses } from '@/features/addresses/api';
import { cartTotals, syncCart } from '@/features/cart/cart';
import { useCart } from '@/features/cart/cart-context';
import { fetchLiveProducts } from '@/features/catalog/api';
import {
  AddressMissingError,
  CartChangedError,
  placeOrder,
  UnpaidOrderError,
  usePayOrder,
} from '@/features/checkout/api';
import { type DeliveryChoice, validateDelivery } from '@/features/checkout/checkout';
import { formatCents } from '@/lib/money';
import { screen, spacing } from '@/theme';

/** The pick that stands for "type a new address" instead of a saved one. */
const NEW = 'new';

export default function Checkout() {
  const { cart, dispatch } = useCart();
  const totals = cartTotals(cart.lines);
  const pay = usePayOrder();
  const queryClient = useQueryClient();
  const addresses = useAddresses();
  // Null until the customer picks: checkout then starts on the default address, or
  // the most recently used or created one (owner decision 5).
  const [picked, setPicked] = useState<string | null>(null);
  // Null until the customer edits it: the order then gets the saved address's phone.
  const [phone, setPhone] = useState<string | null>(null);
  const [form, setForm] = useState<AddressForm>(EMPTY_ADDRESS);
  // "Save this address", for a new address typed by a customer who already has some.
  const [saveNew, setSaveNew] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Rendered while loading too, so the header never falls back to the route's file name.
  const header = <Stack.Screen options={{ title: 'Checkout', headerRight: () => null }} />;

  if (!addresses.data) {
    return (
      <>
        {header}
        <QueryState
          isPending={addresses.isPending}
          error={addresses.error}
          onRetry={addresses.refetch}
        />
      </>
    );
  }
  const saved = inCheckoutOrder(addresses.data);
  // A pick that was deleted meanwhile falls back to the pre-selected address.
  const selected =
    picked === NEW ? null : (saved.find((a) => a.id === picked) ?? preselectedAddress(saved));

  const firstAddress = saved.length === 0;
  const bookFull = saved.length >= MAX_ADDRESSES;
  // A first address is always saved, as the default (decision 4). After that the
  // customer chooses, and with five saved it is used for this order only.
  const willSave = firstAddress || (saveNew && !bookFull);

  const choose = (id: string) => {
    setPicked(id);
    setPhone(null);
    setError(null);
  };

  async function onPay() {
    const delivery: DeliveryChoice = selected
      ? { kind: 'saved', addressId: selected.id, phone: phone ?? selected.phone }
      : { kind: 'typed', form, save: willSave };
    const invalid = validateDelivery(delivery);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      const orderId = await placeOrder(cart.lines, delivery, totals.totalCents);
      // The order exists now; the cart is done whether or not this payment attempt
      // succeeds, because a failed payment is retried from the order screen (Q4).
      dispatch({ type: 'clear' });
      // A first address was saved as the default, or a saved one was marked as used.
      void queryClient.invalidateQueries({ queryKey: ['addresses'] });
      const result = await pay(orderId).catch(() => 'cancelled' as const);
      // When Stripe accepted the card, the order screen opens on "Confirming payment…".
      router.replace({
        pathname: '/customer/order/[id]',
        params: result === 'paid' ? { id: orderId, confirming: '1' } : { id: orderId },
      });
    } catch (e) {
      if (e instanceof UnpaidOrderError) {
        setError('You already have an unpaid order. Pay for it or cancel it in My orders first.');
      } else if (e instanceof CartChangedError) {
        // Q11: prices or stock moved. Bring the cart in line with the live catalog and
        // send the customer back to it, with a list of what changed.
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        const synced = await fetchLiveProducts(cart.lines.map((l) => l.productId))
          .then((products) => syncCart(cart.lines, products))
          .catch(() => null);
        if (synced && synced.changes.length > 0) {
          dispatch({ type: 'replace', lines: synced.lines, changes: synced.changes });
          router.dismissTo('/customer/cart');
        } else {
          setError('Some prices or stock changed. Please review your cart and try again.');
        }
      } else if (e instanceof AddressMissingError) {
        await queryClient.invalidateQueries({ queryKey: ['addresses'] });
        setPicked(null);
        setError('That saved address was deleted. Choose another one and try again.');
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
        {header}
        <Card>
          <Text style={typography.heading}>Delivery</Text>
          {saved.length > 0 ? (
            <View accessibilityRole="radiogroup" style={styles.choices}>
              {saved.map((address) => (
                <ChoiceRow
                  key={address.id}
                  selected={address.id === selected?.id}
                  title={address.label}
                  badge={address.is_default ? 'Default' : undefined}
                  onPress={() => choose(address.id)}
                >
                  <Text style={typography.body}>{address.address}</Text>
                  <Text style={typography.muted}>{address.area}</Text>
                  {address.notes ? (
                    <Text style={typography.muted}>Notes: {address.notes}</Text>
                  ) : null}
                </ChoiceRow>
              ))}
              <ChoiceRow selected={!selected} title="A new address" onPress={() => choose(NEW)} />
            </View>
          ) : null}
          {selected ? (
            <Field
              accessibilityLabel="Phone for this order"
              inputMode="tel"
              label="Phone for this order"
              placeholder="Phone"
              maxLength={30}
              value={phone ?? selected.phone}
              onChangeText={setPhone}
            />
          ) : (
            <>
              <AddressFields value={form} onChange={setForm} showLabel={willSave} />
              {firstAddress ? null : bookFull ? (
                <Text style={typography.muted}>
                  {`You have ${MAX_ADDRESSES} saved addresses — using for this order only`}
                </Text>
              ) : (
                <Checkbox
                  checked={saveNew}
                  label="Save this address"
                  onPress={() => setSaveNew((on) => !on)}
                />
              )}
            </>
          )}
          {firstAddress ? (
            <Text style={typography.caption}>
              This address is saved as your default when you place the order.
            </Text>
          ) : (
            <Link href="/customer/addresses" asChild>
              <Pressable accessibilityRole="link" hitSlop={8} style={styles.manage}>
                <Text style={typography.link}>Manage addresses</Text>
              </Pressable>
            </Link>
          )}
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
  choices: { gap: spacing[2] },
  manage: { alignSelf: 'flex-start' },
});
