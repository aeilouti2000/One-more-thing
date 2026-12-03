/**
 * Months of purchases the phone loaded from History (for a recap) are kept
 * with the saved copy, so a recap seen once also opens offline. Without a
 * limit they would pile up month after month, and every start reads them all.
 * Kept free of app imports so it can be tested on its own.
 */
export const MAX_SAVED_MONTHS = 6;

export type SavedMonth = {
  id: string;
  /** "YYYY-MM". */
  month: string;
  /** A screen shows it right now. */
  inUse: boolean;
};

/**
 * Which saved months to forget: the oldest ones beyond the limit. One that is
 * on screen is always kept. A forgotten month is simply loaded again when
 * opened.
 */
export function monthsToForget(saved: SavedMonth[], limit = MAX_SAVED_MONTHS): string[] {
  const inUse = saved.filter((entry) => entry.inUse);
  let room = Math.max(0, limit - inUse.length);
  const forget: string[] = [];
  const rest = saved
    .filter((entry) => !entry.inUse)
    .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));
  for (const entry of rest) {
    if (room > 0) room -= 1;
    else forget.push(entry.id);
  }
  return forget;
}
