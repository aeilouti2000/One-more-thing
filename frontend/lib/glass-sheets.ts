import "@/features/auth/utils/session-storage";
import { useSyncExternalStore } from "react";

/**
 * The "Glass sheets and menus" setting: off (the default) or on.
 *
 * On, sheets, dialogs, menus and floating bars are liquid glass that shows
 * the page behind them, blurred, and their buttons are glass lenses, in the
 * light and dark themes. It costs more to draw than the solid look, so it is
 * opt-in. Offered only where the Glass theme was (Android 15+ with real
 * glass), and only while the Liquid glass switch is on.
 */
const STORAGE_KEY = "one-more-thing.glass-sheets";

function storage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // SSR and some native runtimes do not expose localStorage.
  }
  return null;
}

function readStored(): boolean {
  try {
    return storage()?.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

let enabled = readStored();
const listeners = new Set<() => void>();

export function readGlassSheetsEnabled(): boolean {
  return enabled;
}

export function writeGlassSheetsEnabled(next: boolean) {
  if (next === enabled) return;
  enabled = next;
  try {
    storage()?.setItem(STORAGE_KEY, next ? "on" : "off");
  } catch {
    // Keep the in-memory choice when persistence is unavailable.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The setting, for components: they re-render when it changes. */
export function useGlassSheetsSetting(): { enabled: boolean; setEnabled: (next: boolean) => void } {
  const value = useSyncExternalStore(subscribe, readGlassSheetsEnabled, readGlassSheetsEnabled);
  return { enabled: value, setEnabled: writeGlassSheetsEnabled };
}
