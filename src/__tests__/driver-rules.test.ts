import { attemptsLeft, formatWait, waitLeft } from '@/features/driver/rules';

describe('driver rules', () => {
  const arrived = '2026-12-07T10:00:00.000Z';
  const t = (min: number) => new Date(arrived).getTime() + min * 60_000;
  it('counts down the 5-minute wait', () => {
    expect(waitLeft(null)).toBeNull();
    expect(waitLeft(arrived, t(0))).toBe(300);
    expect(waitLeft(arrived, t(4.5))).toBe(30);
    expect(waitLeft(arrived, t(6))).toBe(0);
  });
  it('formats the wait', () => {
    expect(formatWait(300)).toBe('5:00');
    expect(formatWait(9)).toBe('0:09');
  });
  it('tracks code attempts left', () => {
    expect(attemptsLeft(0)).toBe(5);
    expect(attemptsLeft(4)).toBe(1);
    expect(attemptsLeft(7)).toBe(0);
  });
});
