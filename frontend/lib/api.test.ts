import "@/scripts/test-stubs/timers.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { isOnline, reportRequestOk } from "@/features/offline/network";
import { qk, readCache, writeCache } from "@/features/offline/query-client";
import { failureKind, keepsWaiting, retryWaitMs } from "@/features/offline/rules";
import { api, ApiError, login, readSession } from "@/lib/api";

type Handler = (url: string, init: RequestInit) => Promise<Response> | Response;

let handler: Handler = () => json(500, {});
const calls: { url: string; token: string | null }[] = [];

globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input);
  const token = new Headers(init.headers).get("Authorization")?.replace("Bearer ", "") ?? null;
  // The health check (used while the app counts as offline) always answers.
  if (url.endsWith("/health")) return json(200, { ok: true });
  calls.push({ url, token });
  return handler(url, init);
}) as typeof fetch;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const user = { id: "test-user", email: "tester", name: "Tester", createdAt: "2026-01-01T00:00:00.000Z" };
const unauthorized = () => json(401, { message: "Unauthorized" });

/** A promise with its resolve handed out, to hold an answer back. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function signIn(accessToken: string, refreshToken: string) {
  handler = (url) =>
    url.endsWith("/auth/login") ? json(200, { accessToken, refreshToken, user }) : json(500, {});
  await login("tester", "secret");
  calls.length = 0;
}

const refreshCalls = () => calls.filter((call) => call.url.endsWith("/auth/refresh")).length;

test("a refresh answered 429 is 'busy' with the server's wait, not 'offline'", async () => {
  await signIn("a1", "r1");
  handler = (url) =>
    url.endsWith("/auth/refresh") ? json(429, { message: "Too many" }, { "Retry-After": "7" }) : unauthorized();

  const error = await api.get("/things").then(
    () => assert.fail("should fail"),
    (caught: unknown) => caught,
  );
  assert.ok(error instanceof ApiError);
  // The screens still treat it like a missing connection (saved copy)...
  assert.equal(error.code, "NETWORK");
  // ...but the queue sees an answer and backs off as long as the server asked.
  assert.equal(error.status, 429);
  assert.equal(failureKind(error), "busy");
  assert.equal(retryWaitMs(0, error), 7000);
  assert.equal(keepsWaiting(200, error), true);
  // A reply came, so the app is not offline, and the session is kept.
  assert.equal(isOnline(), true);
  assert.equal(readSession()?.refreshToken, "r1");
});

test("a refresh answered 5xx backs off too", async () => {
  await signIn("a1", "r1");
  handler = (url) => (url.endsWith("/auth/refresh") ? json(503, {}) : unauthorized());
  const error = await api.get("/things").catch((caught: unknown) => caught);
  assert.equal(failureKind(error), "busy");
  assert.equal(retryWaitMs(0, error), 2000);
  assert.equal(readSession()?.accessToken, "a1");
});

test("several rejected requests share one refresh", async () => {
  await signIn("a1", "r1");
  handler = (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      return json(200, { accessToken: "a2", refreshToken: "r2", user });
    }
    const token = new Headers(init.headers).get("Authorization");
    return token === "Bearer a2" ? json(200, { ok: url }) : unauthorized();
  };
  const answers = await Promise.all([api.get("/one"), api.get("/two"), api.get("/three")]);
  assert.equal(answers.length, 3);
  assert.equal(refreshCalls(), 1);
  assert.equal(readSession()?.accessToken, "a2");
});

test("a late 401 for an old token retries with the new one, without a second refresh", async () => {
  await signIn("a1", "r1");
  const slow = deferred<Response>();
  handler = (url, init) => {
    const token = new Headers(init.headers).get("Authorization");
    if (url.endsWith("/auth/refresh")) return json(200, { accessToken: "a2", refreshToken: "r2", user });
    if (url.endsWith("/slow") && token === "Bearer a1") return slow.promise;
    return token === "Bearer a2" ? json(200, { ok: url }) : unauthorized();
  };

  const late = api.get("/slow");
  // Another request is rejected, and its refresh finishes first.
  await api.get("/fast");
  assert.equal(refreshCalls(), 1);
  // Now the first request's 401 (for the old token) arrives.
  slow.resolve(unauthorized());
  assert.deepEqual(await late, { ok: "http://localhost:3000/api/slow" });
  assert.equal(refreshCalls(), 1);
  assert.equal(calls.filter((call) => call.url.endsWith("/slow")).map((call) => call.token).join(","), "a1,a2");
});

test("a refresh answered 401 after signing in again leaves the new session alone", async () => {
  await signIn("a1", "r1");
  writeCache(qk.lists("home-1"), ["Groceries"]);
  const refresh = deferred<Response>();
  handler = (url, init) => {
    const token = new Headers(init.headers).get("Authorization");
    if (url.endsWith("/auth/refresh")) return refresh.promise;
    if (url.endsWith("/auth/login")) return json(200, { accessToken: "b1", refreshToken: "s1", user });
    return token === "Bearer b1" ? json(200, { ok: true }) : unauthorized();
  };

  const request = api.get("/things");
  // Wait until the refresh is on its way, then sign in again meanwhile.
  while (refreshCalls() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  await login("tester", "secret");
  refresh.resolve(unauthorized());

  // The old session's "no" does not sign out the new one or clear the phone.
  assert.deepEqual(await request, { ok: true });
  assert.equal(readSession()?.accessToken, "b1");
  assert.deepEqual(readCache(qk.lists("home-1")), ["Groceries"]);
});

test("a refresh answered 401 for the current session signs out and clears the phone", async () => {
  await signIn("a1", "r1");
  writeCache(qk.lists("home-1"), ["Groceries"]);
  handler = (url) => (url.endsWith("/auth/refresh") ? unauthorized() : unauthorized());
  const error = await api.get("/things").catch((caught: unknown) => caught);
  assert.ok(error instanceof ApiError);
  assert.equal(error.code, "NOT_SIGNED_IN");
  assert.equal(readSession(), null);
  assert.equal(readCache(qk.lists("home-1")), undefined);
  reportRequestOk();
});

test("a busy answer carries the server's Retry-After", async () => {
  await signIn("a1", "r1");
  handler = () => json(503, { message: "Down for a moment" }, { "Retry-After": "3" });
  const error = await api.get("/things").catch((caught: unknown) => caught);
  assert.ok(error instanceof ApiError);
  assert.equal(error.status, 503);
  assert.equal(error.retryAfterMs, 3000);
  assert.equal(retryWaitMs(0, error), 3000);
});

test("a request rejected after someone else signed in is not sent again under their account", async () => {
  await signIn("a1", "r1");
  const slow = deferred<Response>();
  const other = { ...user, id: "other-user" };
  handler = (url, init) => {
    const token = new Headers(init.headers).get("Authorization");
    if (url.endsWith("/auth/login")) return json(200, { accessToken: "b1", refreshToken: "s1", user: other });
    if (url.endsWith("/slow") && token === "Bearer a1") return slow.promise;
    return token === "Bearer b1" ? json(200, { ok: url }) : unauthorized();
  };

  const late = api.get("/slow");
  while (calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  await login("other", "secret");
  slow.resolve(unauthorized());

  const error = await late.catch((caught: unknown) => caught);
  assert.ok(error instanceof ApiError);
  assert.equal(error.code, "NOT_SIGNED_IN");
  // Sent once, with the first account's token only; the new session stays.
  assert.equal(calls.filter((call) => call.url.endsWith("/slow")).map((call) => call.token).join(","), "a1");
  assert.equal(readSession()?.accessToken, "b1");
});

test("a refresh refused with another 4xx keeps the session and is not 'busy'", async () => {
  await signIn("a1", "r1");
  handler = (url) => (url.endsWith("/auth/refresh") ? json(403, { message: "Forbidden" }) : unauthorized());
  const error = await api.get("/things").catch((caught: unknown) => caught);
  assert.ok(error instanceof ApiError);
  assert.equal(error.code, "NETWORK");
  assert.equal(error.status, undefined);
  assert.equal(failureKind(error), "offline");
  assert.equal(readSession()?.refreshToken, "r1");
});
