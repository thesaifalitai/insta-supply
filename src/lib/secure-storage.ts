import * as SecureStore from 'expo-secure-store';

/**
 * Storage adapter for the Supabase auth session, backed by the device keychain /
 * keystore. SecureStore values should stay under ~2 KB and a Supabase session can be
 * larger, so each value is split into chunks stored under numbered keys, with the
 * chunk count stored under the base key.
 */
export const CHUNK_SIZE = 1800;

type Store = Pick<typeof SecureStore, 'getItemAsync' | 'setItemAsync' | 'deleteItemAsync'>;

// SecureStore keys may only contain alphanumerics, '.', '-' and '_'.
const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

export function createChunkedStorage(store: Store = SecureStore) {
  const countKey = (key: string) => `${safeKey(key)}.count`;
  const chunkKey = (key: string, i: number) => `${safeKey(key)}.${i}`;

  async function removeItem(key: string): Promise<void> {
    const count = Number((await store.getItemAsync(countKey(key))) ?? 0);
    await Promise.all(
      Array.from({ length: count }, (_, i) => store.deleteItemAsync(chunkKey(key, i))),
    );
    await store.deleteItemAsync(countKey(key));
  }

  async function getItem(key: string): Promise<string | null> {
    const raw = await store.getItemAsync(countKey(key));
    if (raw === null) return null;
    const parts = await Promise.all(
      Array.from({ length: Number(raw) }, (_, i) => store.getItemAsync(chunkKey(key, i))),
    );
    // A missing chunk means a partial write: treat the whole value as absent.
    if (parts.some((p) => p === null)) return null;
    return parts.join('');
  }

  async function setItem(key: string, value: string): Promise<void> {
    await removeItem(key);
    const chunks = value.match(new RegExp(`[\\s\\S]{1,${CHUNK_SIZE}}`, 'g')) ?? [''];
    await Promise.all(chunks.map((c, i) => store.setItemAsync(chunkKey(key, i), c)));
    await store.setItemAsync(countKey(key), String(chunks.length));
  }

  return { getItem, setItem, removeItem };
}
