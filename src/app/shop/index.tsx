import { Link, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import {
  BrandTitle,
  Button,
  Card,
  EmptyState,
  HeaderLink,
  Icon,
  StatusChip,
  Text,
  typography,
} from '@/components/ui';
import { type ShopPart, useRespond, useShopParts } from '@/features/shop/api';
import { acceptLabel, sortParts, toggleId } from '@/features/shop/parts';
import { signOut } from '@/lib/auth';
import { formatCents } from '@/lib/money';
import { colors, fontSize, letterSpacing, radius, screen, sizes, spacing } from '@/theme';

/** The shop's incoming parts: answer new ones, show the pickup code for accepted ones. */
export default function ShopHome() {
  const parts = useShopParts();
  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Orders',
          headerTitle: () => <BrandTitle title="Orders" />,
          headerLeft: () => <HeaderLink label="Sign out" icon="log-out" onPress={signOut} />,
          headerRight: () => (
            <Link href="/shop/money" asChild>
              <HeaderLink label="Money" icon="dollar-sign" />
            </Link>
          ),
        }}
      />
      {parts.data ? (
        <FlatList
          data={sortParts(parts.data)}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<EmptyState>No orders yet.</EmptyState>}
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
  const closed = [
    'delivered',
    'delivery_failed',
    'rejected',
    'timed_out',
    'cancelled',
    'pickup_failed',
    'picked_up',
  ].includes(part.status);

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
    <Card style={closed ? styles.closedCard : undefined}>
      <View style={styles.header}>
        <Text style={[typography.label, styles.headerTitle]}>
          {part.customer_label} · #{part.order_id.slice(0, 8)}
        </Text>
        <StatusChip status={part.status} />
      </View>

      {part.order_items.map((item) => {
        const off = unavailable.includes(item.id) || item.flag === 'unavailable';
        const row = (
          <View style={[styles.item, pending && styles.selectable, off && styles.itemOff]}>
            {pending ? (
              <View style={[styles.checkbox, off && styles.checkboxOff]}>
                {off ? (
                  <Icon name="x" size={sizes.iconSmall - 2} color={colors.text.inverse} />
                ) : null}
              </View>
            ) : null}
            <Text style={[styles.itemName, off && typography.struck]}>
              {item.quantity} × {item.name}
            </Text>
            <Text style={off ? typography.struck : typography.label}>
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
          <Text style={typography.caption}>Tap an item to mark it unavailable.</Text>
          <View style={styles.actions}>
            <Button
              label="Reject"
              variant="danger"
              disabled={respond.isPending}
              onPress={confirmReject}
              style={styles.action}
            />
            <Button
              label={acceptLabel(unavailable.length, part.order_items.length)}
              disabled={respond.isPending}
              onPress={() => submit(true)}
              style={styles.action}
            />
          </View>
        </>
      ) : null}

      {part.status === 'accepted' && part.part_codes ? (
        <View style={styles.codeBox}>
          <Text style={typography.muted}>Show this code to the driver</Text>
          <Text
            accessibilityLabel={`Pickup code ${part.part_codes.pickup_code.split('').join(' ')}`}
            style={styles.code}
          >
            {part.part_codes.pickup_code}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: screen.padding, gap: screen.gap },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
  },
  headerTitle: { flex: 1 },
  closedCard: { backgroundColor: colors.background.muted },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing[2],
    gap: spacing[2],
  },
  selectable: {
    minHeight: sizes.control,
    paddingHorizontal: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.control,
  },
  itemOff: { backgroundColor: colors.error.surface, borderColor: colors.error.main },
  checkbox: {
    width: sizes.checkbox,
    height: sizes.checkbox,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border.strong,
    backgroundColor: colors.background.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOff: {
    borderColor: colors.error.dark,
    backgroundColor: colors.error.main,
  },
  itemName: { flex: 1, fontSize: fontSize.md },
  actions: { flexDirection: 'row', gap: spacing[2] },
  action: { flex: 1 },
  codeBox: {
    alignItems: 'center',
    padding: spacing[4],
    backgroundColor: colors.primary.surface,
    borderWidth: 1,
    borderColor: colors.primary.light,
    borderRadius: radius.lg,
    gap: spacing[1],
  },
  code: {
    fontWeight: '800',
    fontSize: fontSize.display,
    letterSpacing: letterSpacing.code,
    color: colors.primary.dark,
  },
});
