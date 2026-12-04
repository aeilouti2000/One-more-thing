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

/**
 * Where the Glass theme has been split into its parts (Android phones it is
 * offered on): the theme picker has no Glass, and the look comes from the
 * wallpaper ("Theme color" is its glow) and the Glass sheets and menus
 * switch. iPhone and web keep the Glass theme.
 */
export function isGlassThemeRetired(os: string, glassOffered: boolean): boolean {
  return os === "android" && glassOffered;
}

/**
 * What a phone with Glass saved moves to, once, where Glass is retired: Dark
 * (Glass is built on Dark), with glass sheets on and the theme colour glow as
 * the wallpaper, unless a wallpaper is already chosen. Null: nothing to move.
 */
export function glassThemeMove(
  saved: ThemePreference,
  retired: boolean,
  wallpaperChosen: boolean,
): { preference: "dark"; glassSheets: true; themeWallpaper: boolean } | null {
  if (!retired || saved !== "glass") return null;
  return { preference: "dark", glassSheets: true, themeWallpaper: !wallpaperChosen };
}
