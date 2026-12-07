import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { Banner, Button, Card, EmptyState, Pill, Text, typography } from '@/components/ui';
import { inCheckoutOrder, MAX_ADDRESSES, type SavedAddress } from '@/features/addresses/addresses';
import { useAddresses, useDeleteAddress, useSetDefaultAddress } from '@/features/addresses/api';
import { screen, spacing } from '@/theme';

/** The customer's address book: add, edit, set the default, delete. Five at most. */
export default function Addresses() {
  const addresses = useAddresses();
  const setDefault = useSetDefaultAddress();
  const remove = useDeleteAddress();
  const [error, setError] = useState<string | null>(null);

  // Rendered while loading too, so the header never falls back to the route's file name.
  const header = <Stack.Screen options={{ title: 'Addresses', headerRight: () => null }} />;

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
  const list = inCheckoutOrder(addresses.data);
  const busy = setDefault.isPending || remove.isPending;
  const failed = (e: Error) => setError(e.message);

  const confirmDelete = (address: SavedAddress) =>
    Alert.alert(
      'Delete this address?',
      `${address.label}: ${address.address}. Orders you already placed keep their address.`,
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setError(null);
            remove.mutate(address.id, { onError: failed });
          },
        },
      ],
    );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {header}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {list.length === 0 ? <EmptyState icon="map-pin">No saved addresses yet.</EmptyState> : null}
      {list.map((address) => (
        <Card key={address.id}>
          <View style={styles.titleRow}>
            <Text style={[typography.heading, styles.grow]}>{address.label}</Text>
            {address.is_default ? <Pill label="Default" tone="info" /> : null}
          </View>
          <Text style={typography.body}>{address.address}</Text>
          <Text style={typography.muted}>{address.area}</Text>
          <Text style={typography.muted}>{address.phone}</Text>
          {address.notes ? <Text style={typography.muted}>Notes: {address.notes}</Text> : null}
          {address.is_default ? null : (
            <Button
              label="Set as default"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setError(null);
                setDefault.mutate(address.id, { onError: failed });
              }}
            />
          )}
          <View style={styles.actions}>
            <Button
              label="Edit"
              variant="secondary"
              style={styles.grow}
              disabled={busy}
              accessibilityLabel={`Edit ${address.label}`}
              onPress={() =>
                router.push({ pathname: '/customer/address', params: { id: address.id } })
              }
            />
            <Button
              label="Delete"
              variant="danger"
              style={styles.grow}
              disabled={busy}
              accessibilityLabel={`Delete ${address.label}`}
              onPress={() => confirmDelete(address)}
            />
          </View>
        </Card>
      ))}
      <Text style={typography.caption}>
        {list.length} of {MAX_ADDRESSES} saved.
      </Text>
      {list.length >= MAX_ADDRESSES ? (
        <Banner tone="info">
          {`You have ${MAX_ADDRESSES} saved addresses, the most you can keep. Delete one to add another.`}
        </Banner>
      ) : (
        <Button label="Add address" onPress={() => router.push('/customer/address')} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: screen.padding, gap: screen.gap },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing[2] },
});
