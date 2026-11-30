import "@/features/auth/utils/session-storage";
import { useSyncExternalStore } from "react";

/**
 * The Liquid glass setting: on (the default) or off.
 *
 * On, the tab bar is drawn as glass that bends the page behind it, on phones
 * that can do it (see `liquidGlassAvailable`). Off, or on any other phone, the
 * tab bar is the blurred bar it was before.
 */
const STORAGE_KEY = "one-more-thing.liquid-glass";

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
    return storage()?.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

let enabled = readStored();
const listeners = new Set<() => void>();

export function readLiquidGlassEnabled(): boolean {
  return enabled;
}

export function writeLiquidGlassEnabled(next: boolean) {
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
export function useLiquidGlassSetting(): { enabled: boolean; setEnabled: (next: boolean) => void } {
  const value = useSyncExternalStore(subscribe, readLiquidGlassEnabled, readLiquidGlassEnabled);
  return { enabled: value, setEnabled: writeLiquidGlassEnabled };
}
