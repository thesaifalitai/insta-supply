export const CLAIM_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Whether the customer may still report a problem with this item (DECISIONS.md). */
export function canClaim(
  item: { id: string; refunded: boolean },
  partStatus: string,
  deliveredAt: string | null,
  claimedItemIds: string[],
  now: number = Date.now(),
): boolean {
  if (partStatus !== 'delivered' || !deliveredAt || item.refunded) return false;
  if (claimedItemIds.includes(item.id)) return false;
  return now <= new Date(deliveredAt).getTime() + CLAIM_WINDOW_MS;
}
