import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorUnderTouch } from "./menu-anchor";

const chip = { x: 280, y: 403, width: 84, height: 34 };

test("keeps the measured place when the touch is on it", () => {
  assert.deepEqual(anchorUnderTouch(chip, 300, 420), chip);
});

test("moves the box onto the touch when the measured place is off", () => {
  const off = { ...chip, y: 193 };
  assert.deepEqual(anchorUnderTouch(off, 300, 420), { ...chip, y: 403 });
});

test("fixes x too, never below 0", () => {
  const moved = anchorUnderTouch({ ...chip, x: 500 }, 20, 420);
  assert.equal(moved.x, 0);
  assert.equal(moved.y, 403);
});
