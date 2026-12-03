import type { EntityManager, Repository } from "typeorm";
import { Item } from "../entities/item.entity";

/**
 * Where needed items sit in their list.
 *
 * Items are shown in (sort_order ASC, created_at DESC, id ASC) order, here and
 * in the app (`features/sync/apply.ts`). Every change to `sort_order` gives the
 * row a new sync version, so every member downloads it again. To keep that
 * cheap, sort values are spaced out: an item that is added or moved takes a
 * value between its new neighbours, and only that row changes. When a spot
 * gets crowded, the rows right around it are spread out again (see planOrder).
 *
 * Values stay within 1..2^31-1 (the column is an int) and start high, at 2^30:
 * an item the app has not saved yet has no value and sorts as 0, so it shows at
 * the top of the list until the server's answer arrives, as it always has.
 *
 * Every change runs in one transaction under a per-home lock, and a row that
 * joins a list (a new item, an undo, a move) is written in that same
 * transaction. So two changes at the same moment never work from the same
 * stale read, and never see a row that is not placed yet (a new row has the
 * default 0, which would sort above everything).
 */

/** Room left between two neighbours after a renumber. */
export const ORDER_GAP = 65_536;
/** Where a renumbered list starts. Room above 0 for 16k items added on top. */
export const ORDER_BASE = 2 ** 30;
export const ORDER_MAX = 2 ** 31 - 1;

export type Slot = "top" | "after-urgent";
export type Placement = { itemId: string; slot: Slot; listId?: string | null };

/** What the planner needs of a row; `rows` are always in the order shown. */
export type OrderRow = { id: string; sortOrder: number; urgent: boolean; listId?: string | null };

// ---------------------------------------------------------------------------
// Database side
// ---------------------------------------------------------------------------

/** Takes the home's order lock until the caller's transaction ends. */
export async function lockOrder(manager: EntityManager, homeId: string) {
  await manager.query("select pg_advisory_xact_lock(hashtext($1))", [`item-order:${homeId}`]);
}

/**
 * Places items one after another, exactly as if each were placed on its own in
 * that order (so several items sent "to the top" end up in reverse order, as
 * they always have), with one read and one write per list. Runs in the
 * caller's transaction, after its own writes. Answers the new values.
 */
export async function placeWithin(manager: EntityManager, homeId: string, placements: Placement[]) {
  const written = new Map<string, number>();
  if (placements.length === 0) return written;
  await lockOrder(manager, homeId);
  // A placement without a list orders the whole home (callers always name one today).
  const wholeHome = placements.some((placement) => !placement.listId);
  const groups = new Map<string, Placement[]>();
  for (const placement of placements) {
    const key = wholeHome ? "" : (placement.listId as string);
    groups.set(key, [...(groups.get(key) ?? []), placement]);
  }
  for (const [listId, group] of groups) {
    const rows = await neededRows(manager, homeId, listId || undefined);
    let desired = rows;
    for (const placement of group) desired = placeOne(desired, placement.itemId, placement.slot);
    const changes = planOrder(rows, desired, new Set(group.map((placement) => placement.itemId)));
    await writeChanges(manager, changes);
    for (const [id, value] of changes) written.set(id, value);
  }
  return written;
}

/** Places several items, in the order given, right after the list's urgent ones, in the caller's transaction. */
export async function placeAfterUrgentWithin(manager: EntityManager, homeId: string, itemIds: string[], listId: string) {
  if (itemIds.length === 0) return new Map<string, number>();
  await lockOrder(manager, homeId);
  const rows = await neededRows(manager, homeId, listId);
  const changes = planOrder(rows, placeAfterUrgent(rows, itemIds), new Set(itemIds));
  await writeChanges(manager, changes);
  return changes;
}

/** Moves one needed item to the top of its list, or right after the urgent ones. */
export async function placeNeededItem(
  items: Repository<Item>,
  homeId: string,
  itemId: string,
  slot: Slot,
  listId?: string,
) {
  await items.manager.transaction((manager) => placeWithin(manager, homeId, [{ itemId, slot, listId }]));
}

