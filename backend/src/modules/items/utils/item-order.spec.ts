import { describe, expect, it } from "@jest/globals";
import {
  ORDER_BASE,
  ORDER_GAP,
  ORDER_MAX,
  type OrderRow,
  placeAfterUrgent,
  placeOne,
  planOrder,
  reorderInPlace,
  byList,
  spacedValues,
  type Slot,
} from "./item-order";

/**
 * A row as the database holds it. `age` stands for created_at (smaller is
 * newer), which settles equal sort values like the real query does.
 */
type Row = OrderRow & { age: number };

/** The rows in the order the database answers: sort value, then newest first. */
const shown = (rows: Row[]) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.age - b.age);
const ids = (rows: OrderRow[]) => rows.map((row) => row.id);

/** Applies a plan to the rows, as the UPDATE would. */
function apply(rows: Row[], changes: Map<string, number>) {
  return rows.map((row) => (changes.has(row.id) ? { ...row, sortOrder: changes.get(row.id) as number } : row));
}

function list(count: number, values: (index: number) => number, urgent = 0): Row[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `i${index}`,
    sortOrder: values(index),
    urgent: index < urgent,
    age: index + 1,
  }));
}

/** Adds a new item (sort value 0, the newest), then places it like the server does. */
function addAndPlace(rows: Row[], id: string, slot: Slot, urgent = false) {
  const withNew = [...rows, { id, sortOrder: 0, urgent, age: Math.min(0, ...rows.map((row) => row.age)) - 1 }];
  const current = shown(withNew);
  const desired = placeOne(current, id, slot);
  const changes = planOrder(current, desired, new Set([id]));
  const next = apply(withNew, changes);
  return { next, changes, desired };
}

