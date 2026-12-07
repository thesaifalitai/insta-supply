import { Link, Stack } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { HeaderLink, PressableCard, Text, typography, BrandTitle } from '@/components/ui';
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
          headerLeft: () => <HeaderLink label="Sign out" onPress={signOut} />,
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
                <Text style={typography.label}>My orders</Text>
                <Text style={[typography.heading, typography.link]}>›</Text>
              </PressableCard>
            </Link>
          }
          renderItem={({ item }) => (
            <Link href={{ pathname: '/customer/shop/[id]', params: { id: item.id } }} asChild>
              <PressableCard>
                <Text style={typography.heading}>{item.name}</Text>
                <Text style={typography.muted}>{item.area}</Text>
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
  orders: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing[1],
  },
});
