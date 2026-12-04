import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform, View, useColorScheme as useSystemColorScheme } from "react-native";
import * as SystemUI from "expo-system-ui";
import { vars, useColorScheme } from "nativewind";
import { useReducedMotion } from "react-native-reanimated";
import {
  DEFAULT_ACCENT,
  DEFAULT_SURFACE_DEPTH,
  getColors,
  getCssVars,
  getGlassColors,
  withWallpaperSurfaces,
  normalizeGlassFrost,
  normalizeHex,
  normalizeSurfaceDepth,
  shadow as baseShadow,
  type GlassFrost,
  type SurfaceDepth,
  type ThemeColors,
  type ThemeScheme,
} from "@/constants/theme";
import {
  readStoredAccent,
  readStoredGlassFrost,
  readStoredSurfaceDepth,
  readStoredThemePreference,
  writeStoredAccent,
  writeStoredGlassFrost,
  writeStoredSurfaceDepth,
  writeStoredThemePreference,
  type ThemePreference,
} from "@/lib/theme-storage";
import {
  glassThemeMove,
  isGlassThemeOffered,
  isGlassThemeRetired,
  themeInUse,
} from "@/lib/glass-theme";
import { useGlassSheetsSetting, writeGlassSheetsEnabled } from "@/lib/glass-sheets";
import { useLiquidGlassSetting } from "@/lib/liquid-glass";
import { isMotionOff } from "@/lib/motion";
import {
  readWallpaperSettings,
  useWallpaperSettings,
  writeWallpaperSettings,
} from "@/lib/wallpaper";
import {
  coverWithSnapshot,
  revealTheme,
  setAppNightMode,
  themeFadeAvailable,
} from "@/modules/app-night-mode/src";
import { liquidGlassAvailable } from "@/modules/liquid-glass/src";

/** Android 15+ only (see glass-theme). The phone's version and memory class do not change while the app runs. */
const GLASS_THEME_OFFERED = isGlassThemeOffered(Platform.OS, Platform.Version, liquidGlassAvailable);

/**
 * On those Android phones the Glass theme is split into its parts: the
 * wallpaper (its glow is the "Theme color" one) and the Glass sheets and
 * menus switch, both in Light, Dark and Auto. iPhone and web keep the theme.
 */
const GLASS_THEME_RETIRED = isGlassThemeRetired(Platform.OS, GLASS_THEME_OFFERED);

/**
 * The app wallpaper needs the frosted cards, which only phones offered the
 * Glass theme on Android can draw well; everywhere else it is hidden.
 */
const WALLPAPER_OFFERED = GLASS_THEME_RETIRED;

/** A phone that had Glass picked moves, once, to the same look made of the parts. */
function moveOffGlassTheme() {
  const move = glassThemeMove(
    readStoredThemePreference(),
    GLASS_THEME_RETIRED,
    readWallpaperSettings().choice.kind !== "none",
  );
  if (!move) return;
  writeGlassSheetsEnabled(move.glassSheets);
  if (move.themeWallpaper) writeWallpaperSettings({ choice: { kind: "theme" } });
  // Last: should a write above fail, the move runs again on the next start.
  writeStoredThemePreference(move.preference);
}
moveOffGlassTheme();

/** Glass pages hand their backdrop to the glass views a moment after they draw. */
const GLASS_SETTLE_MS = 60;

