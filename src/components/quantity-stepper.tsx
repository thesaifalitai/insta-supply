import { Pressable, StyleSheet, View } from 'react-native';

import { Text, typography } from '@/components/ui';
import { colors, fontSize, radius, sizes, spacing } from '@/theme';

/** Compact − n + control. Hides the minus and count when the quantity is zero. */
export function QuantityStepper({
  label,
  quantity,
  canAdd,
  onAdd,
  onRemove,
}: {
  label: string;
  quantity: number;
  canAdd: boolean;
  onAdd: () => void;
  onRemove: () => void;
}) {
  return (
    <View style={styles.row}>
      {quantity > 0 ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove one ${label}`}
            hitSlop={4}
            onPress={onRemove}
            style={({ pressed }) => [styles.button, styles.minus, pressed && styles.pressed]}
          >
            <Text style={[styles.symbol, styles.minusSymbol]}>−</Text>
          </Pressable>
          <Text style={[typography.label, styles.count]}>{quantity}</Text>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add one ${label}`}
        accessibilityState={{ disabled: !canAdd }}
        disabled={!canAdd}
        hitSlop={4}
        onPress={onAdd}
        style={({ pressed }) => [
          styles.button,
          styles.plus,
          pressed && canAdd && styles.pressed,
          !canAdd && styles.disabled,
        ]}
      >
        <Text style={[styles.symbol, styles.plusSymbol]}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  button: {
    width: sizes.stepper,
    height: sizes.stepper,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minus: { backgroundColor: colors.primary.surface },
  plus: { backgroundColor: colors.primary.main },
  pressed: { opacity: 0.85 },
  disabled: { backgroundColor: colors.text.disabled },
  symbol: { fontSize: fontSize.xl, fontWeight: '600' },
  minusSymbol: { color: colors.primary.dark },
  plusSymbol: { color: colors.text.inverse },
  count: { minWidth: sizes.stepperCountMinWidth, textAlign: 'center' },
});
