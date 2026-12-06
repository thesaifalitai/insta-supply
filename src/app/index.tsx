import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

/** Placeholder home screen until sign-in lands in step 2. */
export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'InstaSupply' }} />
      <Text style={styles.title}>InstaSupply</Text>
      <Text style={styles.subtitle}>Local shops, one cart, one delivery.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 16, opacity: 0.7, textAlign: 'center' },
});
