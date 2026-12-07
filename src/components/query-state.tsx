import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Banner, Button } from '@/components/ui';
import { colors, spacing } from '@/theme';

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
        <ActivityIndicator color={colors.primary.main} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Banner tone="error">{`Could not load: ${error.message}`}</Banner>
        <Button label="Try again" variant="secondary" onPress={onRetry} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', gap: spacing[3], padding: spacing[6] },
});
