import { StyleSheet, View } from 'react-native';

import { Button, Text, typography } from '@/components/ui';
import { signOut, useAuth } from '@/lib/auth';
import { spacing } from '@/theme';

/** Who is signed in, with a way out. */
export function RoleHome({ title }: { title: string }) {
  const { profile } = useAuth();
  return (
    <View style={styles.container}>
      {title ? <Text style={typography.title}>{title}</Text> : null}
      <Text style={[typography.body, typography.muted]}>Signed in as {profile?.full_name}</Text>
      <Button label="Sign out" variant="secondary" onPress={signOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    padding: spacing[6],
  },
});
