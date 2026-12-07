import { type AddressForm, validateAddress, validatePhone } from '@/features/addresses/addresses';
import type { CartLine } from '@/features/cart/cart';

/** Where an order goes: one of the customer's saved addresses, or an address typed at checkout. */
export type DeliveryChoice =
  | { kind: 'saved'; addressId: string; phone: string }
  | { kind: 'typed'; form: AddressForm; save: boolean };

export function validateDelivery(choice: DeliveryChoice): string | null {
  return choice.kind === 'saved' ? validatePhone(choice.phone) : validateAddress(choice.form);
}

/**
 * The delivery part of what create_order receives. For a saved address only its id and
 * the phone for this order are sent: the server copies the address, neighbourhood and
 * notes from the saved row itself.
 */
export function toDeliveryArgs(choice: DeliveryChoice) {
  if (choice.kind === 'saved') {
    return {
      p_address_id: choice.addressId,
      p_delivery_address: '',
      p_delivery_area: '',
      p_delivery_phone: choice.phone.trim(),
    };
  }
  const { form } = choice;
  return {
    p_delivery_address: form.address.trim(),
    p_delivery_area: form.area.trim(),
    p_delivery_phone: form.phone.trim(),
    p_delivery_notes: form.notes.trim(),
    p_address_label: form.label.trim(),
    // Whether to add it to the address book. The server never saves past five, and
    // always saves a customer's first address as their default.
    p_save_address: choice.save,
  };
}

/** What create_order receives: ids and quantities only. Prices are re-read on the server. */
export function toOrderItems(lines: CartLine[]) {
  return lines.map((l) => ({ product_id: l.productId, quantity: l.quantity }));
}

/** create_order tags "your cart is out of date" errors with hint = 'cart_changed'. */
export function isCartChanged(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'cart_changed';
}

/** The server allows one unpaid order per customer (owner decision 5). */
export function isUnpaidOrder(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'unpaid_order';
}
