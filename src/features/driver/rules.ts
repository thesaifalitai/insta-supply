/** Waits from DECISIONS.md: 5 minutes at a shop (Q14) and at the door (Q16). */
export const WAIT_MS = 5 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

/** Seconds left before the driver may give up; 0 when allowed; null if not arrived yet. */
export function waitLeft(arrivedAt: string | null, now: number = Date.now()): number | null {
  if (!arrivedAt) return null;
  return Math.max(0, Math.ceil((new Date(arrivedAt).getTime() + WAIT_MS - now) / 1000));
}

export function formatWait(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function attemptsLeft(used: number): number {
  return Math.max(0, MAX_CODE_ATTEMPTS - used);
}

/**
 * Owner decision of 7 December 2026: a shop that rejected or never answered is not on
 * the driver's route. The database already hides those parts from the driver; this
 * keeps the screen right even if such a row arrives.
 */
export function onRoute(part: { status: string }): boolean {
  return part.status !== 'rejected' && part.status !== 'timed_out';
}
