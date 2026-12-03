import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SAVED_MONTHS, monthsToForget } from "@/features/sync/saved-months";

const month = (id: string, inUse = false) => ({ id, month: id, inUse });

test("a few saved months are all kept", () => {
  assert.deepEqual(monthsToForget([month("2026-01"), month("2026-02")]), []);
});

test("beyond the limit the oldest months are forgotten", () => {
  const saved = ["2025-03", "2026-02", "2025-11", "2026-01", "2025-12", "2025-10", "2025-09", "2025-08"].map((id) =>
    month(id),
  );
  assert.equal(MAX_SAVED_MONTHS, 6);
  assert.deepEqual(monthsToForget(saved).sort(), ["2025-03", "2025-08"]);
});

test("a month on screen is never forgotten, even an old one", () => {
  const saved = [month("2024-01", true), month("2026-03"), month("2026-02"), month("2026-01")];
  assert.deepEqual(monthsToForget(saved, 2).sort(), ["2026-01", "2026-02"]);
});