/**
 * Like placeWithin, in a transaction of its own. `before` runs first in the
 * same transaction, under the lock (moving items to another list, for example),
 * so nobody sees those rows before they are placed.
 */
export async function placeNeededSequence(
  items: Repository<Item>,
  homeId: string,
  placements: Placement[],
  before?: (manager: EntityManager) => Promise<unknown>,
) {
  if (placements.length === 0 && !before) return;
  await items.manager.transaction(async (manager) => {
    await lockOrder(manager, homeId);
    if (before) await before(manager);
    await placeWithin(manager, homeId, placements);
  });
}

/** A new needed item, saved and placed in one transaction. */
export async function insertPlaced(items: Repository<Item>, input: Partial<Item> & { homeId: string }, slot: Slot) {
  return items.manager.transaction(async (manager) => {
    await lockOrder(manager, input.homeId);
    const repo = manager.getRepository(Item);
    const item = await repo.save(repo.create(input));
    const written = await placeWithin(manager, item.homeId, [{ itemId: item.id, slot, listId: item.listId }]);
    item.sortOrder = written.get(item.id) ?? item.sortOrder;
    return item;
  });
}

/** Several new needed items, saved and placed (in this order, after the urgent ones) in one transaction. */
export async function insertManyPlaced(items: Repository<Item>, inputs: (Partial<Item> & { homeId: string })[], listId: string) {
  if (inputs.length === 0) return [];
  return items.manager.transaction(async (manager) => {
    await lockOrder(manager, inputs[0].homeId);
    const repo = manager.getRepository(Item);
    const rows = await repo.save(inputs.map((input) => repo.create(input)));
    const written = await placeAfterUrgentWithin(manager, inputs[0].homeId, rows.map((row) => row.id), listId);
    for (const row of rows) row.sortOrder = written.get(row.id) ?? row.sortOrder;
    return rows;
  });
}

/**
 * A new order for some needed items of a home (a drag on the list): the items
 * named take the places those same items held, in the order given. False when
 * an id is repeated or is not a needed item of the home.
 */
export async function applyNeededOrder(items: Repository<Item>, homeId: string, ids: string[]) {
  return items.manager.transaction(async (manager) => {
    await lockOrder(manager, homeId);
    const rows = await neededRows(manager, homeId);
    const desired = reorderInPlace(rows, ids);
    if (!desired) return false;
    // Only the order inside each list is shown, so each list is spaced on its own.
    for (const [current, wanted] of byList(rows, desired)) {
      await writeChanges(manager, planOrder(current, wanted));
    }
    return true;
  });
}

async function neededRows(manager: EntityManager, homeId: string, listId?: string): Promise<OrderRow[]> {
  return manager.getRepository(Item).find({
    select: { id: true, sortOrder: true, urgent: true, listId: true },
    where: { homeId, status: "needed", ...(listId ? { listId } : {}) },
    order: { sortOrder: "ASC", createdAt: "DESC", id: "ASC" },
  });
}

async function writeChanges(manager: EntityManager, changes: Map<string, number>) {
  if (changes.size === 0) return;
  const ids = [...changes.keys()];
  const values = ids.map((id) => changes.get(id) as number);
  await manager.query(
    `update items set sort_order = changes.value
       from unnest($1::uuid[], $2::int[]) as changes(id, value)
      where items.id = changes.id and items.sort_order is distinct from changes.value`,
    [ids, values],
  );
}

// ---------------------------------------------------------------------------
// Pure planning (tested in item-order.spec.ts)
// ---------------------------------------------------------------------------

/** The list with `itemId` moved to the top, or right after the urgent ones. */
export function placeOne<T extends OrderRow>(rows: T[], itemId: string, slot: Slot): T[] {
  const current = rows.find((row) => row.id === itemId);
  if (!current) return rows;
  const rest = rows.filter((row) => row.id !== itemId);
  if (slot === "top") return [current, ...rest];
  const index = rest.findIndex((row) => !row.urgent);
  if (index === -1) return [...rest, current];
  return [...rest.slice(0, index), current, ...rest.slice(index)];
}

