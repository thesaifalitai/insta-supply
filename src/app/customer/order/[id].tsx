import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { QueryState } from '@/components/query-state';
import {
  useCancelOrder,
  useCreateClaim,
  useOrder,
  useOrderDriver,
  usePayOrder,
} from '@/features/checkout/api';
import { canClaim } from '@/features/checkout/claims';
import { cancelBanner, droppedBanners, orderSteps, receipt } from '@/features/order/receipt';
import { formatCents } from '@/lib/money';

/** Order tracking (Q19–Q21): steps, live driver, "not coming" banners, receipt and claims. */
export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  const inProgress =
    order.data?.status === 'picking_up' || order.data?.status === 'out_for_delivery';
  const driver = useOrderDriver(id, inProgress);
  const pay = usePayOrder();
  const claim = useCreateClaim();
  const cancel = useCancelOrder();
  const [error, setError] = useState<string | null>(null);

  if (!order.data) {
    return <QueryState isPending={order.isPending} error={order.error} onRetry={order.refetch} />;
  }
  const o = order.data;
  const unpaid = o.status === 'pending_payment' || o.status === 'payment_failed';
  const r = receipt(o);
  const claimedIds = o.claims.map((c) => c.item_id);
  const cancelled = cancelBanner(o);
  // The server decides; the button only shows while a cancel can succeed (Q10).
  const canCancel = [
    'pending_payment',
    'payment_failed',
    'awaiting_shops',
    'awaiting_driver',
  ].includes(o.status);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Order' }} />

      {unpaid ? (
        <>
          <Text style={styles.status}>
            {o.status === 'payment_failed' ? 'Payment failed' : 'Waiting for payment'}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            onPress={() =>
              pay(id)
                .then(() => order.refetch())
                .catch((e: Error) => setError(e.message))
            }
          >
            <Text style={styles.buttonText}>
              {o.status === 'payment_failed' ? 'Try again' : 'Pay now'}
            </Text>
          </Pressable>
        </>
      ) : o.status === 'cancelled' ? (
        <>
          <Text style={styles.status}>Cancelled</Text>
          {cancelled ? (
            <View accessibilityRole="alert" style={styles.banner}>
              <Text>{cancelled}</Text>
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.steps}>
          {orderSteps(o).map((s) => (
            <Text key={s.label} style={[styles.step, styles[s.state]]}>
              {s.state === 'done' ? '✓ ' : s.state === 'current' ? '● ' : '○ '}
              {s.label}
            </Text>
          ))}
          {o.status === 'delivery_failed' ? (
            <Text style={styles.warning}>{"Delivery failed: the driver couldn't reach you."}</Text>
          ) : null}
        </View>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {canCancel ? (
        <Pressable
          accessibilityRole="button"
          style={styles.secondaryButton}
          onPress={() =>
            Alert.alert('Cancel this order?', undefined, [
              { text: 'Keep it', style: 'cancel' },
              {
                text: 'Cancel order',
                style: 'destructive',
                onPress: () => cancel.mutate(id, { onError: (e: Error) => setError(e.message) }),
              },
            ])
          }
        >
          <Text style={styles.secondaryButtonText}>Cancel order</Text>
        </Pressable>
      ) : null}

      {r.failedRefundCents > 0 ? (
        <View accessibilityRole="alert" style={styles.failed}>
          <Text style={styles.title}>Refund failed — contact support with your order ID</Text>
          <Text>
            {formatCents(r.failedRefundCents)} could not be refunded. Order ID: {o.id}
          </Text>
        </View>
      ) : null}

      {droppedBanners(o).map((b) => (
        <View key={b} accessibilityRole="alert" style={styles.banner}>
          <Text>{b}</Text>
        </View>
      ))}

      {inProgress && driver.data ? (
        <View style={styles.card}>
          <Text style={styles.title}>{driver.data.first_name} is on the way</Text>
          {driver.data.lat !== null && driver.data.lng !== null ? (
            <MapView
              style={styles.map}
              region={{
                latitude: driver.data.lat,
                longitude: driver.data.lng,
                latitudeDelta: 0.02,
                longitudeDelta: 0.02,
              }}
            >
              <Marker
                coordinate={{ latitude: driver.data.lat, longitude: driver.data.lng }}
                title={driver.data.first_name}
              />
            </MapView>
          ) : (
            <Text style={styles.muted}>{"Waiting for the driver's location…"}</Text>
          )}
        </View>
      ) : null}

      <Text style={styles.heading}>Receipt</Text>
      {r.groups.map((g, gi) => {
        const part = o.order_parts[gi];
        return (
          <View key={part.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.title}>{g.shop}</Text>
              <Text style={styles.muted}>{g.label}</Text>
            </View>
            {part.order_items.map((item, ii) => {
              const line = g.items[ii];
              const claimed = o.claims.find((c) => c.item_id === item.id);
              return (
                <View key={item.id} style={styles.row}>
                  <Text style={[styles.flex, line.refunded && styles.refunded]}>
                    {line.quantity} × {line.name}
                    {claimed ? ` · claim ${claimed.status.replaceAll('_', ' ')}` : ''}
                  </Text>
                  {canClaim(item, part.status, o.delivered_at, claimedIds) ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        Alert.alert(`Problem with ${item.name}?`, undefined, [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'It was missing',
                            onPress: () => claim.mutate({ itemId: item.id, kind: 'missing' }),
                          },
                          {
                            text: 'It was wrong',
                            onPress: () => claim.mutate({ itemId: item.id, kind: 'wrong' }),
                          },
                        ])
                      }
                    >
                      <Text style={styles.link}>Report</Text>
                    </Pressable>
                  ) : null}
                  <Text style={line.refunded ? styles.refunded : undefined}>
                    {formatCents(line.cents)}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      })}
      {claim.error ? <Text style={styles.error}>{claim.error.message}</Text> : null}

      <View style={styles.card}>
        <Row label="Delivery fee" value={formatCents(r.deliveryFeeCents)} />
        <Row label="Charged" value={formatCents(r.chargedCents)} />
        <Row label="Refunded" value={`−${formatCents(r.refundedCents)}`} />
        {r.pendingRefundCents > 0 ? (
          <Text style={styles.muted}>
            {formatCents(r.pendingRefundCents)} of that is on its way to your card.
          </Text>
        ) : null}
        <Row label="You paid" value={formatCents(r.netCents)} bold />
      </View>
    </ScrollView>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={bold ? styles.title : undefined}>{label}</Text>
      <Text style={bold ? styles.title : undefined}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  status: { fontSize: 22, fontWeight: '700' },
  steps: { gap: 4 },
  step: { fontSize: 16 },
  done: { opacity: 0.6 },
  current: { fontWeight: '700' },
  todo: { opacity: 0.35 },
  warning: { color: '#b00020', marginTop: 4 },
  banner: { backgroundColor: '#fff4e5', borderRadius: 8, padding: 12 },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 6 },
  map: { height: 200, borderRadius: 8 },
  heading: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  title: { fontWeight: '600' },
  muted: { opacity: 0.7 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  flex: { flex: 1 },
  refunded: { opacity: 0.5, textDecorationLine: 'line-through' },
  link: { color: '#208AEF' },
  button: { backgroundColor: '#208AEF', padding: 14, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#b00020' },
  failed: { backgroundColor: '#fdecea', borderRadius: 8, padding: 12, gap: 4 },
  secondaryButton: {
    borderWidth: 1,
    borderColor: '#b00020',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryButtonText: { color: '#b00020', fontWeight: '600' },
});
