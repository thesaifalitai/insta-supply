import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { QueryState } from '@/components/query-state';
import { MenuButton } from '@/components/side-menu';
import {
  Banner,
  BrandTitle,
  Button,
  Card,
  Divider,
  EmptyState,
  Field,
  Icon,
  IconHeading,
  Pill,
  StatusChip,
  Text,
  typography,
} from '@/components/ui';
import {
  type ActiveOrder,
  useActiveOrder,
  useDriverAction,
  useJobBoard,
} from '@/features/driver/api';
import { attemptsLeft, formatWait, onRoute, waitLeft } from '@/features/driver/rules';
import { useShareLocation } from '@/features/driver/use-share-location';
import { colors, fonts, fontSize, letterSpacing, radius, screen, sizes, spacing } from '@/theme';

type Action = ReturnType<typeof useDriverAction>;

/** Driver home: the current order if there is one (Q12: one at a time), else the job board. */
export default function DriverHome() {
  const active = useActiveOrder();
  const board = useJobBoard(active.isSuccess && !active.data);
  const action = useDriverAction();

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: active.data ? 'Current order' : 'Jobs',
          headerTitle: () => <BrandTitle title={active.data ? 'Current order' : 'Jobs'} />,
          headerLeft: () => <MenuButton />,
        }}
      />
      {!active.isSuccess ? (
        <QueryState isPending={active.isPending} error={active.error} onRetry={active.refetch} />
      ) : active.data ? (
        <ActiveOrderView order={active.data} action={action} />
      ) : board.data ? (
        <FlatList
          data={board.data}
          keyExtractor={(j) => j.order_id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<EmptyState>No jobs right now.</EmptyState>}
          renderItem={({ item }) => (
            <Card>
              <Text style={typography.heading}>
                {item.stops} stop{item.stops > 1 ? 's' : ''} → {item.dropoff_area}
              </Text>
              {item.shop_names.map((name, i) => (
                <Text key={name} style={typography.muted}>
                  {name} · {item.shop_areas[i]}
                </Text>
              ))}
              <Button
                label="Accept job"
                disabled={action.isPending}
                onPress={() =>
                  action.mutate(
                    { fn: 'claim_job', args: { p_order: item.order_id } },
                    { onError: (e) => Alert.alert('Could not accept', e.message) },
                  )
                }
              />
            </Card>
          )}
        />
      ) : (
        <QueryState isPending={board.isPending} error={board.error} onRetry={board.refetch} />
      )}
    </View>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function ActiveOrderView({ order, action }: { order: ActiveOrder; action: Action }) {
  const now = useNow();
  const location = useShareLocation(true);
  const run = (fn: string, args: Record<string, unknown>, onDone?: (data: unknown) => void) =>
    action.mutate(
      { fn, args },
      { onSuccess: onDone, onError: (e) => Alert.alert('Something went wrong', e.message) },
    );

  const confirmDrop = () =>
    Alert.alert(
      'Drop this order?',
      'Items you already collected are flagged for recovery. The rest goes back on the board.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Drop',
          style: 'destructive',
          onPress: () => run('drop_job', { p_order: order.id }),
        },
      ],
    );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        <View style={styles.statusRow}>
          <StatusChip status={order.status} />
        </View>
        {location.denied ? (
          <Banner tone="warning">
            {"Location is off. The customer can't see you coming; turn it on in Settings."}
          </Banner>
        ) : null}

        {order.order_parts.filter(onRoute).map((part) => (
          <PartStop key={part.id} part={part} now={now} run={run} busy={action.isPending} />
        ))}

        <Card>
          <IconHeading icon="map-pin">Deliver to</IconHeading>
          <Text style={typography.body}>{order.delivery_address}</Text>
          {order.delivery_notes ? (
            <Text style={typography.muted}>Notes: {order.delivery_notes}</Text>
          ) : null}
          <Pressable
            accessibilityRole="link"
            hitSlop={4}
            style={({ pressed }) => [styles.callLink, pressed && styles.pressed]}
            onPress={() => Linking.openURL(`tel:${order.delivery_phone}`)}
          >
            <Icon name="phone" size={sizes.iconSmall} color={colors.primary.main} />
            <Text style={typography.link}>Call {order.delivery_phone}</Text>
          </Pressable>
          {order.status === 'out_for_delivery' ? (
            <>
              <Divider />
              <DoorActions order={order} now={now} run={run} busy={action.isPending} />
            </>
          ) : null}
        </Card>

        <Button label="I can't finish this order" variant="ghost" onPress={confirmDrop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type Run = (fn: string, args: Record<string, unknown>, onDone?: (data: unknown) => void) => void;

function PartStop({
  part,
  now,
  run,
  busy,
}: {
  part: ActiveOrder['order_parts'][number];
  now: number;
  run: Run;
  busy: boolean;
}) {
  const [code, setCode] = useState('');
  const left = waitLeft(part.arrived_at, now);
  const open = part.status === 'accepted';

  return (
    <Card>
      <View style={styles.row}>
        <Text style={[typography.heading, styles.flex]}>{part.shops.name}</Text>
        <StatusChip status={part.status} />
      </View>
      {part.shops.shop_locations ? (
        <Text style={typography.muted}>{part.shops.shop_locations.address}</Text>
      ) : null}
      {part.order_items
        .filter((i) => !i.refunded)
        .map((i) => (
          <Text key={i.id} style={typography.body}>
            {i.quantity} × {i.name}
          </Text>
        ))}
      {open && left === null ? (
        <Button
          label="I'm at the shop"
          disabled={busy}
          onPress={() => run('arrive_at_shop', { p_part: part.id })}
        />
      ) : null}
      {open && left !== null ? (
        <>
          <Field
            accessibilityLabel="Pickup code"
            inputMode="numeric"
            label="Pickup code"
            maxLength={4}
            placeholder="4-digit code from the shop"
            value={code}
            onChangeText={setCode}
            style={styles.codeInput}
          />
          <Button
            label="Confirm pickup"
            disabled={busy || code.length !== 4}
            onPress={() =>
              run('confirm_pickup', { p_part: part.id, p_code: code }, (ok) => {
                setCode('');
                if (ok === false) {
                  const remaining = attemptsLeft(part.code_attempts + 1);
                  Alert.alert(
                    'Wrong code',
                    remaining > 0
                      ? `${remaining} tries left.`
                      : 'Too many tries. This pickup has been cancelled and refunded.',
                  );
                }
              })
            }
          />
          <Button
            label={left > 0 ? `Not ready? Wait ${formatWait(left)}` : 'Shop not ready: skip it'}
            disabled={busy || left > 0}
            variant="secondary"
            onPress={() => run('fail_pickup', { p_part: part.id })}
          />
        </>
      ) : null}
    </Card>
  );
}

function DoorActions({
  order,
  now,
  run,
  busy,
}: {
  order: ActiveOrder;
  now: number;
  run: Run;
  busy: boolean;
}) {
  // Items the driver flags at the door (Q16): wrong or damaged are refunded.
  const [flags, setFlags] = useState<Record<string, 'wrong' | 'damaged'>>({});
  const left = waitLeft(order.door_arrived_at, now);
  const items = order.order_parts
    .filter((p) => p.status === 'picked_up')
    .flatMap((p) => p.order_items.filter((i) => !i.refunded));

  // Sent with a delivery and with a refusal alike: a flagged item is refunded either way.
  const flagList = Object.entries(flags).map(([item_id, flag]) => ({ item_id, flag }));

  const cycle = (id: string) =>
    setFlags((f) => {
      const next = { ...f };
      if (!f[id]) next[id] = 'wrong';
      else if (f[id] === 'wrong') next[id] = 'damaged';
      else delete next[id];
      return next;
    });

  if (left === null) {
    return (
      <Button
        label="I'm at the door"
        disabled={busy}
        onPress={() => run('arrive_at_door', { p_order: order.id })}
      />
    );
  }
  return (
    <>
      <Text style={typography.caption}>
        Tap an item to flag it wrong, then damaged, then clear.
      </Text>
      {items.map((i) => (
        <Pressable
          key={i.id}
          accessibilityRole="button"
          onPress={() => cycle(i.id)}
          style={({ pressed }) => [
            styles.doorItem,
            flags[i.id] && styles.doorItemFlagged,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[typography.body, styles.flex]}>
            {i.quantity} × {i.name}
          </Text>
          {flags[i.id] ? (
            <Pill
              label={flags[i.id]}
              tone={flags[i.id] === 'wrong' ? 'error' : 'warning'}
              capitalize
            />
          ) : null}
        </Pressable>
      ))}
      <Button
        label="Delivered"
        disabled={busy}
        onPress={() => run('complete_delivery', { p_order: order.id, p_flags: flagList })}
      />
      <Button
        label={left > 0 ? `No answer? Wait ${formatWait(left)}` : 'Customer absent or refused'}
        disabled={busy || left > 0}
        variant="secondary"
        onPress={() => run('fail_delivery', { p_order: order.id, p_flags: flagList })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: screen.padding, gap: screen.gap },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
  },
  callLink: {
    minHeight: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    alignSelf: 'flex-start',
  },
  codeInput: {
    fontSize: fontSize['2xl'],
    fontFamily: fonts.bold,
    letterSpacing: letterSpacing.codeInput,
    textAlign: 'center',
  },
  doorItem: {
    minHeight: sizes.control,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.control,
  },
  doorItemFlagged: { backgroundColor: colors.error.surface, borderColor: colors.error.main },
  pressed: { opacity: 0.85 },
});
