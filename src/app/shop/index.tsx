import { Stack } from 'expo-router';

import { RoleHome } from '@/components/role-home';

export default function ShopHome() {
  return (
    <>
      <Stack.Screen options={{ title: 'InstaSupply' }} />
      <RoleHome title="Shop home" />
    </>
  );
}
