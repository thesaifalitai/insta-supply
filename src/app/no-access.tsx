import { StyleSheet, View } from 'react-native';

import { RoleHome } from '@/components/role-home';
import { Banner } from '@/components/ui';
import { spacing } from '@/theme';

/** Shown when an account exists but has no customer, shop or driver role. */
export default function NoAccess() {
  return (
    <View style={styles.container}>
      <Banner tone="warning">This account has no role in InstaSupply yet.</Banner>
      <RoleHome title="" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4] },
});
