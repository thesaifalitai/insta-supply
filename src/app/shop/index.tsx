import { Link, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { type ShopPart, useRespond, useShopParts } from '@/features/shop/api';
import { acceptLabel, sortParts, toggleId } from '@/features/shop/parts';
import { signOut } from '@/lib/auth';
import { formatCents } from '@/lib/money';

/** The shop's incoming parts: answer new ones, show the pickup code for accepted ones. */
export default function ShopHome() {
  const parts = useShopParts();
  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Orders',
          headerLeft: () => (
            <Pressable accessibilityRole="button" onPress={signOut}>
              <Text style={styles.link}>Sign out</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Link href="/shop/money" style={styles.link}>
              Money
            </Link>
          ),
        }}
      />
      {parts.data ? (
        <FlatList
          data={sortParts(parts.data)}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>No orders yet.</Text>}
          renderItem={({ item }) => <PartCard part={item} />}
        />
      ) : (
        <QueryState isPending={parts.isPending} error={parts.error} onRetry={parts.refetch} />
      )}
    </View>
  );
}

function PartCard({ part }: { part: ShopPart }) {
  const respond = useRespond();
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const pending = part.status === 'pending';

  function submit(accept: boolean) {
    respond.mutate(
      { partId: part.id, accept, unavailable: accept ? unavailable : [] },
      { onError: (e) => Alert.alert('Could not send', e.message) },
    );
  }

  function confirmReject() {
    Alert.alert('Reject this order?', 'The customer is refunded for your items.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => submit(false) },
    ]);
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>
          {part.customer_label} · #{part.order_id.slice(0, 8)}
        </Text>
        <Text style={styles.status}>{part.status.replaceAll('_', ' ')}</Text>
      </View>

      {part.order_items.map((item) => {
        const off = unavailable.includes(item.id) || item.flag === 'unavailable';
        const row = (
          <View style={styles.item}>
            <Text style={[styles.itemName, off && styles.off]}>
              {item.quantity} × {item.name}
            </Text>
            <Text style={off ? styles.off : undefined}>
              {formatCents(item.unit_price_cents * item.quantity)}
            </Text>
          </View>
        );
        return pending ? (
          <Pressable
            key={item.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: off }}
            accessibilityLabel={`${item.name} unavailable`}
            onPress={() => setUnavailable((ids) => toggleId(ids, item.id))}
          >
            {row}
          </Pressable>
        ) : (
          <View key={item.id}>{row}</View>
        );
      })}

      {pending ? (
        <>
          <Text style={styles.hint}>Tap an item to mark it unavailable.</Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={respond.isPending}
              onPress={confirmReject}
              style={[styles.button, styles.reject]}
            >
              <Text style={styles.rejectText}>Reject</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={respond.isPending}
              onPress={() => submit(true)}
              style={[styles.button, styles.accept]}
            >
              <Text style={styles.acceptText}>
                {acceptLabel(unavailable.length, part.order_items.length)}
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {part.status === 'accepted' && part.part_codes ? (
        <View style={styles.codeBox}>
          <Text>Show this code to the driver</Text>
          <Text
            accessibilityLabel={`Pickup code ${part.part_codes.pickup_code.split('').join(' ')}`}
            style={styles.code}
          >
            {part.part_codes.pickup_code}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', opacity: 0.6, marginTop: 24 },
  link: { color: '#208AEF', fontSize: 16 },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 8 },
  header: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '600' },
  status: { textTransform: 'capitalize', opacity: 0.7 },
  item: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  itemName: { flex: 1 },
  off: { textDecorationLine: 'line-through', opacity: 0.5 },
  hint: { fontSize: 13, opacity: 0.6 },
  actions: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, padding: 12, borderRadius: 8, alignItems: 'center' },
  reject: { borderWidth: 1, borderColor: '#b00020' },
  rejectText: { color: '#b00020', fontWeight: '600' },
  accept: { backgroundColor: '#208AEF' },
  acceptText: { color: '#fff', fontWeight: '600' },
  codeBox: { alignItems: 'center', padding: 12, backgroundColor: '#f2f7ff', borderRadius: 8 },
  code: { fontSize: 40, fontWeight: '800', letterSpacing: 8 },
});
