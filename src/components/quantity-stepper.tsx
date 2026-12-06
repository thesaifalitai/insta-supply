import { Pressable, StyleSheet, Text, View } from 'react-native';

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
            onPress={onRemove}
            style={styles.button}
          >
            <Text style={styles.symbol}>−</Text>
          </Pressable>
          <Text style={styles.count}>{quantity}</Text>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add one ${label}`}
        accessibilityState={{ disabled: !canAdd }}
        disabled={!canAdd}
        onPress={onAdd}
        style={[styles.button, !canAdd && styles.disabled]}
      >
        <Text style={styles.symbol}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  button: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#208AEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.3 },
  symbol: { fontSize: 18, color: '#208AEF' },
  count: { minWidth: 20, textAlign: 'center', fontSize: 16 },
});
