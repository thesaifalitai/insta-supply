import { Stack } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { AmountRow, Button, Card, Divider, StatusChip, Text, typography } from '@/components/ui';
import { useRespondClaim, useShopMoney } from '@/features/shop/api';
import { formatCents } from '@/lib/money';
import { colors, fontSize, screen, spacing } from '@/theme';

const KIND_LABEL: Record<string, string> = {
  handover_credit: 'Handed to driver',
  wrong_item_debit: 'Wrong item',
  missing_item_debit: 'Missing item',
};

/** Balance from the append-only ledger, and customer claims to review. */
export default function ShopMoney() {
  const money = useShopMoney();
  const respond = useRespondClaim();
  // Rendered while loading too, so the header never falls back to the route's file name.
  const header = <Stack.Screen options={{ title: 'Money and claims' }} />;
  if (!money.data) {
    return (
      <>
        {header}
        <QueryState isPending={money.isPending} error={money.error} onRetry={money.refetch} />
      </>
    );
  }
  const balance = money.data.ledger.reduce((sum, e) => sum + e.amount_cents, 0);
  const answer = (claimId: string, confirm: boolean) =>
    respond.mutate(
      { claimId, confirm },
      { onError: (e) => Alert.alert('Could not send', e.message) },
    );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {header}
      <Card style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>Owed to you</Text>
        <Text style={styles.balance}>{formatCents(balance)}</Text>
      </Card>

      <Text style={[typography.heading, styles.section]}>Claims</Text>
      {money.data.claims.length === 0 ? (
        <Card>
          <Text style={typography.muted}>No claims.</Text>
        </Card>
      ) : null}
      {money.data.claims.map((c) => (
        <Card key={c.id}>
          <View style={styles.row}>
            <Text style={[typography.label, styles.flex]}>
              {c.order_items.quantity} × {c.order_items.name}: {c.kind}
            </Text>
            <StatusChip status={c.status} />
          </View>
          {c.note ? <Text style={typography.muted}>“{c.note}”</Text> : null}
          {c.status === 'open' ? (
            <>
              <Text style={typography.caption}>No answer within 24 hours counts as accepted.</Text>
              <View style={styles.actions}>
                <Button
                  label="Dispute"
                  variant="secondary"
                  disabled={respond.isPending}
                  onPress={() => answer(c.id, false)}
                  style={styles.flex}
                />
                <Button
                  label="Accept and refund"
                  disabled={respond.isPending}
                  onPress={() => answer(c.id, true)}
                  style={styles.flex}
                />
              </View>
            </>
          ) : null}
        </Card>
      ))}

      <Text style={[typography.heading, styles.section]}>Ledger</Text>
      <Card>
        {money.data.ledger.length === 0 ? <Text style={typography.muted}>Nothing yet.</Text> : null}
        {money.data.ledger.map((e, i) => (
          <View key={e.id}>
            {i > 0 ? <Divider /> : null}
            <AmountRow label={KIND_LABEL[e.kind] ?? e.kind} value={formatCents(e.amount_cents)} />
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: screen.padding, gap: screen.gap },
  balanceCard: { backgroundColor: colors.primary.main, borderColor: colors.primary.main },
  balanceLabel: { color: colors.text.inverse, fontSize: fontSize.sm },
  balance: { color: colors.text.inverse, fontSize: fontSize['3xl'], fontWeight: '700' },
  section: { marginTop: spacing[2] },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
  },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing[2] },
});
