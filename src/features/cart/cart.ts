/**
 * Cart state: one cart that can hold items from several shops (brief: "A customer fills
 * one cart with items from one shop or from several shops").
 *
 * This is display state only. The server re-reads live prices and stock at checkout and
 * refuses to charge if anything changed (DECISIONS.md: price or stock changes).
 */

/** Flat delivery fee per order, in US cents (DECISIONS.md: delivery fee). Mirrors the server. */
export const DELIVERY_FEE_CENTS = 500;

export type CartLine = {
  productId: string;
  shopId: string;
  shopName: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  /** Stock when the item was last seen; caps the quantity a customer can pick. */
  maxQuantity: number;
};

export type CartState = { lines: CartLine[] };

export type CartAction =
  | { type: 'add'; line: Omit<CartLine, 'quantity'> }
  | { type: 'decrement'; productId: string }
  | { type: 'remove'; productId: string }
  | { type: 'replace'; lines: CartLine[] }
  | { type: 'clear' };

export const emptyCart: CartState = { lines: [] };

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((l) => l.productId === action.line.productId);
      if (!existing) {
        if (action.line.maxQuantity < 1) return state;
        return { lines: [...state.lines, { ...action.line, quantity: 1 }] };
      }
      if (existing.quantity >= action.line.maxQuantity) return state;
      return {
        lines: state.lines.map((l) =>
          l.productId === action.line.productId
            ? { ...l, ...action.line, quantity: l.quantity + 1 }
            : l,
        ),
      };
    }
    case 'decrement':
      return {
        lines: state.lines
          .map((l) => (l.productId === action.productId ? { ...l, quantity: l.quantity - 1 } : l))
          .filter((l) => l.quantity > 0),
      };
    case 'remove':
      return { lines: state.lines.filter((l) => l.productId !== action.productId) };
    case 'replace':
      return { lines: action.lines.filter((l) => l.quantity > 0) };
    case 'clear':
      return emptyCart;
  }
}

export type ShopGroup = {
  shopId: string;
  shopName: string;
  lines: CartLine[];
  subtotalCents: number;
};

/** Groups lines by shop, keeping the order in which shops were first added. */
export function groupByShop(lines: CartLine[]): ShopGroup[] {
  const groups = new Map<string, ShopGroup>();
  for (const line of lines) {
    const group = groups.get(line.shopId) ?? {
      shopId: line.shopId,
      shopName: line.shopName,
      lines: [],
      subtotalCents: 0,
    };
    group.lines.push(line);
    group.subtotalCents += line.unitPriceCents * line.quantity;
    groups.set(line.shopId, group);
  }
  return [...groups.values()];
}

export function cartTotals(lines: CartLine[]) {
  const itemsCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const deliveryFeeCents = lines.length > 0 ? DELIVERY_FEE_CENTS : 0;
  return { itemsCents, deliveryFeeCents, totalCents: itemsCents + deliveryFeeCents };
}

export const itemCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.quantity, 0);
