import { invoiceAnchors, monthOf } from "@/features/items/utils/trips";
import type { Purchase } from "@/features/items/types/purchase";

/** Names compare without case, extra spaces, or Arabic diacritics. */
export function normalizeName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/\s+/g, " ");
}

function boughtMs(item: Purchase) {
  const ms = new Date(item.boughtAt ?? item.createdAt).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function hasCost(item: Purchase): item is Purchase & { cost: number } {
  return typeof item.cost === "number" && Number.isFinite(item.cost);
}

/** Plain pieces (no unit) and packs are counted; kg, ml and custom units are not. */
export function isCountableUnit(unit: string | null | undefined) {
  const key = unitKey(unit);
  return key === "" || key === "pack";
}

function unitKey(unit: string | null | undefined) {
  return (unit ?? "").trim().toLowerCase();
}

/** Weights and volumes in their base unit (g, ml); the rate is shown per kg or per L. */
const MEASURES: Record<string, { group: "weight" | "volume"; factor: number }> = {
  g: { group: "weight", factor: 1 },
  kg: { group: "weight", factor: 1000 },
  ml: { group: "volume", factor: 1 },
  l: { group: "volume", factor: 1000 },
};

/**
 * Units that can be priced from each other: any weight, any volume, or else
 * exactly the same unit (pieces, packs, a custom unit).
 */
export function unitFamily(unit: string | null | undefined) {
  const key = unitKey(unit);
  return MEASURES[key]?.group ?? `unit:${key}`;
}

/** The unit a rate is shown in: one piece or pack, a kilo, or a litre. */
export type RateUnit = "each" | "kg" | "L";

function roundMoney(value: number) {
  return Math.round(value * 1000) / 1000;
}

/** A priced purchase: what was paid for the whole line, and how much of it. */
export type PricedLine = { cost: number; quantity: number; unit?: string | null };
export type PriceTarget = { quantity: number; unit?: string | null };
/** `each` is the rate per `per` (one piece or pack, a kilo, a litre), else null. */
export type RememberedPrice = { cost: number; each: number | null; per: RateUnit | null };

/** The price of one piece or pack, one kilo or one litre; null for custom units. */
export function unitRate(last: PricedLine): { each: number; per: RateUnit } | null {
  if (!(last.quantity > 0)) return null;
  const measure = MEASURES[unitKey(last.unit)];
  if (measure) {
    const perBase = last.cost / (last.quantity * measure.factor);
    return { each: roundMoney(perBase * 1000), per: measure.group === "weight" ? "kg" : "L" };
  }
  return isCountableUnit(last.unit) ? { each: roundMoney(last.cost / last.quantity), per: "each" } : null;
}

/**
 * What a remembered purchase suggests for a new line. Pieces and packs go by
 * the price of one, so 3 for JD 3 suggests JD 5 for 5. Weights and volumes go
 * by the rate, so 250 g for JD 1.5 suggests JD 3 for 500 g or JD 6 for 1 kg.
 * Custom units keep the whole price when the unit is the same. A line in a
 * unit that doesn't fit the remembered one (pieces vs kg) gets no price.
 */
export function priceFor(last: PricedLine, target?: PriceTarget): RememberedPrice | null {
  if (target === undefined) return { cost: last.cost, each: null, per: null };
  const from = unitKey(last.unit);
  const to = unitKey(target.unit);
  const a = MEASURES[from];
  const b = MEASURES[to];
  const fits = a && b ? a.group === b.group : from === to;
  if (!fits) return null;
  const rate = unitRate(last);
  if (!rate || !(target.quantity > 0)) return { cost: last.cost, each: null, per: null };
  const sameLine = from === to && target.quantity === last.quantity;
  const targetBase = target.quantity * (b?.factor ?? 1);
  const cost = sameLine
    ? last.cost
    : a
      ? roundMoney((last.cost / (last.quantity * a.factor)) * targetBase)
      : roundMoney((last.cost / last.quantity) * target.quantity);
  return { cost, ...rate };
}

/** Does the name match what was typed, at the start of any word first. */
export function matchRank(name: string, query: string) {
  const text = normalizeName(name);
  const q = normalizeName(query);
  if (!q) return 0;
  if (text.startsWith(q)) return 3;
  if (text.split(" ").some((word) => word.startsWith(q))) return 2;
  return text.includes(q) ? 1 : 0;
}

export type ItemSuggestion = {
  name: string;
  category: string;
  unit?: string;
  /**
   * What it cost the last time a price was entered: for one piece or pack, a
   * kilo or a litre (see `lastPer`), else the whole line.
   */
  lastCost: number | null;
  lastPer: RateUnit | null;
  lastBoughtAt: string;
};

/**
 * The newest purchase of this name kept on the phone, for showing a re-added
 * item as it was at once (the server fills in the same from its own records).
 */
export function lastPurchaseOf(purchases: Purchase[], name: string): Purchase | null {
  const key = normalizeName(name);
  if (!key) return null;
  let best: Purchase | null = null;
  for (const item of purchases) {
    if (item.status !== "bought" || normalizeName(item.name) !== key) continue;
    if (!best || boughtMs(item) > boughtMs(best)) best = item;
  }
  return best;
}

/**
 * Things bought before whose name matches what's being typed, newest first.
 * Names already waiting on the list are left out: they show in the list itself.
 */
export function suggestItems(
  purchases: Purchase[],
  query: string,
  options?: { exclude?: Iterable<string>; limit?: number },
): ItemSuggestion[] {
  const q = normalizeName(query);
  if (!q) return [];
  const excluded = new Set([...(options?.exclude ?? [])].map(normalizeName));
  const byName = new Map<
    string,
    { item: Purchase; rank: number; cost: number | null; per: RateUnit | null; costAt: number }
  >();

  for (const item of purchases) {
    if (item.status !== "bought") continue;
    const key = normalizeName(item.name);
    if (!key || excluded.has(key)) continue;
    const rank = matchRank(item.name, q);
    if (rank === 0) continue;
    const at = boughtMs(item);
    const current = byName.get(key);
    const entry = current ?? { item, rank, cost: null, per: null, costAt: -1 };
    if (at > boughtMs(entry.item)) entry.item = item;
    if (hasCost(item) && at > entry.costAt) {
      // Show the price of one piece, a kilo or a litre; custom units the whole line.
      const rate = unitRate(item);
      entry.cost = rate?.each ?? item.cost;
      entry.per = rate?.per ?? null;
      entry.costAt = at;
    }
    byName.set(key, entry);
  }

  return [...byName.values()]
    .sort((a, b) => b.rank - a.rank || boughtMs(b.item) - boughtMs(a.item))
    .slice(0, options?.limit ?? 4)
    .map(({ item, cost, per }) => ({
      name: item.name.trim(),
      category: item.category,
      unit: item.unit,
      lastCost: cost,
      lastPer: per,
      lastBoughtAt: item.boughtAt ?? item.createdAt,
    }));
}

/**
 * What this item cost the last time it was bought with a price. With a target
 * line, it is priced for that line's quantity and unit (see priceFor), and a
 * line whose unit doesn't fit the remembered one gets nothing.
 */
export function lastPrice(
  purchases: Purchase[],
  name: string,
  excludeId?: string,
  target?: PriceTarget,
): (RememberedPrice & { boughtAt: string }) | null {
  const key = normalizeName(name);
  if (!key) return null;
  // With a target, only a purchase in a unit that fits it can price it: the
  // newest such one, even if a newer purchase was in another unit.
  const family = target ? unitFamily(target.unit) : null;
  let best: (Purchase & { cost: number }) | null = null;
  for (const item of purchases) {
    if (item.status !== "bought" || item.id === excludeId || !hasCost(item)) continue;
    if (item.cost <= 0 || normalizeName(item.name) !== key) continue;
    if (family !== null && unitFamily(item.unit) !== family) continue;
    if (!best || boughtMs(item) > boughtMs(best)) best = item;
  }
  if (!best) return null;
  const price = priceFor(best, target);
  return price ? { ...price, boughtAt: best.boughtAt ?? best.createdAt } : null;
}

/** Bought items of one calendar month ("2026-11"); an invoice stays whole. */
export function boughtInMonth(purchases: Purchase[], month: string) {
  const bought = purchases.filter((item) => item.status === "bought");
  const anchors = invoiceAnchors(bought);
  return bought.filter((item) => {
    const at = (item.receiptId ? anchors.get(item.receiptId) : null) ?? item;
    return monthOf(at.boughtAt ?? at.createdAt) === month;
  });
}

/** Category key for the part of a trip total that isn't priced per item. */
export const TRIP_TOTALS = "__trip_totals__";

export type MonthSummary = {
  month: string;
  total: number;
  /** Items in the month, and how many have no price at all. */
  count: number;
  unpriced: number;
  byCategory: { category: string; total: number }[];
};

/**
 * Spending for one month. The total matches History: an invoice with a total
 * counts that total once; everything else counts each item's own price.
 */
export function summarizeMonth(purchases: Purchase[], month: string): MonthSummary {
  const items = boughtInMonth(purchases, month);
  const categories = new Map<string, number>();
  const add = (category: string, amount: number) =>
    categories.set(category, (categories.get(category) ?? 0) + amount);

  const receipts = new Map<string, Purchase[]>();
  let total = 0;
  let unpriced = 0;

  for (const item of items) {
    const invoiceTotal = item.receiptTotal;
    if (item.receiptId && typeof invoiceTotal === "number" && Number.isFinite(invoiceTotal)) {
      const bucket = receipts.get(item.receiptId) ?? [];
      bucket.push(item);
      receipts.set(item.receiptId, bucket);
      continue;
    }
    if (hasCost(item)) {
      total += item.cost;
      add(item.category, item.cost);
    } else {
      unpriced += 1;
    }
  }

  for (const bucket of receipts.values()) {
    const invoiceTotal = bucket[0].receiptTotal as number;
    let itemised = 0;
    for (const item of bucket) {
      if (!hasCost(item)) continue;
      itemised += item.cost;
      add(item.category, item.cost);
    }
    total += invoiceTotal;
    // The rest of the invoice was entered as one amount, not per item.
    const rest = invoiceTotal - itemised;
    if (rest > 0.0005) add(TRIP_TOTALS, rest);
  }

  return {
    month,
    total,
    count: items.length,
    unpriced,
    byCategory: [...categories.entries()]
      .filter(([, amount]) => amount > 0)
      .map(([category, amount]) => ({ category, total: amount }))
      .sort((a, b) => b.total - a.total),
  };
}

/** "2026-11" → "2026-10". */
export function previousMonth(month: string) {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(year, index - 2, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function csvCell(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export type CsvLabels = {
  date: string;
  item: string;
  quantity: string;
  unit: string;
  category: string;
  list: string;
  boughtBy: string;
  price: string;
  invoice: string;
  invoiceTotal: string;
  total: string;
};

/** Purchases as a spreadsheet file (CSV), oldest first, with a total row. */
export function purchasesToCsv(
  items: Purchase[],
  labels: CsvLabels,
  categoryLabel: (category: string) => string,
  total: number,
) {
  const rows: (string | number | null | undefined)[][] = [
    [
      labels.date,
      labels.item,
      labels.quantity,
      labels.unit,
      labels.category,
      labels.list,
      labels.boughtBy,
      labels.price,
      labels.invoice,
      labels.invoiceTotal,
    ],
  ];
  const ordered = [...items].sort((a, b) => boughtMs(a) - boughtMs(b));
  const seenInvoices = new Set<string>();
  for (const item of ordered) {
    const at = new Date(item.boughtAt ?? item.createdAt);
    const day = Number.isNaN(at.getTime())
      ? ""
      : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    // An invoice total is written once, on its first row, so a column sum is right.
    const firstOfInvoice = item.receiptId ? !seenInvoices.has(item.receiptId) : false;
    if (item.receiptId) seenInvoices.add(item.receiptId);
    rows.push([
      day,
      item.name,
      item.quantity,
      item.unit ?? "",
      categoryLabel(item.category),
      item.listName ?? "",
      item.boughtByName ?? "",
      hasCost(item) ? item.cost : "",
      item.receiptId ? (item.receiptName ?? "") || item.receiptId.slice(0, 8) : "",
      firstOfInvoice && typeof item.receiptTotal === "number" ? item.receiptTotal : "",
    ]);
  }
  rows.push([labels.total, "", "", "", "", "", "", Math.round(total * 1000) / 1000, "", ""]);
  // The BOM makes Excel read Arabic text correctly.
  return `﻿${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
