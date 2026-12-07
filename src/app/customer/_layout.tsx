import { StripeProvider } from '@stripe/stripe-react-native';
import { Link, Stack } from 'expo-router';

import { HeaderLink, stackOptions } from '@/components/ui';
import { CartProvider, useCart } from '@/features/cart/cart-context';
import { itemCount } from '@/features/cart/cart';
import { env } from '@/lib/env';

function CartButton() {
  const { cart } = useCart();
  const count = itemCount(cart.lines);
  return (
    <Link href="/customer/cart" asChild>
      <HeaderLink
        label={`Cart (${count})`}
        icon="shopping-cart"
        accessibilityLabel={`Cart, ${count} items`}
      />
    </Link>
  );
}

export default function CustomerLayout() {
  return (
    <StripeProvider publishableKey={env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ''}>
      <CartProvider>
        <Stack screenOptions={{ ...stackOptions, headerRight: () => <CartButton /> }} />
      </CartProvider>
    </StripeProvider>
  );
}
