import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';

import { cartReducer, emptyCart, type CartAction, type CartState } from './cart';

const CartContext = createContext<{ cart: CartState; dispatch: (a: CartAction) => void } | null>(
  null,
);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, dispatch] = useReducer(cartReducer, emptyCart);
  const value = useMemo(() => ({ cart, dispatch }), [cart]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
