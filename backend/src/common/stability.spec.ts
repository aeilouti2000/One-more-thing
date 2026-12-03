import { describe, expect, it } from "@jest/globals";
import { inPhotoQueue, PHOTO_QUEUE_LIMIT, PhotoQueueFullError } from "./storage/photo-queue";
import { REFRESH_IP_THROTTLER, refreshTracker } from "./user-throttler.guard";

describe("inPhotoQueue", () => {
  it("processes one photo at a time, in the order they arrived", async () => {
    const events: string[] = [];
    let active = 0;
    let most = 0;
    const job = (name: string) =>
      inPhotoQueue(async () => {
        active += 1;
        most = Math.max(most, active);
        events.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push(`end ${name}`);
        active -= 1;
        return name;
      });
    await expect(Promise.all([job("a"), job("b"), job("c")])).resolves.toEqual(["a", "b", "c"]);
    expect(most).toBe(1);
    expect(events).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
  });

  it("answers busy once too many are waiting, and recovers afterwards", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = inPhotoQueue(() => gate);
    const queued = Array.from({ length: PHOTO_QUEUE_LIMIT }, () => inPhotoQueue(async () => "ok"));
    await expect(inPhotoQueue(async () => "late")).rejects.toBeInstanceOf(PhotoQueueFullError);
    release();
    await first;
    await expect(Promise.all(queued)).resolves.toEqual(queued.map(() => "ok"));
    await expect(inPhotoQueue(async () => "again")).resolves.toBe("again");
  });

  it("frees the turn when a photo fails", async () => {
    await expect(inPhotoQueue(async () => Promise.reject(new Error("bad photo")))).rejects.toThrow("bad photo");
    await expect(inPhotoQueue(async () => "next")).resolves.toBe("next");
  });
});

describe("refresh rate limits", () => {
  it("counts refreshes per sign-in, so phones behind one address don't share a limit", async () => {
    const a = await refreshTracker({ ip: "1.2.3.4", body: { refreshToken: "token-a" } });
    const b = await refreshTracker({ ip: "1.2.3.4", body: { refreshToken: "token-b" } });
    expect(a).not.toBe(b);
    expect(a).toMatch(/^refresh:[0-9a-f]{32}$/);
    // The token itself is never used as the counter's name.
    expect(a).not.toContain("token-a");
    await expect(refreshTracker({ ip: "1.2.3.4", body: { refreshToken: "token-a" } })).resolves.toBe(a);
  });

  it("falls back to the IP address without a token", async () => {
    await expect(refreshTracker({ ip: "1.2.3.4", body: {} })).resolves.toBe("1.2.3.4");
    await expect(refreshTracker({ ip: "1.2.3.4" })).resolves.toBe("1.2.3.4");
  });

  it("keeps a looser per-IP limit that only counts refresh requests", async () => {
    const context = (path: string) => ({ switchToHttp: () => ({ getRequest: () => ({ path }) }) }) as never;
    expect(REFRESH_IP_THROTTLER.skipIf(context("/api/auth/refresh"))).toBe(false);
    expect(REFRESH_IP_THROTTLER.skipIf(context("/api/auth/login"))).toBe(true);
    expect(REFRESH_IP_THROTTLER.skipIf(context("/api/homes"))).toBe(true);
    await expect(REFRESH_IP_THROTTLER.getTracker({ ip: "9.9.9.9" })).resolves.toBe("9.9.9.9");
  });
});
