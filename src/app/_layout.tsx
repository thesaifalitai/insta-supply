import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

/** Root navigator. Auth gating and role-based routing are added in step 2. */
export default function RootLayout() {
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerTitleAlign: 'center' }} />
    </>
  );
}
