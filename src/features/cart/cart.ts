/**
 * Cart state: one cart that can hold items from several shops (brief: "A customer fills
 * one cart with items from one shop or from several shops").
 *
 * This is display state only. The server re-reads live prices and stock at checkout and
 * refuses to charge if anything changed (DECISIONS.md: price or stock changes).
 */

import { formatCents } from '@/lib/money';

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

export type CartState = {
  lines: CartLine[];
  /** What the last sync with the live catalog changed, shown on the Cart screen. */
  changes: string[];
};

export type CartAction =
  | { type: 'add'; line: Omit<CartLine, 'quantity'> }
  | { type: 'decrement'; productId: string }
  | { type: 'remove'; productId: string }
  | { type: 'replace'; lines: CartLine[]; changes?: string[] }
  | { type: 'clear' };

export const emptyCart: CartState = { lines: [], changes: [] };

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((l) => l.productId === action.line.productId);
      if (!existing) {
        if (action.line.maxQuantity < 1) return state;
        return { lines: [...state.lines, { ...action.line, quantity: 1 }], changes: [] };
      }
      if (existing.quantity >= action.line.maxQuantity) return state;
      return {
        lines: state.lines.map((l) =>
          l.productId === action.line.productId
            ? { ...l, ...action.line, quantity: l.quantity + 1 }
            : l,
        ),
        changes: [],
      };
    }
    case 'decrement':
      return {
        lines: state.lines
          .map((l) => (l.productId === action.productId ? { ...l, quantity: l.quantity - 1 } : l))
          .filter((l) => l.quantity > 0),
        changes: [],
      };
    case 'remove':
      return {
        lines: state.lines.filter((l) => l.productId !== action.productId),
        changes: [],
      };
    case 'replace':
      return {
        lines: action.lines.filter((l) => l.quantity > 0),
        changes: action.changes ?? [],
      };
    case 'clear':
      return emptyCart;
  }
}

/** What the catalog says about a product right now. One that is no longer sold is absent. */
export type LiveProduct = { id: string; price_cents: number; stock: number };

/**
 * Owner decision of 7 December 2026: when checkout finds the cart out of date, bring it
 * in line with the live catalog and say what changed. Prices are updated, a quantity
 * above the stock left is cut down to it, and an item that is out of stock or no longer
 * sold is removed.
 */
export function syncCart(lines: CartLine[], products: LiveProduct[]) {
  const live = new Map(products.map((p) => [p.id, p]));
  const next: CartLine[] = [];
  const changes: string[] = [];
  for (const line of lines) {
    const product = live.get(line.productId);
    if (!product) {
      changes.push(`${line.name}: removed, no longer available.`);
      continue;
    }
    if (product.stock < 1) {
      changes.push(`${line.name}: removed, out of stock.`);
      continue;
    }
    const quantity = Math.min(line.quantity, product.stock);
    if (product.price_cents !== line.unitPriceCents) {
      changes.push(
        `${line.name}: price changed from ${formatCents(line.unitPriceCents)} to ${formatCents(product.price_cents)}.`,
      );
    }
    if (quantity < line.quantity) {
      changes.push(
        `${line.name}: quantity reduced from ${line.quantity} to ${quantity} (only ${product.stock} in stock).`,
      );
    }
    next.push({
      ...line,
      unitPriceCents: product.price_cents,
      maxQuantity: product.stock,
      quantity,
    });
  }
  return { lines: next, changes };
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
