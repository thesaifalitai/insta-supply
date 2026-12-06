import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { QueryState } from '@/components/query-state';
import {
  type ActiveOrder,
  useActiveOrder,
  useDriverAction,
  useJobBoard,
} from '@/features/driver/api';
import { attemptsLeft, formatWait, waitLeft } from '@/features/driver/rules';
import { useShareLocation } from '@/features/driver/use-share-location';
import { signOut } from '@/lib/auth';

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
          headerRight: () => (
            <Pressable accessibilityRole="button" onPress={signOut}>
              <Text style={styles.link}>Sign out</Text>
            </Pressable>
          ),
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
          ListEmptyComponent={<Text style={styles.empty}>No jobs right now.</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.title}>
                {item.stops} stop{item.stops > 1 ? 's' : ''} → {item.dropoff_area}
              </Text>
              {item.shop_names.map((name, i) => (
                <Text key={name}>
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
            </View>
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
    <ScrollView contentContainerStyle={styles.list}>
      <Text style={styles.status}>{order.status.replaceAll('_', ' ')}</Text>
      {location.denied ? (
        <Text style={styles.warning}>
          {"Location is off. The customer can't see you coming; turn it on in Settings."}
        </Text>
      ) : null}

      {order.order_parts.map((part) => (
        <PartStop key={part.id} part={part} now={now} run={run} busy={action.isPending} />
      ))}

      <View style={styles.card}>
        <Text style={styles.title}>Deliver to</Text>
        <Text>{order.delivery_address}</Text>
        <Pressable onPress={() => Linking.openURL(`tel:${order.delivery_phone}`)}>
          <Text style={styles.link}>Call {order.delivery_phone}</Text>
        </Pressable>
        {order.status === 'out_for_delivery' ? (
          <DoorActions order={order} now={now} run={run} busy={action.isPending} />
        ) : null}
      </View>

      <Pressable accessibilityRole="button" onPress={confirmDrop} style={styles.dropButton}>
        <Text style={styles.dropText}>{"I can't finish this order"}</Text>
      </Pressable>
    </ScrollView>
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
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>{part.shops.name}</Text>
        <Text style={styles.muted}>{part.status.replaceAll('_', ' ')}</Text>
      </View>
      {part.shops.shop_locations ? <Text>{part.shops.shop_locations.address}</Text> : null}
      {part.order_items
        .filter((i) => !i.refunded)
        .map((i) => (
          <Text key={i.id} style={styles.muted}>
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
          <TextInput
            accessibilityLabel="Pickup code"
            inputMode="numeric"
            maxLength={4}
            placeholder="4-digit code from the shop"
            value={code}
            onChangeText={setCode}
            style={styles.input}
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
            secondary
            onPress={() => run('fail_pickup', { p_part: part.id })}
          />
        </>
      ) : null}
    </View>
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
      <Text style={styles.muted}>Tap an item to flag it wrong, then damaged, then clear.</Text>
      {items.map((i) => (
        <Pressable key={i.id} accessibilityRole="button" onPress={() => cycle(i.id)}>
          <Text>
            {i.quantity} × {i.name} {flags[i.id] ? `(${flags[i.id]})` : ''}
          </Text>
        </Pressable>
      ))}
      <Button
        label="Delivered"
        disabled={busy}
        onPress={() =>
          run('complete_delivery', {
            p_order: order.id,
            p_flags: Object.entries(flags).map(([item_id, flag]) => ({ item_id, flag })),
          })
        }
      />
      <Button
        label={left > 0 ? `No answer? Wait ${formatWait(left)}` : 'Customer absent or refused'}
        disabled={busy || left > 0}
        secondary
        onPress={() => run('fail_delivery', { p_order: order.id })}
      />
    </>
  );
}

function Button({
  label,
  onPress,
  disabled,
  secondary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[secondary ? styles.secondary : styles.primary, disabled && styles.disabled]}
    >
      <Text style={secondary ? styles.secondaryText : styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', opacity: 0.6, marginTop: 24 },
  link: { color: '#208AEF', fontSize: 16 },
  status: { fontSize: 22, fontWeight: '700', textTransform: 'capitalize' },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '600' },
  muted: { opacity: 0.7, textTransform: 'none' },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, fontSize: 18 },
  primary: { backgroundColor: '#208AEF', padding: 12, borderRadius: 8, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '600' },
  secondary: {
    borderWidth: 1,
    borderColor: '#999',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryText: { fontWeight: '600' },
  disabled: { opacity: 0.4 },
  dropButton: { padding: 12, alignItems: 'center' },
  dropText: { color: '#b00020' },
  warning: { color: '#b00020' },
});
