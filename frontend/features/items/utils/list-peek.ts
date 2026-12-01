import { useSyncExternalStore } from "react";

/**
 * The list a long card swipe will open, while the card is pulled that far.
 * The items header shows its name; kept outside React state so only the
 * header re-renders, not the whole items screen.
 */
let peek: string | null = null;
const listeners = new Set<() => void>();

export function setListPeek(name: string | null) {
  if (peek === name) return;
  peek = name;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useListPeek() {
  return useSyncExternalStore(subscribe, () => peek);
}
