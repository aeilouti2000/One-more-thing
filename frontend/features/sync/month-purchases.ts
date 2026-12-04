import { useQueries } from "@tanstack/react-query";
import { toPurchase, type ItemResponse } from "@/features/items/api/items";
import type { Purchase } from "@/features/items/types/purchase";
import { qk, queryClient, readCache } from "@/features/offline/query-client";
import { monthOfWindowStart, withOlderMonths } from "@/features/sync/apply";
import { monthsToForget } from "@/features/sync/saved-months";
import type { SyncState } from "@/features/sync/types";
import { api } from "@/lib/api";

export { withOlderMonths };

/** "YYYY-MM" of the first month the phone holds itself (last month). */
export function windowMonth(homeId: string) {
  const state = readCache<SyncState>(qk.syncState(homeId));
  return state ? monthOfWindowStart(state.windowStart) : null;
}

/** True when the phone holds that month's purchases itself (this month and last). */
export function monthOnPhone(homeId: string, month: string) {
  const first = windowMonth(homeId);
  return first !== null && month >= first;
}

/** Every purchase of one month from the server, page by page (History endpoint). */
export async function loadMonthPurchases(homeId: string, month: string): Promise<Purchase[]> {
  const items: Purchase[] = [];
  let next: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    const query = `month=${month}&limit=100${next ? `&before=${encodeURIComponent(next)}` : ""}`;
    const answer: { items: ItemResponse[]; next: string | null } = await api.get(
      `/homes/${homeId}/history/purchases?${query}`,
    );
    items.push(...answer.items.map(toPurchase));
    next = answer.next;
    if (!next) break;
  }
  return items;
}

const MONTH_KEY = "monthPurchases";

/** Keeps the saved months to a few recent ones (see saved-months.ts). */
function forgetOldMonths() {
  const cache = queryClient.getQueryCache();
  const queries = cache.findAll({ queryKey: [MONTH_KEY] });
  const forget = new Set(
    monthsToForget(
      queries.map((query) => ({
        id: query.queryHash,
        month: String(query.queryKey[2] ?? ""),
        inUse: query.getObserversCount() > 0,
      })),
    ),
  );
  if (forget.size === 0) return;
  // Removing a query also removes it from the copy saved on the phone.
  for (const query of queries) if (forget.has(query.queryHash)) cache.remove(query);
}

// What earlier runs saved, before anything is on screen.
forgetOldMonths();

/**
 * Purchases of months the phone does not hold, loaded once and kept with the
 * saved copy (so a recap seen once also opens offline). Only the most recent
 * few months stay saved.
 */
export function useOlderMonths(homeId: string | null | undefined, months: string[]): Purchase[] {
  const wanted = homeId ? months.filter((month) => !monthOnPhone(homeId, month)) : [];
  const results = useQueries(
    {
      queries: wanted.map((month) => ({
        queryKey: [MONTH_KEY, homeId, month] as const,
        queryFn: async () => {
          const items = await loadMonthPurchases(homeId as string, month);
          // After this answer is in the cache (and on screen, so it is kept).
          setTimeout(forgetOldMonths, 0);
          return items;
        },
        staleTime: 10 * 60_000,
        enabled: Boolean(homeId),
      })),
    },
    queryClient,
  );
  return results.flatMap((result) => result.data ?? []);
}
