import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { QueryState } from '@/components/query-state';
import {
  AmountRow,
  Banner,
  Button,
  Card,
  Divider,
  Icon,
  IconHeading,
  Pill,
  Text,
  type Tone,
  typography,
} from '@/components/ui';
import {
  useCancelOrder,
  useCreateClaim,
  useOrder,
  useOrderDriver,
  usePayOrder,
} from '@/features/checkout/api';
import { canClaim } from '@/features/checkout/claims';
import { paymentLine } from '@/features/order/payment';
import { cancelBanner, droppedBanners, orderSteps, receipt } from '@/features/order/receipt';
import { formatCents } from '@/lib/money';
import { colors, fontSize, radius, screen, sizes, spacing } from '@/theme';

/** How long the screen waits for the payment confirmation before offering to pay again. */
const CONFIRM_WAIT_MS = 30_000;

/** Order tracking (Q19–Q21): steps, live driver, "not coming" banners, receipt and claims. */
export default function OrderScreen() {
  const { id, confirming: justPaid } = useLocalSearchParams<{ id: string; confirming?: string }>();
  // Stripe has accepted the card, but the order is only paid once the webhook says so.
  // Until then (owner decision of 7 December 2026) the screen shows "Confirming payment…"
  // with no way to pay twice or cancel, and after 30 seconds goes back to the retry card.
  const [confirming, setConfirming] = useState(justPaid === '1');
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), CONFIRM_WAIT_MS);
    return () => clearTimeout(timer);
  }, [confirming]);
  const order = useOrder(id, confirming ? 1500 : 5000);
  const inProgress =
    order.data?.status === 'picking_up' || order.data?.status === 'out_for_delivery';
  const driver = useOrderDriver(id, inProgress);
  const pay = usePayOrder();
  const claim = useCreateClaim();
  const cancel = useCancelOrder();
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  // Rendered while loading too, so the header never falls back to the route's file name.
  const header = <Stack.Screen options={{ title: 'Order', headerRight: () => null }} />;

  if (!order.data) {
    return (
      <>
        {header}
        <QueryState isPending={order.isPending} error={order.error} onRetry={order.refetch} />
      </>
    );
  }
  const o = order.data;
  const unpaid = o.status === 'pending_payment' || o.status === 'payment_failed';
  const r = receipt(o);
  const paidWith = paymentLine({
    status: o.status,
    paid_at: o.paid_at,
    method: o.order_payment_methods,
  });
  const claimedIds = o.claims.map((c) => c.item_id);
  const cancelled = cancelBanner(o);
  // The server decides; the button only shows while a cancel can succeed (Q10).
  const canCancel = [
    'pending_payment',
    'payment_failed',
    'awaiting_shops',
    'awaiting_driver',
  ].includes(o.status);

  const hasAlerts = r.failedRefundCents > 0 || droppedBanners(o).length > 0;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {header}

      {unpaid && confirming ? (
        <Card>
          <View accessibilityRole="progressbar" style={styles.step}>
            <ActivityIndicator color={colors.primary.main} />
            <Text style={typography.title}>Confirming payment…</Text>
          </View>
        </Card>
      ) : unpaid ? (
        <Card>
          <Text style={typography.title}>
            {o.status === 'payment_failed' ? 'Payment failed' : 'Waiting for payment'}
          </Text>
          <Button
            label={o.status === 'payment_failed' ? 'Try again' : 'Pay now'}
            disabled={paying}
            onPress={() => {
              // One payment sheet at a time: a second tap while it opens does nothing.
              setPaying(true);
              setError(null);
              pay(id)
                .then((result) => {
                  if (result === 'paid') setConfirming(true);
                  return order.refetch();
                })
                .catch((e: Error) => setError(e.message))
                .finally(() => setPaying(false));
            }}
          />
        </Card>
      ) : o.status === 'cancelled' ? (
        <>
          <Text style={typography.title}>Cancelled</Text>
          {cancelled ? <Banner tone="warning">{cancelled}</Banner> : null}
        </>
      ) : (
        <Card style={styles.steps}>
          {orderSteps(o).map((s) => (
            <View key={s.label} style={styles.step}>
              <View style={[styles.dot, styles[`${s.state}Dot`]]}>
                {s.state === 'done' ? (
                  <Icon name="check" size={sizes.iconSmall - 2} color={colors.text.inverse} />
                ) : null}
              </View>
              <Text style={[styles.stepLabel, styles[s.state]]}>{s.label}</Text>
            </View>
          ))}
          {o.status === 'delivery_failed' ? (
            <Banner tone="error">{"Delivery failed: the driver couldn't reach you."}</Banner>
          ) : null}
        </Card>
      )}
      {error ? <Banner tone="error">{error}</Banner> : null}

      {r.failedRefundCents > 0 ? (
        <Banner tone="error" title="Refund failed — contact support with your order ID">
          {`${formatCents(r.failedRefundCents)} could not be refunded. Order ID: ${o.id}`}
        </Banner>
      ) : null}

      {droppedBanners(o).map((b) => (
        <Banner key={b} tone="warning">
          {b}
        </Banner>
      ))}

      {canCancel ? (
        <Button
          label="Cancel order"
          variant="danger"
          disabled={unpaid && confirming}
          style={hasAlerts ? undefined : styles.cancelGap}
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
        />
      ) : null}

      {inProgress && driver.data ? (
        <Card>
          <IconHeading icon="truck">{`${driver.data.first_name} is on the way`}</IconHeading>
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
            <Text style={typography.muted}>{"Waiting for the driver's location…"}</Text>
          )}
        </Card>
      ) : null}

      <Card>
        <IconHeading icon="map-pin">Deliver to</IconHeading>
        <Text style={typography.body}>{o.delivery_address}</Text>
        <Text style={typography.muted}>{o.delivery_area}</Text>
        <Text style={typography.muted}>{o.delivery_phone}</Text>
        {o.delivery_notes ? <Text style={typography.muted}>Notes: {o.delivery_notes}</Text> : null}
      </Card>

      <Text style={[typography.heading, styles.section]}>Receipt</Text>
      {r.groups.map((g, gi) => {
        const part = o.order_parts[gi];
        return (
          <Card key={part.id}>
            <View style={styles.row}>
              <Text style={typography.label}>{g.shop}</Text>
              <Pill label={g.label} tone={GROUP_TONE[g.label]} />
            </View>
            {part.order_items.map((item, ii) => {
              const line = g.items[ii];
              const claimed = o.claims.find((c) => c.item_id === item.id);
              return (
                <View key={item.id} style={styles.row}>
                  <Text style={[styles.flex, line.refunded && typography.struck]}>
                    {line.quantity} × {line.name}
                    {claimed ? ` · claim ${claimed.status.replaceAll('_', ' ')}` : ''}
                  </Text>
                  {canClaim(item, part.status, o.delivered_at, claimedIds) ? (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={4}
                      style={({ pressed }) => [styles.reportButton, pressed && styles.pressed]}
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
                      <Text style={[typography.link, styles.reportText]}>Report</Text>
                    </Pressable>
                  ) : null}
                  <Text style={line.refunded ? typography.struck : typography.label}>
                    {formatCents(line.cents)}
                  </Text>
                </View>
              );
            })}
          </Card>
        );
      })}
      {claim.error ? <Banner tone="error">{claim.error.message}</Banner> : null}

      <Card>
        {r.paid ? (
          <>
            <AmountRow label="Delivery fee" value={formatCents(r.deliveryFeeCents)} />
            <AmountRow label="Charged" value={formatCents(r.chargedCents)} />
            <AmountRow label="Refunded" value={`−${formatCents(r.refundedCents)}`} />
            {r.pendingRefundCents > 0 ? (
              <Text style={typography.caption}>
                {formatCents(r.pendingRefundCents)} of that is on its way to your card.
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <AmountRow label="Items" value={formatCents(r.itemsCents)} />
            <AmountRow label="Delivery fee" value={formatCents(r.deliveryFeeCents)} />
            <AmountRow label="Order total" value={formatCents(r.totalCents)} />
          </>
        )}
        <Divider />
        <AmountRow label="You paid" value={formatCents(r.netCents)} bold />
      </Card>

      <Card>
        <IconHeading icon="file-text">Order details</IconHeading>
        <AmountRow label="Placed" value={new Date(o.created_at).toLocaleString()} />
        {paidWith ? <AmountRow label="Payment method" value={paidWith} /> : null}
        <View>
          <Text style={typography.muted}>Order ID</Text>
          <Text selectable style={typography.caption}>
            {o.id}
          </Text>
        </View>
      </Card>
    </ScrollView>
  );
}

