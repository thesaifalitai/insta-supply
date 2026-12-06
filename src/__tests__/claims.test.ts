import { canClaim } from '@/features/checkout/claims';

describe('canClaim', () => {
  const delivered = '2026-12-07T10:00:00.000Z';
  const at = (h: number) => new Date(delivered).getTime() + h * 3_600_000;
  const item = { id: 'i1', refunded: false };
  it('allows a claim within 24 hours of delivery', () => {
    expect(canClaim(item, 'delivered', delivered, [], at(23))).toBe(true);
  });
  it('closes after 24 hours', () => {
    expect(canClaim(item, 'delivered', delivered, [], at(25))).toBe(false);
  });
  it('refuses refunded, already-claimed or undelivered items', () => {
    expect(canClaim({ ...item, refunded: true }, 'delivered', delivered, [], at(1))).toBe(false);
    expect(canClaim(item, 'delivered', delivered, ['i1'], at(1))).toBe(false);
    expect(canClaim(item, 'picked_up', delivered, [], at(1))).toBe(false);
  });
});
