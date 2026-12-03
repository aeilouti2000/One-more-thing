import { useSyncExternalStore } from "react";

/**
 * Whether a bottom sheet is on screen anywhere in the app (from the moment it
 * opens until its close animation ends).
 *
 * On the Glass theme a sheet's glass shows the page behind it, so every change
 * to that page makes the sheet's glass draw again. Things behind a sheet that
 * animate forever (the Add bar's typing hint) hold still while one is open.
 */

let openSheets = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/** Counts one sheet as open. Call the returned function once it is gone; calling it again does nothing. */
export function markSheetOpen(): () => void {
  openSheets += 1;
  notify();
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    openSheets -= 1;
    notify();
  };
}

export function isAnySheetOpen(): boolean {
  return openSheets > 0;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while at least one sheet is on screen. */
export function useAnySheetOpen(): boolean {
  return useSyncExternalStore(subscribe, isAnySheetOpen, () => false);
}
