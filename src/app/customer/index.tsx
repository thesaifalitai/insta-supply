import { Stack } from 'expo-router';

import { RoleHome } from '@/components/role-home';

export default function CustomerHome() {
  return (
    <>
      <Stack.Screen options={{ title: 'InstaSupply' }} />
      <RoleHome title="Customer home" />
    </>
  );
}
