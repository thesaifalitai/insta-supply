import { StripeProvider } from '@stripe/stripe-react-native';
import { Link, Stack } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { CartProvider, useCart } from '@/features/cart/cart-context';
import { itemCount } from '@/features/cart/cart';
import { env } from '@/lib/env';

function CartButton() {
  const { cart } = useCart();
  const count = itemCount(cart.lines);
  return (
    <Link href="/customer/cart" asChild>
      <Pressable accessibilityRole="button" accessibilityLabel={`Cart, ${count} items`}>
        <Text style={styles.cart}>Cart ({count})</Text>
      </Pressable>
    </Link>
  );
}

export default function CustomerLayout() {
  return (
    <StripeProvider publishableKey={env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ''}>
      <CartProvider>
        <Stack screenOptions={{ headerTitleAlign: 'center', headerRight: () => <CartButton /> }} />
      </CartProvider>
    </StripeProvider>
  );
}

const styles = StyleSheet.create({ cart: { color: '#208AEF', fontSize: 16 } });
