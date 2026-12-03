import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emitListChanged,
  LIST_CHANGED_MAX_WAIT_MS,
  LIST_CHANGED_WAIT_MS,
  onListChanged,
} from "@/features/items/utils/list-sync";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a burst of 'list changed' reloads once, shortly after", async () => {
  let reloads = 0;
  const stop = onListChanged(() => {
    reloads += 1;
  });
  // A change saved, the queue emptied and a push, all at once.
  emitListChanged();
  emitListChanged();
  emitListChanged();
  assert.equal(reloads, 0);
  await wait(LIST_CHANGED_WAIT_MS + 50);
  assert.equal(reloads, 1);
  stop();
});

test("a steady stream of changes still reloads at least once a second", async () => {
  let reloads = 0;
  const stop = onListChanged(() => {
    reloads += 1;
  });
  const started = Date.now();
  while (Date.now() - started < LIST_CHANGED_MAX_WAIT_MS + 200) {
    emitListChanged();
    await wait(100);
  }
  assert.equal(reloads >= 1, true);
  await wait(LIST_CHANGED_WAIT_MS + 50);
  stop();
});

test("a listener removed before the reload is not called", async () => {
  let reloads = 0;
  const stop = onListChanged(() => {
    reloads += 1;
  });
  emitListChanged();
  stop();
  await wait(LIST_CHANGED_WAIT_MS + 50);
  assert.equal(reloads, 0);
});
