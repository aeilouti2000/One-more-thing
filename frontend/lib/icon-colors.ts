import "@/features/auth/utils/session-storage";
import { useSyncExternalStore } from "react";

/**
 * The Icon colors setting, for the square icon tiles (Settings rows, the
 * Home page, the invite card):
 * - "theme" (the default): every icon in the theme colour, as before.
 * - "colorful": the usual tile, each icon in its own fixed colour.
 * - "tinted": each icon in its own colour on a soft tile of that colour.
 * The fixed colours never change with the theme colour.
 */
export type IconColorMode = "theme" | "colorful" | "tinted";

export const ICON_COLOR_MODES: IconColorMode[] = ["theme", "colorful", "tinted"];

const STORAGE_KEY = "one-more-thing.icon-colors";

function storage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // SSR and some native runtimes do not expose localStorage.
  }
  return null;
}

function readStored(): IconColorMode {
  try {
    const value = storage()?.getItem(STORAGE_KEY);
    return value === "colorful" || value === "tinted" ? value : "theme";
  } catch {
    return "theme";
  }
}

let mode = readStored();
const listeners = new Set<() => void>();

export function readIconColorMode(): IconColorMode {
  return mode;
}

export function writeIconColorMode(next: IconColorMode) {
  if (next === mode) return;
  mode = next;
  try {
    storage()?.setItem(STORAGE_KEY, next);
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
export function useIconColorMode(): { mode: IconColorMode; setMode: (next: IconColorMode) => void } {
  const value = useSyncExternalStore(subscribe, readIconColorMode, readIconColorMode);
  return { mode: value, setMode: writeIconColorMode };
}

/** One fixed colour, a little deeper on light themes so it reads on a pale tile. */
type Hue = { dark: string; light: string };

const RED: Hue = { dark: "#FF5A52", light: "#E5352B" };
const ORANGE: Hue = { dark: "#FF9F0A", light: "#E07800" };
const YELLOW: Hue = { dark: "#FFC93C", light: "#C99300" };
const GREEN: Hue = { dark: "#34C759", light: "#1FA347" };
const TEAL: Hue = { dark: "#30C3D6", light: "#1592A6" };
const BLUE: Hue = { dark: "#3B8BFF", light: "#1F6FE5" };
const INDIGO: Hue = { dark: "#7A78FF", light: "#5856D6" };
const PURPLE: Hue = { dark: "#C27BF0", light: "#9B45D1" };
const PINK: Hue = { dark: "#FF5C8A", light: "#E0336A" };
const GRAY: Hue = { dark: "#A3ADB8", light: "#6B7682" };

/** Order for icons with no colour of their own (picked by name, so it never changes). */
const SPARE: Hue[] = [BLUE, GREEN, ORANGE, PURPLE, TEAL, PINK, INDIGO, RED, YELLOW];

/** Each icon's colour, by its name without "-outline". The same icon is the same colour everywhere. */
const ICON_HUES: Record<string, Hue> = {
  notifications: RED,
  alarm: RED,
  trash: RED,
  "log-out": RED,
  unlink: RED,
  flame: RED,
  home: GREEN,
  "checkmark-circle": GREEN,
  cash: GREEN,
  "stats-chart": GREEN,
  receipt: GREEN,
  "color-palette": PURPLE,
  sparkles: PURPLE,
  happy: PURPLE,
  images: PURPLE,
  image: PURPLE,
  language: BLUE,
  "information-circle": BLUE,
  "document-text": BLUE,
  reader: BLUE,
  list: BLUE,
  mail: BLUE,
  "phone-portrait": BLUE,
  pin: ORANGE,
  pricetags: ORANGE,
  flash: YELLOW,
  "pie-chart": TEAL,
  water: TEAL,
  snow: TEAL,
  sync: TEAL,
  refresh: TEAL,
  pulse: TEAL,
  "lock-closed": INDIGO,
  "shield-checkmark": INDIGO,
  key: INDIGO,
  moon: INDIGO,
  "cloud-offline": GRAY,
  people: PINK,
  person: PINK,
  chatbubbles: PINK,
  share: PINK,
  "swap-horizontal": ORANGE,
  hourglass: ORANGE,
  time: ORANGE,
  albums: PURPLE,
  grid: BLUE,
  apps: BLUE,
  options: GRAY,
  text: GRAY,
  create: ORANGE,
  scan: TEAL,
  download: GREEN,
  calendar: ORANGE,
  bookmark: ORANGE,
  pricetag: ORANGE,
  cart: GREEN,
  storefront: GREEN,
  leaf: GREEN,
  "card-multiple": TEAL,
  calculator: TEAL,
  "playlist-plus": BLUE,
  at: BLUE,
  bulb: YELLOW,
  medkit: RED,
  "alert-circle": RED,
  ban: RED,
  exit: RED,
  "person-remove": RED,
  camera: GRAY,
  archive: GRAY,
  search: GRAY,
};

function spareHue(name: string): Hue {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) | 0;
  }
  return SPARE[Math.abs(hash) % SPARE.length];
}

/** The fixed colour of an icon, by its name (Ionicons or the pin's community name). */
export function iconColor(name: string, scheme: "light" | "dark"): string {
  const base = name.replace(/-(outline|sharp)$/, "");
  const hue = ICON_HUES[base] ?? spareHue(base);
  return hue[scheme];
}
