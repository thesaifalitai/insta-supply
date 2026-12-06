import { formatCents } from '@/lib/money';

describe('formatCents', () => {
  it.each([
    [0, '$0.00'],
    [79, '$0.79'],
    [500, '$5.00'],
    [123456, '$1234.56'],
    [-250, '-$2.50'],
  ])('%i cents -> %s', (cents, text) => expect(formatCents(cents)).toBe(text));
});
