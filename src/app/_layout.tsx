import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { stackOptions } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';
import { usePushRegistration } from '@/lib/push';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

/**
 * Each role's screens are only registered while the signed-in user has that role, so
 * a customer can never navigate to a shop or driver screen (the database enforces
 * the same boundary with RLS; this is the UI side of it).
 */
function RootNavigator() {
  const { loading, session, profile } = useAuth();
  usePushRegistration(Boolean(session));
  const insets = useSafeAreaInsets();
  // If the font fails to load the app still opens, in the system font.
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });
  const ready = !loading && (fontsLoaded || fontError !== null);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  const role = profile?.role;
  return (
    <Stack
      screenOptions={{
        ...stackOptions,
        // Every screen ends above the phone's navigation bar instead of running under it.
        contentStyle: [stackOptions.contentStyle, { paddingBottom: insets.bottom }],
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in', headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account', headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && !profile}>
        <Stack.Screen name="no-access" options={{ title: 'No access' }} />
      </Stack.Protected>
      <Stack.Protected guard={role === 'customer'}>
        <Stack.Screen name="customer" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={role === 'shop'}>
        <Stack.Screen name="shop" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={role === 'driver'}>
        <Stack.Screen name="driver" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </AuthProvider>
    </QueryClientProvider>
  );
}
