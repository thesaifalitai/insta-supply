import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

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

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null;

  const role = profile?.role;
  return (
    <Stack screenOptions={{ headerTitleAlign: 'center' }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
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
        <StatusBar style="auto" />
        <RootNavigator />
      </AuthProvider>
    </QueryClientProvider>
  );
}
