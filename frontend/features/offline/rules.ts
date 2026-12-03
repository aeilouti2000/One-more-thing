/**
 * What a failed send means for a change waiting on the phone. Kept free of
 * app imports so the rules can be tested on their own.
 */
export type FailureKind =
  /** No answer from the server (no internet, or it is still waking): keep waiting. */
  | "offline"
  /** The server is busy or limiting requests: try again shortly. */
  | "busy"
  /** The server said no (the item is gone, no access any more): drop the change. */
  | "refused";

function field(error: unknown, name: string) {
  return typeof error === "object" && error !== null && name in error
    ? (error as Record<string, unknown>)[name]
    : undefined;
}

/** HTTP answers that mean "not now" rather than "no". */
const BUSY_STATUSES = new Set([408, 429, 502, 503, 504]);

/** A saved change whose code is not loaded in this build (see outbox.ts). */
export const UNKNOWN_CHANGE = "UNKNOWN_CHANGE";

export function failureKind(error: unknown): FailureKind {
  const code = field(error, "code");
  const status = Number(field(error, "status") ?? 0);
  if (code === "NETWORK") {
    // An answer came, but the request could not go through (the session could
    // not be renewed just then): the server is there, so it is "busy", and the
    // queue backs off instead of retrying at once.
    return status > 0 ? "busy" : "offline";
  }
  if (code === UNKNOWN_CHANGE) return "offline";
  if (BUSY_STATUSES.has(status)) return "busy";
  // The server answered with a real refusal.
  if (status >= 400) return "refused";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    message.includes("network") ||
    message.includes("timed out") ||
    message.includes("failed to fetch") ||
    message.includes("offline")
  ) {
    return "offline";
  }
  return "refused";
}

/**
 * Tries allowed for a saved change whose code this build does not have. It can
 * never be sent, so after these it is dropped instead of holding up the rest.
 */
export const UNKNOWN_CHANGE_TRIES = 40;

/**
 * Tries allowed for a change that keeps failing in a way that should pass (no
 * answer, busy) while the queue is running. With no connection the queue
 * pauses, so these only add up while the server answers other requests: at
 * the 30 s ceiling this is about two hours of trying. After that the change is
 * dropped, so one change that can never go through (an upload that always
 * times out, a request that always gets 502) cannot hold up every sync.
 */
export const PASSING_FAILURE_TRIES = 240;

/**
 * Whether a change that just failed should stay in the queue. A failure that
 * passes (no connection, a busy or restarting server) keeps it, up to
 * PASSING_FAILURE_TRIES; a real refusal drops it.
 */
export function keepsWaiting(failures: number, error: unknown) {
  if (field(error, "code") === UNKNOWN_CHANGE) return failures < UNKNOWN_CHANGE_TRIES;
  if (failureKind(error) === "refused") return false;
  return failures < PASSING_FAILURE_TRIES;
}

/** The longest wait between two tries while the server keeps answering "busy". */
export const MAX_RETRY_WAIT_MS = 30_000;
/** A server asking for a longer pause than this is asked again after this. */
const MAX_RETRY_AFTER_MS = 10 * 60_000;
/** Quick tries after a dropped connection, before the waits grow. */
const QUICK_OFFLINE_TRIES = 3;
const OFFLINE_WAIT_MS = 800;

function growingWait(step: number) {
  return Math.min(MAX_RETRY_WAIT_MS, 2000 * 2 ** Math.max(0, step));
}

/**
 * How long to wait before the next try. `failures` counts from 0 (TanStack's
 * count before this failure).
 */
export function retryWaitMs(failures: number, error: unknown) {
  const kind = failureKind(error);
  if (kind === "offline") {
    // Without a connection the queue pauses by itself; this is only the short
    // moment before it notices. A change that keeps failing "offline" while the
    // server answers other requests slows down, so it can't spin.
    if (field(error, "code") === UNKNOWN_CHANGE || failures < QUICK_OFFLINE_TRIES) {
      return OFFLINE_WAIT_MS;
    }
    return growingWait(failures - QUICK_OFFLINE_TRIES);
  }
  const asked = Number(field(error, "retryAfterMs") ?? NaN);
  if (kind === "busy" && Number.isFinite(asked)) {
    // The server said when to come back (rate limit, maintenance).
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(1000, asked));
  }
  return growingWait(failures - 1);
}

/**
 * A `Retry-After` header in milliseconds: either seconds ("30") or a date.
 * Undefined when missing or unreadable.
 */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, at - now);
}

/** "Already gone" is what a delete wanted: the server's 404 counts as done. */
export function isAlreadyGone(error: unknown) {
  return Number(field(error, "status") ?? 0) === 404;
}

/** Steps between checks while the server cannot be reached. */
const PROBE_WAITS_MS = [2000, 4000, 8000, 15_000, 30_000];

export function probeWaitMs(attempt: number) {
  return PROBE_WAITS_MS[Math.min(Math.max(0, attempt), PROBE_WAITS_MS.length - 1)];
}
