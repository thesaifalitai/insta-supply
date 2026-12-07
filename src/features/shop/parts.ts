/** Order a shop's parts so work that needs action comes first. */
const PRIORITY: Record<string, number> = { pending: 0, accepted: 1 };

export function sortParts<T extends { status: string; created_at: string }>(parts: T[]): T[] {
  return [...parts].sort(
    (a, b) =>
      (PRIORITY[a.status] ?? 2) - (PRIORITY[b.status] ?? 2) ||
      b.created_at.localeCompare(a.created_at),
  );
}

/** Add or remove an item id from the "unavailable" selection. */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Accepting with every item unavailable is a rejection in the database too. */
export function acceptLabel(selected: number, total: number): string {
  if (selected === 0) return 'Accept all';
  if (selected === total) return 'Nothing available: reject';
  return `Accept ${total - selected} of ${total}`;
}
