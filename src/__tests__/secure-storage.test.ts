import { CHUNK_SIZE, createChunkedStorage } from '@/lib/secure-storage';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: jest.fn(async (k: string) => data.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void data.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void data.delete(k)),
  };
}

describe('createChunkedStorage', () => {
  it('round-trips a value larger than one chunk', async () => {
    const store = memoryStore();
    const storage = createChunkedStorage(store);
    const big = 'x'.repeat(CHUNK_SIZE * 2 + 5);
    await storage.setItem('sb-auth-token', big);
    expect(await storage.getItem('sb-auth-token')).toBe(big);
    expect(store.data.get('sb-auth-token.count')).toBe('3');
  });

  it('removes every chunk', async () => {
    const store = memoryStore();
    const storage = createChunkedStorage(store);
    await storage.setItem('k', 'y'.repeat(CHUNK_SIZE + 1));
    await storage.removeItem('k');
    expect(store.data.size).toBe(0);
    expect(await storage.getItem('k')).toBeNull();
  });

  it('treats a partially written value as absent', async () => {
    const store = memoryStore();
    const storage = createChunkedStorage(store);
    await storage.setItem('k', 'z'.repeat(CHUNK_SIZE + 1));
    store.data.delete('k.1');
    expect(await storage.getItem('k')).toBeNull();
  });

  it('replaces a longer old value without leaving stale chunks', async () => {
    const store = memoryStore();
    const storage = createChunkedStorage(store);
    await storage.setItem('k', 'a'.repeat(CHUNK_SIZE * 3));
    await storage.setItem('k', 'short');
    expect(await storage.getItem('k')).toBe('short');
    expect(store.data.has('k.2')).toBe(false);
  });

  it('sanitises keys SecureStore would reject', async () => {
    const store = memoryStore();
    await createChunkedStorage(store).setItem('sb:auth/token', 'v');
    expect(store.data.has('sb_auth_token.count')).toBe(true);
  });
});
