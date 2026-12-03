import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { startTestApi, type TestApi } from "../../database/testing/test-api";

/**
 * List order with spaced sort values (utils/item-order.ts): a change rewrites
 * only the rows that move, and changes at the same moment queue behind a
 * per-home lock instead of working from the same stale read.
 */
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

afterAll(async () => {
  await api?.close();
});

async function newHome() {
  const person = await api.signUp("Orderer");
  const home = await api.call("POST", "/homes", { token: person.token, body: { name: "Home" } });
  return { ...person, homeId: home.body.id as string };
}

async function add(token: string, homeId: string, name: string, urgent = false) {
  const response = await api.call("POST", `/homes/${homeId}/items`, {
    token,
    body: { name, quantity: 1, category: "vegetables", urgent },
  });
  expect(response.status).toBe(201);
  return response.body.id as string;
}

/** The needed items as the list shows them. */
async function shown(homeId: string) {
  return api.t.sql<{ id: string; name: string; sort_order: number; version: string; urgent: boolean }>(
    `select id, name, sort_order, version, urgent from items
      where home_id = $1 and status = 'needed'
      order by sort_order, created_at desc, id`,
    [homeId],
  );
}

describe("list order", () => {
  it("adding an item rewrites only that item, so phones download one row", async () => {
    const { token, homeId } = await newHome();
    for (const name of ["A", "B", "C", "D", "E", "F"]) await add(token, homeId, name);
    const before = await shown(homeId);
    await add(token, homeId, "New");
    const after = await shown(homeId);
    expect(after.map((row) => row.name)).toEqual(["New", ...before.map((row) => row.name)]);
    const versions = new Map(before.map((row) => [row.id, row.version]));
    const rewritten = after.filter((row) => versions.has(row.id) && versions.get(row.id) !== row.version);
    expect(rewritten).toEqual([]);
  });

  it("puts a new item right after the urgent ones, touching nothing else", async () => {
    const { token, homeId } = await newHome();
    for (const name of ["A", "B", "C"]) await add(token, homeId, name);
    await add(token, homeId, "Milk!", true);
    await add(token, homeId, "Eggs!", true);
    const before = await shown(homeId);
    await add(token, homeId, "Bread");
    const after = await shown(homeId);
    expect(after.map((row) => row.name)).toEqual(["Eggs!", "Milk!", "Bread", "C", "B", "A"]);
    const versions = new Map(before.map((row) => [row.id, row.version]));
    expect(after.filter((row) => versions.has(row.id) && versions.get(row.id) !== row.version)).toEqual([]);
  });

  it("dragging one item rewrites only that item", async () => {
    const { token, homeId } = await newHome();
    for (const name of ["A", "B", "C", "D", "E"]) await add(token, homeId, name);
    const before = await shown(homeId);
    const ids = before.map((row) => row.id);
    // Move the last item to second place.
    const order = [ids[0], ids[4], ids[1], ids[2], ids[3]];
    const response = await api.call("POST", "/items/order", { token, body: { ids: order } });
    expect(response.status).toBe(201);
    const after = await shown(homeId);
    expect(after.map((row) => row.id)).toEqual(order);
    const changed = after.filter((row) => before.find((old) => old.id === row.id)?.version !== row.version);
    expect(changed.map((row) => row.id)).toEqual([ids[4]]);
  });

  it("many adds at the same moment all land in a clear order, urgent ones still first", async () => {
    const { token, homeId } = await newHome();
    await add(token, homeId, "Urgent!", true);
    const names = Array.from({ length: 12 }, (_, index) => `Item ${index}`);
    await Promise.all(names.map((name) => add(token, homeId, name)));
    const after = await shown(homeId);
    expect(after).toHaveLength(13);
    expect(after[0].name).toBe("Urgent!");
    expect(new Set(after.map((row) => row.sort_order)).size).toBe(13);
    expect(after.slice(1).map((row) => row.name).sort()).toEqual([...names].sort());
  });

  it("a list numbered the old way (0, 1, 2…) keeps its order through the first change", async () => {
    const { token, homeId } = await newHome();
    for (const name of ["A", "B", "C", "D"]) await add(token, homeId, name);
    const old = await shown(homeId);
    for (const [index, row] of old.entries()) {
      await api.t.sql(`update items set sort_order = $2 where id = $1`, [row.id, index]);
    }
    await add(token, homeId, "Z!", true);
    await add(token, homeId, "New");
    const after = await shown(homeId);
    expect(after.map((row) => row.name)).toEqual(["Z!", "New", ...old.map((row) => row.name)]);
    for (const row of after) expect(row.sort_order).toBeGreaterThan(0);
  });
});

describe("cost edits at the same moment", () => {
  it("move the invoice total by exactly the final change", async () => {
    const { token, homeId } = await newHome();
    const item = await add(token, homeId, "Cheese");
    await api.call("POST", `/items/${item}/bought`, { token, body: { cost: 10 } });
    const receipt = await api.call("POST", `/homes/${homeId}/receipts`, { token, body: { itemIds: [item], total: 100 } });
    const receiptId = receipt.body.receipt.id as string;

    const costs = [20, 30, 15, 40, 25];
    const answers = await Promise.all(
      costs.map((cost) => api.call("PATCH", `/items/${item}/cost`, { token, body: { cost } })),
    );
    for (const answer of answers) expect(answer.status).toBe(200);

    const [row] = await api.t.sql<{ cost: string }>(`select cost from items where id = $1`, [item]);
    const [trip] = await api.t.sql<{ total: string }>(`select total from trip_receipts where id = $1`, [receiptId]);
    expect(Number(trip.total)).toBeCloseTo(100 + Number(row.cost) - 10, 3);
  });
});
