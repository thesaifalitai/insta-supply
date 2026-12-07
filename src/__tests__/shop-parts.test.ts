import { acceptLabel, sortParts, toggleId } from '@/features/shop/parts';

describe('shop part helpers', () => {
  it('puts pending, then accepted, then newest history first', () => {
    const parts = [
      { status: 'delivered', created_at: '2026-01-01' },
      { status: 'accepted', created_at: '2026-01-02' },
      { status: 'pending', created_at: '2026-01-01' },
      { status: 'rejected', created_at: '2026-01-03' },
    ];
    expect(sortParts(parts).map((p) => p.status)).toEqual([
      'pending',
      'accepted',
      'rejected',
      'delivered',
    ]);
  });
  it('toggles ids', () => {
    expect(toggleId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b']);
  });
  it('labels the accept button by how much is available', () => {
    expect(acceptLabel(0, 3)).toBe('Accept all');
    expect(acceptLabel(1, 3)).toBe('Accept 2 of 3');
    expect(acceptLabel(3, 3)).toMatch(/reject/);
  });
});
