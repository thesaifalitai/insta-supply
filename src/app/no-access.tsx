import { StyleSheet, Text, View } from 'react-native';

import { RoleHome } from '@/components/role-home';

/** Shown when an account exists but has no customer, shop or driver role. */
export default function NoAccess() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>This account has no role in InstaSupply yet.</Text>
      <RoleHome title="" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 48 },
  text: { fontSize: 16, textAlign: 'center', paddingHorizontal: 24 },
});
