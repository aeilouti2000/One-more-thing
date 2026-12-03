import type { ThemePreference } from "@/lib/theme-storage";

/** Android 15. */
export const GLASS_THEME_MIN_ANDROID_API = 35;

/**
 * Whether the Glass theme is offered on this phone. On Android it needs
 * Android 15 or newer (`version` is the API level there) and real glass,
 * which low-memory phones do not get (`liquidGlass`). iPhone and web keep it.
 */
export function isGlassThemeOffered(
  os: string,
  version: number | string | undefined,
  liquidGlass: boolean,
): boolean {
  if (os !== "android") return true;
  return typeof version === "number" && version >= GLASS_THEME_MIN_ANDROID_API && liquidGlass;
}

/**
 * The theme to use. Where Glass is not offered, a saved Glass shows as Dark
 * (Glass is built on Dark). It stays saved, so a phone that later updates to
 * Android 15 gets Glass back; picking another theme saves that one as usual.
 */
export function themeInUse(saved: ThemePreference, glassOffered: boolean): ThemePreference {
  return saved === "glass" && !glassOffered ? "dark" : saved;
}
