import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

/** Shared loading / error view for react-query screens. */
export function QueryState({
  isPending,
  error,
  onRetry,
}: {
  isPending: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  if (isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>Could not load: {error.message}</Text>
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.button}>
          <Text>Try again</Text>
        </Pressable>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  error: { color: '#b00020', textAlign: 'center' },
  button: { padding: 10, borderWidth: 1, borderRadius: 8 },
});
