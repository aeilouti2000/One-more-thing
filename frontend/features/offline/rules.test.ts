import assert from "node:assert/strict";
import { test } from "node:test";
import { newId } from "@/features/offline/ids";
import {
  MAX_RETRY_WAIT_MS,
  UNKNOWN_CHANGE,
  PASSING_FAILURE_TRIES,
  UNKNOWN_CHANGE_TRIES,
  failureKind,
  isAlreadyGone,
  keepsWaiting,
  parseRetryAfter,
  probeWaitMs,
  retryWaitMs,
} from "@/features/offline/rules";

const network = Object.assign(new Error("Network request failed"), { code: "NETWORK" });
const gone = Object.assign(new Error("Item not found"), { code: "ITEM_NOT_FOUND", status: 404 });
const busy = Object.assign(new Error("Too many requests"), { status: 429 });

test("no answer from the server keeps a change waiting for a long time", () => {
  assert.equal(failureKind(network), "offline");
  assert.equal(failureKind(new Error("Network request timed out")), "offline");
  assert.equal(keepsWaiting(1, network), true);
  assert.equal(keepsWaiting(PASSING_FAILURE_TRIES - 1, network), true);
});

test("a change that can never go through is dropped in the end, so it can't block every sync", () => {
  assert.equal(keepsWaiting(PASSING_FAILURE_TRIES, network), false);
  assert.equal(keepsWaiting(PASSING_FAILURE_TRIES, busy), false);
  // About two hours of tries at the longest wait.
  assert.ok(PASSING_FAILURE_TRIES * MAX_RETRY_WAIT_MS >= 2 * 60 * 60_000);
});

test("a real refusal drops the change", () => {
  assert.equal(failureKind(gone), "refused");
  assert.equal(keepsWaiting(1, gone), false);
  assert.equal(failureKind(Object.assign(new Error("Bad"), { status: 400 })), "refused");
  // An answer that mentions the network is still an answer.
  assert.equal(failureKind(Object.assign(new Error("network name invalid"), { status: 400 })), "refused");
});

test("a busy or restarting server never drops a change", () => {
  assert.equal(failureKind(busy), "busy");
  assert.equal(failureKind(Object.assign(new Error("Bad gateway"), { status: 502 })), "busy");
  assert.equal(keepsWaiting(1, busy), true);
  // A Render deploy or wake-up can take minutes: the change outlasts it.
  assert.equal(keepsWaiting(PASSING_FAILURE_TRIES - 1, busy), true);
});

test("a session that could not be renewed right now is 'busy', not 'offline'", () => {
  // What lib/api throws when the refresh got an answer other than 401.
  const refreshFailed = Object.assign(new Error("Request failed"), { code: "NETWORK", status: 503 });
  assert.equal(failureKind(refreshFailed), "busy");
  assert.equal(keepsWaiting(100, refreshFailed), true);
  // So it waits like a busy server instead of retrying every 0.8 s.
  assert.equal(retryWaitMs(5, refreshFailed) > 800, true);
});

test("a saved change this build can't send is dropped after a while, so it can't block the rest", () => {
  const unknown = Object.assign(new Error("Unknown change: old.kind"), { code: UNKNOWN_CHANGE });
  assert.equal(failureKind(unknown), "offline");
  assert.equal(keepsWaiting(UNKNOWN_CHANGE_TRIES - 1, unknown), true);
  assert.equal(keepsWaiting(UNKNOWN_CHANGE_TRIES, unknown), false);
  assert.equal(retryWaitMs(30, unknown), 800);
});

test("waits grow while the server is busy and start short while offline", () => {
  assert.equal(retryWaitMs(1, network), 800);
  assert.equal(retryWaitMs(1, busy), 2000);
  assert.equal(retryWaitMs(3, busy), 8000);
  assert.equal(retryWaitMs(20, busy), MAX_RETRY_WAIT_MS);
});

test("a change that keeps failing 'offline' while the server answers slows down", () => {
  assert.equal(retryWaitMs(0, network), 800);
  assert.equal(retryWaitMs(2, network), 800);
  assert.equal(retryWaitMs(3, network), 2000);
  assert.equal(retryWaitMs(5, network), 8000);
  assert.equal(retryWaitMs(50, network), MAX_RETRY_WAIT_MS);
});

test("the server's Retry-After decides the wait, within limits", () => {
  const limited = (ms: number) => Object.assign(new Error("Too many requests"), { status: 429, retryAfterMs: ms });
  assert.equal(retryWaitMs(0, limited(45_000)), 45_000);
  assert.equal(retryWaitMs(0, limited(0)), 1000);
  assert.equal(retryWaitMs(0, limited(24 * 60 * 60_000)), 10 * 60_000);
  assert.equal(parseRetryAfter("30"), 30_000);
  assert.equal(parseRetryAfter("Wed, 03 Dec 2026 12:00:10 GMT", Date.parse("Wed, 03 Dec 2026 12:00:00 GMT")), 10_000);
  assert.equal(parseRetryAfter("soon"), undefined);
  assert.equal(parseRetryAfter(null), undefined);
});

test("deleting what is already gone counts as done", () => {
  assert.equal(isAlreadyGone(gone), true);
  assert.equal(isAlreadyGone(network), false);
});

test("checks for the server slow down to every 30 seconds", () => {
  assert.equal(probeWaitMs(0), 2000);
  assert.equal(probeWaitMs(4), 30_000);
  assert.equal(probeWaitMs(99), 30_000);
});

test("ids made on the phone are distinct UUIDs", () => {
  const ids = new Set(Array.from({ length: 500 }, () => newId()));
  assert.equal(ids.size, 500);
  for (const id of ids) {
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});
