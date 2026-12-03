import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import sharp from "sharp";
import { startTestApi, type TestApi } from "../../database/testing/test-api";

const dir = mkdtempSync(join(tmpdir(), "omt-readd-"));
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi({ env: { STORAGE_DRIVER: "fs", STORAGE_DIR: dir } });
});

afterAll(async () => {
  await api?.close();
  rmSync(dir, { recursive: true, force: true });
});

async function home() {
  const person = await api.signUp("Shopper");
  const created = await api.call("POST", "/homes", { token: person.token, body: { name: "Home" } });
  return { ...person, homeId: created.body.id as string };
}

async function add(token: string, homeId: string, body: Record<string, unknown>) {
  const response = await api.call("POST", `/homes/${homeId}/items`, { token, body });
  expect(response.status).toBe(201);
  return response.body as Record<string, unknown> & { id: string };
}

async function buy(token: string, itemId: string, cost: number | null = null) {
  const response = await api.call("POST", `/items/${itemId}/bought`, { token, body: { cost } });
  expect(response.status).toBe(201);
  return response.body as Record<string, unknown> & { id: string; receiptId: string | null };
}

const fileOf = (homeId: string, imageId: string, size: "full" | "thumb") =>
  join(dir, "homes", homeId, "photos", imageId, `${size}.jpg`);

describe("adding again from Bought before", () => {
  it("brings back quantity, unit, category, notes and a copy of the photo", async () => {
    const { token, homeId } = await home();
    const first = await add(token, homeId, {
      name: "Kotex",
      quantity: 2,
      unit: "pack",
      category: "supermarket",
      notes: "The purple one",
    });
    const form = new FormData();
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#a3a" } }).png().toBuffer();
    form.append("image", new Blob([png], { type: "image/png" }), "kotex.png");
    const upload = await api.call("PUT", `/items/${first.id}/image`, { token, form });
    expect(upload.status).toBe(200);
    const oldImage = upload.body.imageId as string;
    await buy(token, first.id, 4);

    // The phone sends what it knows; the server fills in the rest.
    const again = await add(token, homeId, { name: " kotex ", quantity: 1, category: "vegetables", fromLast: true });
    expect(again).toMatchObject({
      status: "needed",
      quantity: 2,
      unit: "pack",
      category: "supermarket",
      notes: "The purple one",
    });
    const newImage = again.imageId as string;
    expect(newImage).toEqual(expect.any(String));
    expect(newImage).not.toBe(oldImage);
    expect(again.imageHash).toEqual(expect.any(String));
    expect(existsSync(fileOf(homeId, newImage, "full"))).toBe(true);
    expect(existsSync(fileOf(homeId, newImage, "thumb"))).toBe(true);

    // Its own copy: removing the old purchase's photo leaves the new one.
    await api.call("DELETE", `/items/${first.id}/image`, { token });
    const [row] = await api.t.sql<{ id: string }>(`select id from item_images where id = $1`, [newImage]);
    expect(row?.id).toBe(newImage);
  });

  it("keeps what was sent when nothing was bought under that name", async () => {
    const { token, homeId } = await home();
    const item = await add(token, homeId, { name: "Brand new", quantity: 1, category: "vegetables", fromLast: true });
    expect(item).toMatchObject({ quantity: 1, category: "vegetables", imageId: null });
  });

  it("does not copy anything without fromLast", async () => {
    const { token, homeId } = await home();
    const first = await add(token, homeId, { name: "Rice", quantity: 3, unit: "kg", category: "supermarket", notes: "Basmati" });
    await buy(token, first.id);
    const again = await add(token, homeId, { name: "Rice", quantity: 1, category: "supermarket" });
    expect(again).toMatchObject({ quantity: 1, notes: null });
    expect(again.unit ?? null).toBeNull();
  });
});

describe("editing a purchase in History", () => {
  it("changes its details and Bought before follows a new name", async () => {
    const { token, homeId } = await home();
    const item = await add(token, homeId, { name: "Kotex", quantity: 1, category: "supermarket" });
    await buy(token, item.id, 4);

    const edited = await api.call("PATCH", `/items/${item.id}`, {
      token,
      body: { name: "Always XL", quantity: 2, unit: "pack", notes: "Night" },
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ status: "bought", name: "Always XL", quantity: 2, unit: "pack", notes: "Night", cost: 4 });

    const products = await api.t.sql<{ name: string; unit: string | null; times_bought: number }>(
      `select name, unit, times_bought from home_products where home_id = $1 order by name`,
      [homeId],
    );
    expect(products).toEqual([{ name: "Always XL", unit: "pack", times_bought: 1 }]);
  });
});

describe("putting an item back during a trip", () => {
  async function boughtTenMinutesAgo() {
    const person = await home();
    const item = await add(person.token, person.homeId, { name: "Milk", quantity: 1, category: "supermarket" });
    const bought = await buy(person.token, item.id, 1.5);
    const ago = new Date(Date.now() - 10 * 60 * 1000);
    await api.t.sql(`update items set bought_at = $2 where id = $1`, [item.id, ago]);
    await api.t.sql(`update trip_receipts set started_at = $2, last_bought_at = $2 where id = $1`, [bought.receiptId, ago]);
    return { ...person, itemId: item.id, receiptId: bought.receiptId as string };
  }

  it("is allowed after the two-minute undo while the trip is still going", async () => {
    const { token, itemId } = await boughtTenMinutesAgo();
    const plain = await api.call("POST", `/items/${itemId}/needed`, { token, body: { onlyMine: true } });
    expect(plain.status).toBe(409);
    expect(plain.body.code).toBe("UNDO_EXPIRED");

    const back = await api.call("POST", `/items/${itemId}/needed`, { token, body: { onlyMine: true, inTrip: true } });
    expect(back.status).toBe(201);
    const [row] = await api.t.sql<{ status: string; cost: string | null; receipt_id: string | null }>(
      `select status, cost, receipt_id from items where id = $1`,
      [itemId],
    );
    expect(row).toEqual({ status: "needed", cost: null, receipt_id: null });
  });

  it("is refused once the trip is over", async () => {
    const { token, itemId, receiptId } = await boughtTenMinutesAgo();
    const ended = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await api.t.sql(`update trip_receipts set started_at = $2, last_bought_at = $2 where id = $1`, [receiptId, ended]);
    const back = await api.call("POST", `/items/${itemId}/needed`, { token, body: { onlyMine: true, inTrip: true } });
    expect(back.status).toBe(409);
  });

  it("never takes back someone else's purchase", async () => {
    const { token, homeId, itemId } = await boughtTenMinutesAgo();
    const [{ invite_code: code }] = await api.t.sql<{ invite_code: string }>(
      `select invite_code from homes where id = $1`,
      [homeId],
    );
    const partner = await api.signUp("Partner");
    const joined = await api.call("POST", "/homes/join", { token: partner.token, body: { code } });
    expect(joined.status).toBeLessThan(300);
    const back = await api.call("POST", `/items/${itemId}/needed`, {
      token: partner.token,
      body: { onlyMine: true, inTrip: true },
    });
    expect(back.status).toBe(409);
  });
});
