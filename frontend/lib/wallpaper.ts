import "@/features/auth/utils/session-storage";
import { useSyncExternalStore } from "react";

/**
 * The app wallpaper: a picture behind every page, which the cards frost like
 * a phone's home screen folders (see components/ui/Wallpaper).
 *
 * Kept on this phone only. A chosen photo is copied into the app's own
 * folder, and the built-in pictures ship inside the app, so it never needs
 * the internet.
 */

/** The pictures that come with the app. */
export type BuiltinWallpaper = "ember" | "lagoon" | "dusk";
export const BUILTIN_WALLPAPERS: BuiltinWallpaper[] = ["ember", "lagoon", "dusk"];

export type WallpaperChoice =
  | { kind: "none" }
  /** The theme colour fading to near black: what the Glass theme painted. */
  | { kind: "theme" }
  | { kind: "builtin"; id: BuiltinWallpaper }
  | { kind: "photo"; uri: string };

/** Each of these is a step from 0 to WALLPAPER_STEPS - 1. */
export type WallpaperSettings = {
  choice: WallpaperChoice;
  /** The kept copy of the person's own photo, so it can be picked again after a built-in one. */
  photo: string | null;
  /** How much the picture itself is blurred. */
  blur: number;
  /** How much the picture is toned down (darker in dark themes, paler in light). */
  shade: number;
  /** How frosted the cards are. */
  frost: number;
};

export const WALLPAPER_STEPS = 5;

export const DEFAULT_WALLPAPER: WallpaperSettings = {
  choice: { kind: "none" },
  photo: null,
  blur: 0,
  shade: 2,
  frost: 2,
};

/** Blur of the picture behind the page, in px, per step. */
export const PHOTO_BLUR_PX = [0, 4, 10, 18, 30];
/** How much black lies over the picture in dark themes, per step. */
export const DARK_SHADE = [0, 0.15, 0.3, 0.45, 0.6];
/** How much white lies over the picture in light themes, per step: dark text must stay readable. */
export const LIGHT_SHADE = [0.2, 0.35, 0.5, 0.65, 0.8];
/**
 * Blur of the picture inside a card, in dp, per step. Even the lightest must
 * read as frosted: below about 12dp a card looked like a see-through one.
 */
export const CARD_FROST_DP = [12, 18, 26, 34, 46];

function step(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < WALLPAPER_STEPS
    ? value
    : fallback;
}

function parseChoice(value: unknown): WallpaperChoice {
  if (!value || typeof value !== "object") return { kind: "none" };
  const choice = value as { kind?: unknown; id?: unknown; uri?: unknown };
  if (choice.kind === "theme") return { kind: "theme" };
  if (choice.kind === "builtin" && BUILTIN_WALLPAPERS.includes(choice.id as BuiltinWallpaper)) {
    return { kind: "builtin", id: choice.id as BuiltinWallpaper };
  }
  if (choice.kind === "photo" && typeof choice.uri === "string" && choice.uri.length > 0) {
    return { kind: "photo", uri: choice.uri };
  }
  return { kind: "none" };
}

/** Saved text back to settings; anything unknown or broken falls back to the defaults. */
export function parseWallpaperSettings(raw: string | null | undefined): WallpaperSettings {
  if (!raw) return DEFAULT_WALLPAPER;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof WallpaperSettings, unknown>>;
    if (!value || typeof value !== "object") return DEFAULT_WALLPAPER;
    return {
      choice: parseChoice(value.choice),
      photo: typeof value.photo === "string" && value.photo.length > 0 ? value.photo : null,
      blur: step(value.blur, DEFAULT_WALLPAPER.blur),
      shade: step(value.shade, DEFAULT_WALLPAPER.shade),
      frost: step(value.frost, DEFAULT_WALLPAPER.frost),
    };
  } catch {
    return DEFAULT_WALLPAPER;
  }
}

/** The same choice: same picture, or both none. */
export function sameChoice(a: WallpaperChoice, b: WallpaperChoice): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "builtin" && b.kind === "builtin") return a.id === b.id;
  if (a.kind === "photo" && b.kind === "photo") return a.uri === b.uri;
  return true;
}

const STORAGE_KEY = "one-more-thing.wallpaper";

function storage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // SSR and some native runtimes do not expose localStorage.
  }
  return null;
}

function readStored(): WallpaperSettings {
  try {
    return parseWallpaperSettings(storage()?.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_WALLPAPER;
  }
}

let settings = readStored();
const listeners = new Set<() => void>();

export function readWallpaperSettings(): WallpaperSettings {
  return settings;
}

export function writeWallpaperSettings(next: Partial<WallpaperSettings>) {
  const merged: WallpaperSettings = {
    choice: next.choice ?? settings.choice,
    photo: next.photo === undefined ? settings.photo : next.photo,
    blur: step(next.blur, settings.blur),
    shade: step(next.shade, settings.shade),
    frost: step(next.frost, settings.frost),
  };
  if (
    sameChoice(merged.choice, settings.choice) &&
    merged.photo === settings.photo &&
    merged.blur === settings.blur &&
    merged.shade === settings.shade &&
    merged.frost === settings.frost
  ) {
    return;
  }
  settings = merged;
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(merged));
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

/** The settings, for components: they re-render when they change. */
export function useWallpaperSettings(): WallpaperSettings {
  return useSyncExternalStore(subscribe, readWallpaperSettings, readWallpaperSettings);
}