/** The list with these items, in this order, right after the urgent ones. */
export function placeAfterUrgent<T extends OrderRow>(rows: T[], itemIds: string[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const placing = itemIds.map((id) => byId.get(id)).filter((row): row is T => Boolean(row));
  if (placing.length === 0) return rows;
  const moving = new Set(placing.map((row) => row.id));
  const rest = rows.filter((row) => !moving.has(row.id));
  const index = rest.findIndex((row) => !row.urgent);
  return index === -1 ? [...rest, ...placing] : [...rest.slice(0, index), ...placing, ...rest.slice(index)];
}

/** The items named fill the places they held, in the order given; null if the ids don't fit. */
export function reorderInPlace<T extends OrderRow>(rows: T[], ids: string[]): T[] | null {
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) return null;
  const moving = new Set(ids);
  const queue = ids.map((id) => byId.get(id) as T);
  return rows.map((row) => (moving.has(row.id) ? (queue.shift() as T) : row));
}

/** Pairs of (current, desired) rows for each list, both in their own order. */
export function byList<T extends OrderRow>(rows: T[], desired: T[]): [T[], T[]][] {
  const current = new Map<string, T[]>();
  const wanted = new Map<string, T[]>();
  for (const row of rows) current.set(row.listId ?? "", [...(current.get(row.listId ?? "") ?? []), row]);
  for (const row of desired) wanted.set(row.listId ?? "", [...(wanted.get(row.listId ?? "") ?? []), row]);
  return [...current.keys()].map((key) => [current.get(key) as T[], wanted.get(key) ?? []]);
}

/**
 * New sort values that turn `current` into `desired` (the same rows) while
 * changing as few rows as possible. Answers only the rows whose value changes.
 *
 * The longest run of rows already in the right relative order keeps its
 * values (the anchors); the others take values spaced between their new
 * neighbours. Rows in `mustMove` are never anchors, so a placed item always
 * gets a value of its own (a new item arrives with the default 0).
 *
 * When neighbours have no room left between them, the rows around the spot are
 * spread out again: a window that doubles in size until its rows fit with at
 * least MIN_STEP between them. Adds keep landing in the same spot (right after
 * the urgent items), so this keeps each one to a few rows instead of the whole
 * list. Only when the window covers the whole list is it renumbered from scratch.
 */
export function planOrder(current: OrderRow[], desired: OrderRow[], mustMove: Set<string> = new Set()) {
  const changes = new Map<string, number>();
  const count = desired.length;
  if (count === 0) return changes;
  if (mustMove.size === 0 && sameOrder(current, desired)) return changes;

  const position = new Map(current.map((row, index) => [row.id, index]));
  const anchors = longestIncreasing(desired.map((row) => (mustMove.has(row.id) ? -1 : (position.get(row.id) as number))));
  const values = new Map<string, number>();
  const valueBefore = (index: number) => (index > 0 ? (values.get(desired[index - 1].id) as number) : null);

  let at = 0;
  while (at < count) {
    if (anchors.has(at)) {
      values.set(desired[at].id, desired[at].sortOrder);
      at += 1;
      continue;
    }
    let end = at;
    while (end < count && !anchors.has(end)) end += 1;
    const run = desired.slice(at, end);
    const placed = valuesBetween(
      run,
      valueBefore(at),
      end < count ? desired[end].sortOrder : null,
      run.some((row) => mustMove.has(row.id)),
    );
    if (placed) {
      run.forEach((row, index) => values.set(row.id, placed[index]));
      at = end;
      continue;
    }

    // No room: spread a widening window of rows around the run.
    for (let reach = 1; ; reach *= 2) {
      const from = Math.max(0, at - reach);
      let to = Math.min(count, end + reach);
      // The window ends on an anchor (its value bounds the window) or at the end.
      while (to < count && !anchors.has(to)) to += 1;
      if (from === 0 && to === count) {
        const spaced = spacedValues(count);
        desired.forEach((row, index) => values.set(row.id, spaced[index]));
        at = count;
        break;
      }
      const low = from > 0 ? (values.get(desired[from - 1].id) as number) : 0;
      const high = to < count ? desired[to].sortOrder : ORDER_MAX + 1;
      const step = Math.floor((high - low) / (to - from + 1));
      if (step >= MIN_STEP) {
        for (let index = from; index < to; index += 1) values.set(desired[index].id, low + step * (index - from + 1));
        at = to;
        break;
      }
    }
  }

  for (const row of desired) {
    const value = values.get(row.id) as number;
    if (value !== row.sortOrder) changes.set(row.id, value);
  }
  return changes;
}

