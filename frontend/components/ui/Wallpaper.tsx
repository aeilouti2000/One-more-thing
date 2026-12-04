import { File, Paths } from "expo-file-system";
import { Image, type ImageSource } from "expo-image";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View, processColor, useWindowDimensions } from "react-native";
import { glassBackdropStyle } from "@/constants/theme";
import type { ViewHandle } from "@/lib/native-refs";
import {
  CARD_FROST_DP,
  DARK_SHADE,
  LIGHT_SHADE,
  PHOTO_BLUR_PX,
  readWallpaperSettings,
  useWallpaperSettings,
  writeWallpaperSettings,
  type BuiltinWallpaper,
  type WallpaperChoice,
} from "@/lib/wallpaper";
import { LiquidGlass, LiquidGlassTarget, useGlassTargetTag } from "@/modules/liquid-glass/src";
import { useTheme } from "@/providers/ThemeProvider";

/**
 * The app wallpaper (see lib/wallpaper), on phones that can frost it.
 *
 *  - WallpaperLayer: one copy of the picture behind the whole app, fixed to
 *    the screen. Nothing sees it directly (the pages cover it); it is what
 *    the frosted cards blur. It never moves, so the cards share one blurred
 *    copy of it, made once (the target is `still`).
 *  - WallpaperPicture: the picture every page paints as its background (from
 *    GlassBackdrop), lined up with the screen, so it matches what the cards
 *    show.
 *  - WallpaperFrost: the frosted glass of a card. Put it first inside the
 *    card. Like a home screen folder, it blurs only the wallpaper, not the
 *    page behind the card.
 */

const BUILTIN_SOURCES: Record<BuiltinWallpaper, number> = {
  ember: require("../../assets/images/wallpapers/ember.jpg"),
  lagoon: require("../../assets/images/wallpapers/lagoon.jpg"),
  dusk: require("../../assets/images/wallpapers/dusk.jpg"),
};

/** The picture for a choice, or null for none and for the theme colour glow (a fade, not a picture). */
export function wallpaperSource(choice: WallpaperChoice): ImageSource | number | null {
  if (choice.kind === "builtin") return BUILTIN_SOURCES[choice.id];
  if (choice.kind === "photo") return { uri: choice.uri };
  return null;
}

/**
 * The kept photo where it is now, or null when it is gone. A backup restored
 * on another phone (or another user on it) brings the settings back with an
 * old path; the file may be in this phone's folder under the same name, or
 * not have come back at all.
 */
function photoNow(uri: string | null): string | null {
  if (!uri) return null;
  try {
    if (new File(uri).exists) return uri;
    const name = uri.slice(uri.lastIndexOf("/") + 1);
    const here = new File(Paths.document, "wallpaper", name);
    return here.exists ? here.uri : null;
  } catch {
    return null;
  }
}

/** Points the settings at the photo where it is, or drops a photo that is gone. Once, at start. */
function repairWallpaperPhoto() {
  if (Platform.OS !== "android") return;
  const { choice, photo } = readWallpaperSettings();
  const kept = photoNow(photo);
  const shown = choice.kind === "photo" ? photoNow(choice.uri) : null;
  if (kept === photo && (choice.kind !== "photo" || shown === choice.uri)) return;
  writeWallpaperSettings({
    photo: kept,
    choice: choice.kind !== "photo" ? choice : shown ? { kind: "photo", uri: shown } : { kind: "none" },
  });
}
repairWallpaperPhoto();

const WallpaperTagContext = createContext<number | null>(null);

export function WallpaperLayer({ children }: { children: ReactNode }) {
  const { wallpaper } = useTheme();
  const target = useRef<ViewHandle>(null);
  const [mounted, setMounted] = useState(false);
  const tag = useGlassTargetTag(wallpaper && mounted ? target : null);

  return (
    <WallpaperTagContext.Provider value={wallpaper ? tag : null}>
      {/* The slot stays in place when it is empty, so the app below is not rebuilt. */}
      {wallpaper ? (
        <LiquidGlassTarget
          ref={target}
          still
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          onLayout={() => setMounted(true)}
        >
          <WallpaperPicture />
        </LiquidGlassTarget>
      ) : null}
      {children}
    </WallpaperTagContext.Provider>
  );
}

/**
 * The picture, toned down, screen-sized from its parent's top corner. Pages
 * fill the screen, so it lines up with the copy behind the app that the cards
 * frost. (It is not measured: a page measured while it slides in would put
 * the picture off the page.)
 */
export function WallpaperPicture() {
  const { accent, scheme } = useTheme();
  const settings = useWallpaperSettings();
  const screen = useWindowDimensions();
  const source = wallpaperSource(settings.choice);
  const glow = settings.choice.kind === "theme";

  if (!source && !glow) return null;
  const shade =
    scheme === "dark"
      ? `rgba(0, 0, 0, ${DARK_SHADE[settings.shade]})`
      : `rgba(255, 255, 255, ${LIGHT_SHADE[settings.shade]})`;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      {source ? (
        <Image
          source={source}
          contentFit="cover"
          blurRadius={PHOTO_BLUR_PX[settings.blur]}
          transition={0}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: screen.width,
            height: screen.height,
          }}
        />
      ) : (
        <View
          style={[
            { position: "absolute", left: 0, top: 0, width: screen.width, height: screen.height },
            glassBackdropStyle(accent),
          ]}
        />
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: shade }]} />
    </View>
  );
}

/**
 * A card's frosted glass: the wallpaper behind it, blurred, with the card's
 * own see-through colour over it and a light rim. Renders nothing without a
 * wallpaper, so the card's own background is the look everywhere else.
 */
export function WallpaperFrost({
  radius,
  selected = false,
}: {
  radius: number;
  /** A selected card: a little more wash, as its own background has. */
  selected?: boolean;
}) {
  const { colors, glass, scheme } = useTheme();
  const tag = useContext(WallpaperTagContext);
  const { frost } = useWallpaperSettings();
  // Dark cards are a light wash over the frost, like the glass theme's: their
  // own dark colour over it read as a plain dark card, not as frosted glass.
  const tint =
    !glass && scheme === "dark"
      ? selected
        ? DARK_FROST_WASH_SELECTED
        : DARK_FROST_WASH
      : selected
        ? colors.mist
        : colors.paper;
  if (tag == null || !LiquidGlass) return null;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius }, styles.clip]}>
      <LiquidGlass
        targetTag={tag}
        cornerRadius={radius}
        blurRadius={CARD_FROST_DP[frost]}
        refractionHeight={0}
        refractionAmount={0}
        saturation={1.2}
        tintColor={processColor(tint) as number}
        highlightOpacity={0.8}
        highlightEven
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/** True while the wallpaper is on and the cards can frost it. */
export function useWallpaperFrostOn(): boolean {
  return useContext(WallpaperTagContext) != null;
}

const DARK_FROST_WASH = "rgba(255, 255, 255, 0.08)";
const DARK_FROST_WASH_SELECTED = "rgba(255, 255, 255, 0.16)";

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
});
