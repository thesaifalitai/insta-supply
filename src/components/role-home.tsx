import { Pressable, StyleSheet, Text, View } from 'react-native';

import { signOut, useAuth } from '@/lib/auth';

/** Placeholder home for each role until its real screens land in later steps. */
export function RoleHome({ title }: { title: string }) {
  const { profile } = useAuth();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>Signed in as {profile?.full_name}</Text>
      <Pressable accessibilityRole="button" onPress={signOut} style={styles.button}>
        <Text style={styles.buttonText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { fontSize: 24, fontWeight: '700' },
  subtitle: { fontSize: 16, opacity: 0.7 },
  button: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 8, borderWidth: 1 },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
