import assert from "node:assert/strict";
import { test } from "node:test";
import { isAnySheetOpen, markSheetOpen } from "./sheet-presence";

test("open while any sheet is open", () => {
  assert.equal(isAnySheetOpen(), false);
  const first = markSheetOpen();
  const second = markSheetOpen();
  assert.equal(isAnySheetOpen(), true);

  first();
  assert.equal(isAnySheetOpen(), true);

  second();
  assert.equal(isAnySheetOpen(), false);
});

test("closing the same sheet twice counts once", () => {
  const first = markSheetOpen();
  const second = markSheetOpen();
  first();
  first();
  assert.equal(isAnySheetOpen(), true);
  second();
  assert.equal(isAnySheetOpen(), false);
});