/** The least room left between rows when a crowded spot is spread out again. */
const MIN_STEP = 1024;

function sameOrder(a: OrderRow[], b: OrderRow[]) {
  return a.length === b.length && a.every((row, index) => row.id === b[index].id);
}

/**
 * Values for a run of rows between two anchors (`low` before, `high` after;
 * null at either end of the list), strictly increasing and strictly between
 * them, within 1..ORDER_MAX. Null when they don't fit.
 */
function valuesBetween(run: OrderRow[], low: number | null, high: number | null, placing: boolean): number[] | null {
  // Strictly above 0 at the top: 0 is what an item not saved yet sorts as.
  const floor = low === null ? 0 : low;
  const ceiling = high === null ? ORDER_MAX + 1 : high;
  // The rows already sit in increasing order inside the gap: leave them be
  // (not for an item being placed, which may still hold the default 0).
  if (!placing && run.every((row, index) => row.sortOrder > floor && row.sortOrder < ceiling && (index === 0 || row.sortOrder > run[index - 1].sortOrder))) {
    return run.map((row) => row.sortOrder);
  }
  const count = run.length;
  // At the ends, step one gap away from the neighbour while there's room.
  if (low === null && high !== null && high - ORDER_GAP * count > 0) {
    return run.map((_, index) => high - ORDER_GAP * (count - index));
  }
  if (high === null && low !== null && low + ORDER_GAP * count <= ORDER_MAX) {
    return run.map((_, index) => low + ORDER_GAP * (index + 1));
  }
  if (low === null && high === null) return null;
  // Inside the list, sit one gap above the next row while there's plenty of
  // room: the next add after the urgent items lands right above this one, so
  // the room below it is kept whole instead of being halved each time.
  if (ceiling - floor > ORDER_GAP * (count + 1)) {
    return run.map((_, index) => ceiling - ORDER_GAP * (count - index));
  }
  const step = Math.floor((ceiling - floor) / (count + 1));
  if (step < 1) return null;
  return run.map((_, index) => floor + step * (index + 1));
}

/** `count` values spread out from ORDER_BASE (closer together for very long lists). */
export function spacedValues(count: number): number[] {
  if (ORDER_BASE + ORDER_GAP * (count - 1) <= ORDER_MAX) {
    return Array.from({ length: count }, (_, index) => ORDER_BASE + ORDER_GAP * index);
  }
  const gap = Math.max(1, Math.floor(ORDER_MAX / (count + 1)));
  return Array.from({ length: count }, (_, index) => gap * (index + 1));
}

/**
 * Indexes of a longest strictly increasing subsequence of `values` (entries of
 * -1 are skipped). Patience sorting, O(n log n).
 */
function longestIncreasing(values: number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, index) => {
    if (value < 0) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]] < value) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) previous[index] = tails[lo - 1];
    tails[lo] = index;
  });
  const kept = new Set<number>();
  let at = tails.length > 0 ? tails[tails.length - 1] : -1;
  while (at !== -1) {
    kept.add(at);
    at = previous[at];
  }
  return kept;
}