type ThemeContextValue = {
  /** The theme in use: the phone's, unless the user picked one. Glass counts as dark. */
  scheme: ThemeScheme;
  /**
   * The glass theme is on: `colors.paper`, `mist`, `soft` and `line` are
   * see-through, and pages draw a GlassBackdrop behind their content.
   */
  glass: boolean;
  /** The Glass theme can be picked on this phone (iPhone, web; Android has its parts instead). */
  glassOffered: boolean;
  /**
   * Sheets, dialogs, menus and floating bars are liquid glass, with lens
   * buttons: the Glass theme, or the Glass sheets and menus switch.
   */
  glassSurfaces: boolean;
  /** The Glass sheets and menus switch is offered (Android 15+ with liquid glass on). */
  glassSheetsOffered: boolean;
  /**
   * A wallpaper is behind the pages (any theme): pages draw it in their
   * GlassBackdrop, cards frost it, and in light and dark `colors.paper`,
   * `mist`, `soft` and `line` turn see-through.
   */
  wallpaper: boolean;
  /** The wallpaper setting is offered on this phone (Android 15+ with liquid glass on). */
  wallpaperOffered: boolean;
  /** Cards are see-through: the glass theme, or a wallpaper behind them. */
  seeThrough: boolean;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  accent: string;
  surfaceDepth: SurfaceDepth;
  glassFrost: GlassFrost;
  colors: ThemeColors;
  shadow: typeof baseShadow;
  setScheme: (scheme: ThemeScheme) => void;
  setAccent: (accent: string) => void;
  setSurfaceDepth: (depth: SurfaceDepth) => void;
  setGlassFrost: (frost: GlassFrost) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { setColorScheme } = useColorScheme();
  const [savedPreference, setPreferenceState] = useState<ThemePreference>(
    readStoredThemePreference,
  );
  // A phone below Android 15 that had picked Glass shows Dark (see glass-theme).
  const preference = themeInUse(savedPreference, GLASS_THEME_OFFERED && !GLASS_THEME_RETIRED);
  const system = useSystemColorScheme();
  const glass = preference === "glass";
  const scheme: ThemeScheme =
    preference === "system"
      ? system === "dark"
        ? "dark"
        : "light"
      : glass
        ? "dark"
        : preference;
  const [accent, setAccentState] = useState(readStoredAccent);
  const [surfaceDepth, setSurfaceDepthState] = useState<SurfaceDepth>(
    readStoredSurfaceDepth,
  );
  const [glassFrost, setGlassFrostState] = useState<GlassFrost>(readStoredGlassFrost);
  const liquidGlass = useLiquidGlassSetting();
  const wallpaperSettings = useWallpaperSettings();
  const wallpaperOffered = WALLPAPER_OFFERED && liquidGlass.enabled;
  const wallpaper = wallpaperOffered && wallpaperSettings.choice.kind !== "none";
  const seeThrough = glass || wallpaper;
  const glassSheets = useGlassSheetsSetting();
  const glassSheetsOffered = GLASS_THEME_RETIRED && liquidGlass.enabled;
  const glassSurfaces = glass || (glassSheetsOffered && glassSheets.enabled);

  const colors = useMemo(() => {
    if (glass) return getGlassColors(accent, glassFrost);
    const palette = getColors(scheme, accent, surfaceDepth);
    return wallpaper ? withWallpaperSurfaces(palette, scheme) : palette;
  }, [glass, wallpaper, scheme, accent, surfaceDepth, glassFrost]);
  const themeVars = useMemo(() => vars(getCssVars(colors)), [colors]);
  const shadow = useMemo(
    () => ({
      ...baseShadow,
      color: scheme === "dark" ? "#000000" : colors.ink,
      opacity: scheme === "dark" ? 0.4 : baseShadow.opacity,
      // Android draws a shadow under the whole view: through glass it shows as a grey slab.
      elevation: seeThrough ? 0 : baseShadow.elevation,
    }),
    [seeThrough, scheme, colors.ink],
  );

  useEffect(() => {
    // "system" hands control back to the phone, so its changes reach us.
    // Worked out before the `try`: the React Compiler can't compile a
    // conditional inside one.
    const nativeScheme = preference === "system" ? "system" : scheme;
    try {
      setColorScheme(nativeScheme);
    } catch {
      // NativeWind still applies CSS variables from the root style.
    }

    const webDocument = (
      globalThis as {
        document?: {
          documentElement: {
            classList: { toggle: (name: string, force?: boolean) => void };
          };
        };
      }
    ).document;
    webDocument?.documentElement.classList.toggle("dark", scheme === "dark");
    // Android shows its launch splash before any JS runs; this is how it learns the app's theme.
    setAppNightMode(preference === "system" ? "system" : scheme);

    writeStoredAccent(accent);
    writeStoredSurfaceDepth(surfaceDepth);
    writeStoredGlassFrost(glassFrost);
    void SystemUI.setBackgroundColorAsync(colors.ice).catch(() => {
      // Web and some devices do not support a system background color.
    });
  }, [scheme, preference, accent, surfaceDepth, glassFrost, colors.ice, setColorScheme]);

  // The theme cross-fade (Android): a picture of the screen covers the app,
  // the theme changes underneath, then the picture fades out. See ThemeFade.kt.
  const systemReducedMotion = useReducedMotion();
  /** The last theme picked, which may not be on screen yet while its picture is taken. */
  const pickedRef = useRef(savedPreference);
  /** The theme on screen. */
  const shownRef = useRef(savedPreference);
  const glassRef = useRef(glass);
  useEffect(() => {
    shownRef.current = savedPreference;
    glassRef.current = glass;
  }, [savedPreference, glass]);
  /** The picture to fade out once the theme it hides has been drawn. */
  const revealIdRef = useRef(0);
  /** Whether the picture shows the Glass theme; Glass is laid out differently. */
  const coveredGlassRef = useRef(false);
  const pickCountRef = useRef(0);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      if (next === pickedRef.current) return;
      pickedRef.current = next;
      writeStoredThemePreference(next);
      // Animations off (or the phone's "remove animations"): the switch stays instant.
      if (!themeFadeAvailable || systemReducedMotion || isMotionOff()) {
        setPreferenceState(next);
        return;
      }
      const pick = ++pickCountRef.current;
      void coverWithSnapshot().then((id) => {
        // A newer pick took over while this picture was taken; it applies its own theme.
        if (pick !== pickCountRef.current) return;
        if (id !== 0 && next === shownRef.current) {
          // Already on screen (picked away and back quickly): nothing will re-draw.
          revealTheme(id);
          return;
        }
        revealIdRef.current = id;
        coveredGlassRef.current = glassRef.current;
        setPreferenceState(next);
      });
    },
    [systemReducedMotion],
  );

  const ice = colors.ice;
  // Runs after the new theme is committed: wait for it to be drawn, then fade the picture.
  useEffect(() => {
    const id = revealIdRef.current;
    if (id === 0) return;
    revealIdRef.current = 0;
    // Into or out of Glass the pages do not line up, so fade through the new background.
    const through = coveredGlassRef.current !== glass ? ice : null;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (glass) timer = setTimeout(() => revealTheme(id, through), GLASS_SETTLE_MS);
        else revealTheme(id, through);
      });
    });
    return () => {
      // A newer theme replaced this one before it was revealed; its own reveal
      // (or the native fallback) clears the picture.
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [savedPreference, glass, ice]);

  /** Picking light or dark is an explicit choice that stops following the phone. */
  const setScheme = useCallback(
    (next: ThemeScheme) => setPreference(next),
    [setPreference],
  );

  const setAccent = useCallback((next: string) => {
    setAccentState(normalizeHex(next) ?? DEFAULT_ACCENT);
  }, []);

  const setSurfaceDepth = useCallback((next: SurfaceDepth) => {
    setSurfaceDepthState(normalizeSurfaceDepth(next) ?? DEFAULT_SURFACE_DEPTH);
  }, []);

  const setGlassFrost = useCallback((next: GlassFrost) => {
    setGlassFrostState(normalizeGlassFrost(next));
  }, []);

  const value = useMemo(
    () => ({
      scheme,
      glass,
      glassOffered: GLASS_THEME_OFFERED && !GLASS_THEME_RETIRED,
      glassSurfaces,
      glassSheetsOffered,
      wallpaper,
      wallpaperOffered,
      seeThrough,
      preference,
      setPreference,
      accent,
      surfaceDepth,
      glassFrost,
      colors,
      shadow,
      setScheme,
      setAccent,
      setSurfaceDepth,
      setGlassFrost,
    }),
    [
      scheme,
      glass,
      glassSurfaces,
      glassSheetsOffered,
      wallpaper,
      wallpaperOffered,
      seeThrough,
      preference,
      setPreference,
      accent,
      surfaceDepth,
      glassFrost,
      colors,
      shadow,
      setScheme,
      setAccent,
      setSurfaceDepth,
      setGlassFrost,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View
        style={[{ flex: 1, backgroundColor: colors.ice }, themeVars]}
        className={scheme === "dark" ? "dark" : undefined}
      >
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return context;
}
