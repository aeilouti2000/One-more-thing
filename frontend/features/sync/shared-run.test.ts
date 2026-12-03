import assert from "node:assert/strict";
import { test } from "node:test";
import { createSharedRuns } from "@/features/sync/shared-run";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function counter() {
  let sent = 0;
  const release: (() => void)[] = [];
  const run = createSharedRuns<number>(async (_key, depart) => {
    depart();
    sent += 1;
    const round = sent;
    await new Promise<void>((resolve) => release.push(resolve));
    return round;
  });
  return { run, sent: () => sent, release: () => release.shift()?.() };
}

test("several screens reacting to one event send one request", async () => {
  const { run, sent, release } = counter();
  // What one "list changed" does: every listener asks, in the same moment.
  const answers = [run("home"), run("home"), run("home")];
  await wait(5);
  assert.equal(sent(), 1);
  release();
  assert.deepEqual(await Promise.all(answers), [1, 1, 1]);
  assert.equal(sent(), 1);
});

test("asking after the request left gets exactly one more round", async () => {
  const { run, sent, release } = counter();
  const first = run("home");
  await wait(5);
  // Something changed while the request was on its way: two more asks.
  const later = [run("home"), run("home")];
  release();
  await wait(5);
  assert.equal(sent(), 2);
  release();
  assert.deepEqual(await Promise.all([first, ...later]), [2, 2, 2]);
  assert.equal(sent(), 2);
});

test("different homes don't share", async () => {
  const { run, sent, release } = counter();
  const a = run("a");
  const b = run("b");
  await wait(5);
  assert.equal(sent(), 2);
  release();
  release();
  await Promise.all([a, b]);
});

test("a run that sends nothing is shared without another round", async () => {
  let rounds = 0;
  const run = createSharedRuns<string>(async () => {
    rounds += 1;
    await wait(10);
    return "offline";
  });
  const first = run("home");
  await wait(2);
  const second = run("home");
  assert.deepEqual(await Promise.all([first, second]), ["offline", "offline"]);
  assert.equal(rounds, 1);
});
