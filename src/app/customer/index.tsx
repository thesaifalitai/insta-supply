import { Link, Stack } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { QueryState } from '@/components/query-state';
import { useShops } from '@/features/catalog/api';
import { signOut } from '@/lib/auth';

export default function CustomerHome() {
  const shops = useShops();
  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Shops',
          headerTitle: () => (
            <Link href="/customer/orders" style={styles.link}>
              Shops · My orders
            </Link>
          ),
          headerLeft: () => (
            <Pressable accessibilityRole="button" onPress={signOut}>
              <Text style={styles.link}>Sign out</Text>
            </Pressable>
          ),
        }}
      />
      {shops.data ? (
        <FlatList
          data={shops.data}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/customer/shop/[id]', params: { id: item.id } }} asChild>
              <Pressable accessibilityRole="button" style={styles.card}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.area}>{item.area}</Text>
              </Pressable>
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
  list: { padding: 16, gap: 12 },
  card: { padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#ddd' },
  name: { fontSize: 18, fontWeight: '600' },
  area: { fontSize: 14, opacity: 0.6, marginTop: 4 },
  link: { color: '#208AEF', fontSize: 16 },
});