const GROUP_TONE: Record<string, Tone> = {
  Fulfilled: 'success',
  'Partly refunded': 'warning',
  'Cancelled / Refunded': 'error',
  Cancelled: 'error',
  'In progress': 'info',
  Pending: 'warning',
  Accepted: 'success',
  'Picked up': 'info',
};

const styles = StyleSheet.create({
  container: { padding: screen.padding, gap: screen.gap },
  steps: { gap: spacing[3] },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  dot: {
    width: sizes.stepDot,
    height: sizes.stepDot,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  doneDot: { backgroundColor: colors.success.main, borderColor: colors.success.main },
  currentDot: { backgroundColor: colors.primary.surface, borderColor: colors.primary.main },
  todoDot: { backgroundColor: colors.background.control, borderColor: colors.border.strong },
  stepLabel: { fontSize: fontSize.md },
  done: { color: colors.text.secondary },
  current: { color: colors.primary.dark, fontWeight: '700' },
  todo: { color: colors.text.muted },
  cancelGap: { marginTop: spacing[1] },
  map: {
    height: sizes.mapHeight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  section: { marginTop: spacing[2] },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[3],
  },
  flex: { flex: 1 },
  reportButton: {
    minHeight: sizes.stepper,
    justifyContent: 'center',
    paddingHorizontal: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.primary.surface,
  },
  reportText: { fontSize: fontSize.xs },
  pressed: { opacity: 0.85 },
});
