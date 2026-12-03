type Listener = () => void;

const listeners = new Set<Listener>();

export function onListChanged(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Changes come in bursts (a change saved, the queue emptied, a partner's push,
 * back in the app): one reload covers a burst. Short enough not to be seen.
 */
export const LIST_CHANGED_WAIT_MS = 300;
/** A steady stream of changes (quick ticks in a shop) still reloads at least this often. */
export const LIST_CHANGED_MAX_WAIT_MS = 1000;
let pending: ReturnType<typeof setTimeout> | null = null;
let burstStartedAt = 0;

function notify() {
  pending = null;
  for (const listener of [...listeners]) listener();
}

/** Asks every screen showing a list to reload it; calls close together count once. */
export function emitListChanged() {
  const now = Date.now();
  if (!pending) {
    burstStartedAt = now;
  } else {
    // Held back long enough already: let the planned reload happen.
    if (now - burstStartedAt >= LIST_CHANGED_MAX_WAIT_MS) return;
    clearTimeout(pending);
  }
  const wait = Math.min(LIST_CHANGED_WAIT_MS, Math.max(0, burstStartedAt + LIST_CHANGED_MAX_WAIT_MS - now));
  pending = setTimeout(notify, wait);
}

type FocusListener = (homeId: string, listId: string) => void;

const focusListeners = new Set<FocusListener>();

/** Ask the Items screen to show a list (opened from a notification). */
export function onFocusList(listener: FocusListener) {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

export function emitFocusList(homeId: string, listId: string) {
  for (const listener of focusListeners) listener(homeId, listId);
}
