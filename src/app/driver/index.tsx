import { Stack } from 'expo-router';

import { RoleHome } from '@/components/role-home';

export default function DriverHome() {
  return (
    <>
      <Stack.Screen options={{ title: 'InstaSupply' }} />
      <RoleHome title="Driver home" />
    </>
  );
}
