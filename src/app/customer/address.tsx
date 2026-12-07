import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';

import { AddressFields } from '@/components/address-fields';
import { QueryState } from '@/components/query-state';
import { Banner, Button, Card, EmptyState } from '@/components/ui';
import { type AddressForm, EMPTY_ADDRESS, validateAddress } from '@/features/addresses/addresses';
import { useAddresses, useSaveAddress } from '@/features/addresses/api';
import { screen } from '@/theme';

/** Add a saved address, or edit the one named by ?id. */
export default function AddressScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const addresses = useAddresses();
  const existing = id ? addresses.data?.find((a) => a.id === id) : undefined;

  // Rendered in every state, so the header never falls back to the route's file name.
  const header = (
    <Stack.Screen
      options={{ title: id ? 'Edit address' : 'Add address', headerRight: () => null }}
    />
  );

  if (id && !addresses.data) {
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
  if (id && !existing) {
    return (
      <>
        {header}
        <EmptyState icon="map-pin">This address no longer exists.</EmptyState>
      </>
    );
  }
  return (
    <>
      {header}
      <AddressEditor
        id={id}
        initial={
          existing
            ? {
                label: existing.label,
                address: existing.address,
                area: existing.area,
                phone: existing.phone,
                notes: existing.notes,
              }
            : EMPTY_ADDRESS
        }
      />
    </>
  );
}

function AddressEditor({ id, initial }: { id?: string; initial: AddressForm }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveAddress();

  const onSave = () => {
    const invalid = validateAddress(form);
    if (invalid) return setError(invalid);
    setError(null);
    save.mutate(
      { id, form },
      { onSuccess: () => router.back(), onError: (e) => setError(e.message) },
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card>
          <AddressFields value={form} onChange={setForm} />
        </Card>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label="Save address" busy={save.isPending} onPress={onSave} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: screen.padding, gap: screen.gap },
});
