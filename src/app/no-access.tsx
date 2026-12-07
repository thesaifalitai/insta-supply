import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { RoleHome } from '@/components/role-home';
import { Banner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { spacing } from '@/theme';

/**
 * Shown when an account exists but has no customer, shop or driver role. A profile that
 * could not be loaded (no connection, say) lands here too: that one gets a retry, because
 * the account may well have a role.
 */
export default function NoAccess() {
  const { profileError, retryProfile } = useAuth();
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: profileError ? 'InstaSupply' : 'No access' }} />
      {profileError ? (
        <QueryState isPending={false} error={profileError} onRetry={retryProfile} />
      ) : (
        <Banner tone="warning">This account has no role in InstaSupply yet.</Banner>
      )}
      <RoleHome title="" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4] },
});
