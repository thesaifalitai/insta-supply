import { Link, Stack } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { BrandTitle, HeaderLink, IconRow, PressableCard } from '@/components/ui';
import { useShops } from '@/features/catalog/api';
import { signOut } from '@/lib/auth';
import { screen, spacing } from '@/theme';

export default function CustomerHome() {
  const shops = useShops();
  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Shops',
          headerTitle: () => <BrandTitle title="Shops" />,
          headerLeft: () => <HeaderLink label="Sign out" icon="log-out" onPress={signOut} />,
        }}
      />
      {shops.data ? (
        <FlatList
          data={shops.data}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <Link href="/customer/orders" asChild>
              <PressableCard style={styles.orders}>
                <IconRow icon="package" title="My orders" />
              </PressableCard>
            </Link>
          }
          renderItem={({ item }) => (
            <Link href={{ pathname: '/customer/shop/[id]', params: { id: item.id } }} asChild>
              <PressableCard>
                <IconRow icon="shopping-bag" title={item.name} subtitle={item.area} />
              </PressableCard>
            </Link>
          )}
        />
      ) : (
        <QueryState isPending={shops.isPending} error={shops.error} onRetry={shops.refetch} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: screen.padding, gap: screen.gap },
  orders: { marginBottom: spacing[1] },
});
