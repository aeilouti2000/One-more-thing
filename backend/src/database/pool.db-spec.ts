import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { startTestApi, type TestApi } from "./testing/test-api";

/** The request pool's time limits (POOL in app.module.ts), and migrations run without them. */
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

afterAll(async () => {
  await api?.close();
});

describe("database pool", () => {
  it("cuts off slow statements and idle transactions on request connections", async () => {
    const db = api.app.get(DataSource);
    const [statement] = await db.query(`show statement_timeout`);
    const [idle] = await db.query(`show idle_in_transaction_session_timeout`);
    expect(statement.statement_timeout).toBe("15s");
    expect(idle.idle_in_transaction_session_timeout).toBe("30s");
  });

  it("fails a statement that runs too long instead of waiting forever", async () => {
    const db = api.app.get(DataSource);
    await expect(
      db.transaction(async (manager) => {
        await manager.query(`set local statement_timeout = '200ms'`);
        await manager.query(`select pg_sleep(2)`);
      }),
    ).rejects.toThrow(/statement timeout/);
  });

  it("ran every migration before opening the pool", async () => {
    const db = api.app.get(DataSource);
    const ran = await db.query(`select name from migrations order by id`);
    expect(ran.map((row: { name: string }) => row.name)).toEqual(db.migrations.map((migration) => migration.name));
  });
});
