import { Field } from '@/components/ui';
import type { AddressForm } from '@/features/addresses/addresses';

/**
 * The five inputs of a delivery address, shared by the address book and by checkout.
 * Address, neighbourhood and phone are required; label and notes are optional.
 */
export function AddressFields({
  value,
  onChange,
  showLabel = true,
}: {
  value: AddressForm;
  onChange: (next: AddressForm) => void;
  /** Off where the address is not kept in the address book, so it has no name to carry. */
  showLabel?: boolean;
}) {
  const set = (key: keyof AddressForm) => (text: string) => onChange({ ...value, [key]: text });
  return (
    <>
      <Field
        accessibilityLabel="Delivery address"
        label="Delivery address"
        placeholder="Delivery address"
        maxLength={200}
        value={value.address}
        onChangeText={set('address')}
      />
      <Field
        accessibilityLabel="Neighbourhood"
        label="Neighbourhood"
        placeholder="Neighbourhood (shown to drivers)"
        maxLength={80}
        value={value.area}
        onChangeText={set('area')}
      />
      <Field
        accessibilityLabel="Phone"
        inputMode="tel"
        label="Phone"
        placeholder="Phone"
        maxLength={30}
        value={value.phone}
        onChangeText={set('phone')}
      />
      {showLabel ? (
        <Field
          accessibilityLabel="Label"
          label="Label (optional)"
          placeholder="Home"
          maxLength={40}
          value={value.label}
          onChangeText={set('label')}
        />
      ) : null}
      <Field
        accessibilityLabel="Delivery notes"
        label="Delivery notes (optional)"
        placeholder="Buzzer, unit, where to leave it"
        maxLength={300}
        multiline
        value={value.notes}
        onChangeText={set('notes')}
      />
    </>
  );
}
