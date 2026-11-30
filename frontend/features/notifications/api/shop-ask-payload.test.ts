import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  contentData,
  forgetAnswer,
  isAnswered,
  isDirectShopAsk,
  markAnswered,
  resetAnswersInMemory,
} from "./shop-ask-payload";

const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  },
});

describe("contentData", () => {
  it("reads parsed data (listeners) and the raw JSON string (background task)", () => {
    const data = { type: "shop_ask", askId: "a1" };
    assert.deepEqual(contentData({ data }), data);
    assert.deepEqual(contentData({ dataString: JSON.stringify(data) }), data);
    assert.deepEqual(contentData({ dataString: "not json" }), {});
    assert.deepEqual(contentData({}), {});
  });

  it("knows a question sent straight through Firebase", () => {
    assert.equal(isDirectShopAsk({ data: { type: "shop_ask", direct: true } }), true);
    assert.equal(isDirectShopAsk({ dataString: '{"type":"shop_ask","direct":true}' }), true);
    // The copy the app posts itself has no `direct`, so it isn't posted again.
    assert.equal(isDirectShopAsk({ data: { type: "shop_ask" } }), false);
    assert.equal(isDirectShopAsk({ data: { type: "added", direct: true } }), false);
  });
});

describe("answered taps", () => {
  beforeEach(() => {
    memory.clear();
    resetAnswersInMemory();
  });

  it("remembers an answer across runs of the app (task, then the app opening)", () => {
    markAnswered("n1:add:Milk");
    resetAnswersInMemory();
    assert.equal(isAnswered("n1:add:Milk"), true);
    assert.equal(isAnswered("n1:add:Eggs"), false);
  });

  it("forgets a failed answer so another tap can try again", () => {
    markAnswered("n1:nothing:");
    forgetAnswer("n1:nothing:");
    assert.equal(isAnswered("n1:nothing:"), false);
  });

  it("keeps only the latest answers", () => {
    for (let index = 0; index < 40; index++) markAnswered(`n${index}:nothing:`);
    resetAnswersInMemory();
    assert.equal(isAnswered("n0:nothing:"), false);
    assert.equal(isAnswered("n39:nothing:"), true);
  });
});
