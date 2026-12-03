import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

type AppNightModeNative = {
  setNightMode(mode: "light" | "dark" | "system"): void;
  /** Added with the theme cross-fade; missing on APKs built before it. */
  coverWithSnapshot?: () => Promise<number>;
  revealTheme?: (id: number, through: string | null) => Promise<void>;
};

// Missing on web, iOS and APKs built before this module existed.
const native: AppNightModeNative | null =
  Platform.OS === "android" ? requireOptionalNativeModule<AppNightModeNative>("AppNightMode") : null;

/** So the next launch's system splash uses the app's theme, not just the phone's. */
export function setAppNightMode(mode: "light" | "dark" | "system") {
  try {
    native?.setNightMode(mode);
  } catch {
    // Only the next launch's splash colour depends on this.
  }
}

/** This phone and APK can cross-fade between themes. */
export const themeFadeAvailable = typeof native?.coverWithSnapshot === "function";

/**
 * Lays a picture of the screen over the app, so the theme can change unseen
 * underneath it. Resolves to the picture's id, or 0 when nothing was covered
 * (then just change the theme).
 */
export async function coverWithSnapshot(): Promise<number> {
  try {
    return (await native?.coverWithSnapshot?.()) ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Fades the picture out. Safe to call with 0 or an old id. With `through`
 * (a "#RRGGBB" colour) the old page fades into that colour first and the new
 * page fades in from it, for themes laid out differently.
 */
export function revealTheme(id: number, through: string | null = null) {
  if (id === 0) return;
  native?.revealTheme?.(id, through).catch(() => {
    // The picture fades out by itself shortly after.
  });
}