describe("item order planning", () => {
  it("adding an item on top of a spaced list changes only that item", () => {
    const rows = list(50, (index) => ORDER_BASE + index * ORDER_GAP);
    const { next, changes, desired } = addAndPlace(rows, "new", "top");
    expect([...changes.keys()]).toEqual(["new"]);
    expect(ids(shown(next))).toEqual(ids(desired));
    expect(ids(shown(next))[0]).toBe("new");
  });

  it("adding an item after the urgent ones changes only that item", () => {
    const rows = list(30, (index) => ORDER_BASE + index * ORDER_GAP, 3);
    const { next, changes, desired } = addAndPlace(rows, "new", "after-urgent");
    expect([...changes.keys()]).toEqual(["new"]);
    expect(ids(shown(next))).toEqual(ids(desired));
    expect(ids(shown(next)).slice(0, 4)).toEqual(["i0", "i1", "i2", "new"]);
  });

  it("an item with nothing urgent above goes to the end when every item is urgent", () => {
    const rows = list(3, (index) => ORDER_BASE + index * ORDER_GAP, 3);
    const { next } = addAndPlace(rows, "new", "after-urgent");
    expect(ids(shown(next))).toEqual(["i0", "i1", "i2", "new"]);
  });

  it("a list numbered the old way (0, 1, 2…) is spaced out once, then stays cheap", () => {
    const rows = list(20, (index) => index, 2);
    const first = addAndPlace(rows, "a", "after-urgent");
    expect(first.changes.size).toBeGreaterThan(1);
    expect(ids(shown(first.next))).toEqual(ids(first.desired));
    const second = addAndPlace(first.next, "b", "after-urgent");
    expect([...second.changes.keys()]).toEqual(["b"]);
    expect(ids(shown(second.next))).toEqual(ids(second.desired));
  });

  it("dragging one item changes only that item", () => {
    const rows = list(40, (index) => ORDER_BASE + index * ORDER_GAP);
    const current = shown(rows);
    const order = ids(current);
    const dragged = [...order.slice(0, 5), order[30], ...order.slice(5, 30), ...order.slice(31)];
    const desired = reorderInPlace(current, dragged) as Row[];
    const changes = planOrder(current, desired);
    expect([...changes.keys()]).toEqual(["i30"]);
    expect(ids(shown(apply(rows, changes)))).toEqual(dragged);
  });

  it("an unchanged order writes nothing", () => {
    const rows = shown(list(10, (index) => index));
    expect(planOrder(rows, rows).size).toBe(0);
  });

  it("rejects a reorder with an unknown or repeated id", () => {
    const rows = shown(list(3, (index) => index));
    expect(reorderInPlace(rows, ["i0", "zz"])).toBeNull();
    expect(reorderInPlace(rows, ["i0", "i0"])).toBeNull();
  });

  it("a reorder fills the places the named items held", () => {
    const rows = shown(list(5, (index) => index));
    expect(ids(reorderInPlace(rows, ["i3", "i1"]) as Row[])).toEqual(["i0", "i3", "i2", "i1", "i4"]);
  });

  it("places several items after the urgent ones in the order given", () => {
    const rows = shown(list(5, (index) => ORDER_BASE + index * ORDER_GAP, 2));
    const withNew = [...rows, { id: "x", sortOrder: 0, urgent: false, age: -1 }, { id: "y", sortOrder: 0, urgent: false, age: -2 }];
    const current = shown(withNew);
    const desired = placeAfterUrgent(current, ["x", "y"]);
    expect(ids(desired)).toEqual(["i0", "i1", "x", "y", "i2", "i3", "i4"]);
    const changes = planOrder(current, desired, new Set(["x", "y"]));
    expect([...changes.keys()].sort()).toEqual(["x", "y"]);
    expect(ids(shown(apply(withNew, changes)))).toEqual(ids(desired));
  });

  it("keeps every value above 0, so an item the app has not saved yet (0) still shows on top", () => {
    let rows = list(5, (index) => ORDER_BASE + index * ORDER_GAP);
    for (let index = 0; index < 500; index += 1) rows = addAndPlace(rows, `t${index}`, "top").next;
    for (const row of rows) expect(row.sortOrder).toBeGreaterThan(0);
  });

  it("spaces very long lists inside the column's range", () => {
    const values = spacedValues(100_000);
    expect(values[0]).toBeGreaterThan(0);
    expect(values[values.length - 1]).toBeLessThanOrEqual(ORDER_MAX);
    expect(new Set(values).size).toBe(values.length);
  });

  it("splits a home's order into each list's own order", () => {
    const rows: Row[] = [
      { id: "a1", sortOrder: 0, urgent: false, listId: "A", age: 1 },
      { id: "b1", sortOrder: 1, urgent: false, listId: "B", age: 2 },
      { id: "a2", sortOrder: 2, urgent: false, listId: "A", age: 3 },
    ];
    const desired = reorderInPlace(rows, ["a2", "a1"]) as Row[];
    expect(byList(rows, desired).map(([current, wanted]) => [ids(current), ids(wanted)])).toEqual([
      [["a1", "a2"], ["a2", "a1"]],
      [["b1"], ["b1"]],
    ]);
  });

  it("matches a simple list model through thousands of random changes", () => {
    // A small deterministic random generator, so a failure can be replayed.
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    let rows = list(12, (index) => index, 2);
    let model = ids(shown(rows));
    let added = 0;
    let written = 0;
    for (let step = 0; step < 3000; step += 1) {
      const choice = random();
      if (choice < 0.35 || rows.length < 3) {
        const id = `n${added++}`;
        const urgent = random() < 0.2;
        const result = addAndPlace(rows, id, urgent ? "top" : "after-urgent", urgent);
        rows = result.next;
        written += result.changes.size;
        model = ids(result.desired);
      } else if (choice < 0.55) {
        const victim = model[Math.floor(random() * model.length)];
        rows = rows.filter((row) => row.id !== victim);
        model = model.filter((id) => id !== victim);
      } else {
        // Drag one item somewhere else.
        const current = shown(rows);
        const from = Math.floor(random() * model.length);
        const to = Math.floor(random() * model.length);
        const next = [...model];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        const desired = reorderInPlace(current, next) as Row[];
        const changes = planOrder(current, desired);
        written += changes.size;
        rows = apply(rows, changes);
        model = next;
      }
      const order = ids(shown(rows));
      if (order.join() !== model.join()) expect(order).toEqual(model);
      // The old-style values start at 0; every value given out is above it.
      const outOfRange = rows.find(
        (row) => row.sortOrder > ORDER_MAX || row.sortOrder < 0 || (row.sortOrder === 0 && !row.id.startsWith("i")),
      );
      expect(outOfRange).toBeUndefined();
    }
    // Spaced values keep the average write close to one row per change.
    expect(written / 3000).toBeLessThan(1.2);
  });

  it("keeps adds after the urgent items cheap, however many land in the same spot", () => {
    let rows = list(200, (index) => ORDER_BASE + index * ORDER_GAP, 3);
    let written = 0;
    for (let index = 0; index < 2000; index += 1) {
      const result = addAndPlace(rows, `n${index}`, "after-urgent");
      written += result.changes.size;
      rows = result.next;
      expect(ids(shown(rows)).slice(0, 4)).toEqual(["i0", "i1", "i2", `n${index}`]);
    }
    expect(written / 2000).toBeLessThan(1.1);
  });
});
