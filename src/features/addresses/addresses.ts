import { z } from 'zod';

/** Owner decision 7: at most five saved addresses. The database holds the limit; this is for the screen. */
export const MAX_ADDRESSES = 5;

const PHONE = /^[+\d][\d\s()-]{6,}$/;

export const PhoneSchema = z
  .string()
  .trim()
  .regex(PHONE, 'Enter a valid phone number.')
  .max(30, 'Enter a shorter phone number.');

/**
 * Owner decision 1: address, neighbourhood and phone are required; the label and the
 * delivery notes are optional. An empty label is stored as "Home" by the database.
 */
export const AddressFormSchema = z.object({
  label: z.string().trim().max(40, 'Keep the label under 40 characters.'),
  address: z
    .string()
    .trim()
    .min(5, 'Enter the full delivery address.')
    .max(200, 'Keep the address under 200 characters.'),
  area: z
    .string()
    .trim()
    .min(2, 'Enter the neighbourhood.')
    .max(80, 'Keep the neighbourhood under 80 characters.'),
  phone: PhoneSchema,
  notes: z.string().trim().max(300, 'Keep the delivery notes under 300 characters.'),
});
export type AddressForm = z.infer<typeof AddressFormSchema>;

export const EMPTY_ADDRESS: AddressForm = {
  label: '',
  address: '',
  area: '',
  phone: '',
  notes: '',
};

export function validateAddress(input: AddressForm): string | null {
  const result = AddressFormSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid input.');
}

export function validatePhone(phone: string): string | null {
  const result = PhoneSchema.safeParse(phone);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid input.');
}

export const SavedAddressSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  address: z.string(),
  area: z.string(),
  phone: z.string(),
  notes: z.string(),
  is_default: z.boolean(),
  last_used_at: z.string().nullable(),
  created_at: z.string(),
});
export type SavedAddress = z.infer<typeof SavedAddressSchema>;

/** When an address was last used for an order, or when it was added if it never was. */
function lastTouched(address: SavedAddress): number {
  return new Date(address.last_used_at ?? address.created_at).getTime();
}

/**
 * Owner decision 5: checkout starts on the default address, or on the most recently
 * used or created one when none is marked default.
 */
export function preselectedAddress(addresses: SavedAddress[]): SavedAddress | null {
  const marked = addresses.find((a) => a.is_default);
  if (marked) return marked;
  return addresses.reduce<SavedAddress | null>(
    (latest, a) => (latest && lastTouched(latest) >= lastTouched(a) ? latest : a),
    null,
  );
}

/** The address book in the order checkout offers it: the pre-selected one first, then newest. */
export function inCheckoutOrder(addresses: SavedAddress[]): SavedAddress[] {
  const first = preselectedAddress(addresses);
  return [...addresses].sort((a, b) => {
    if (a.id === first?.id) return -1;
    if (b.id === first?.id) return 1;
    return lastTouched(b) - lastTouched(a);
  });
}

/** The database tags "you already have five" with hint = 'address_limit'. */
export function isAddressLimit(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'address_limit';
}

/** create_order tags a saved address that was deleted meanwhile with hint = 'address_missing'. */
export function isAddressMissing(error: { hint?: string | null } | null | undefined): boolean {
  return error?.hint === 'address_missing';
}
