import { StyleSheet, View, processColor } from "react-native";
import { useBackdropGlassTag, useTabGlassTag } from "@/components/ui/TabBlurTarget";
import { bandGlassOver, bandTintOver, withAlpha } from "@/constants/theme";
import { useLiquidGlassSetting } from "@/lib/liquid-glass";
import { LiquidGlass, liquidGlassAvailable } from "@/modules/liquid-glass/src";
import { useTheme } from "@/providers/ThemeProvider";

/**
 * Liquid glass in the glass theme (Android 13+).
 *
 * Two looks that show the live page behind them:
 *  - LiquidPanel: frosted glass for surfaces that hold text (bars, sheets,
 *    menus, the pinned page header). Blurred enough to read on, bent at the
 *    edge, an even light rim.
 *  - GlassLens: the nav bar pill's look while it moves, for a control or the
 *    selected row on such a surface. Nearly clear, bent and fringed at the
 *    edge, lit from one side.
 * Those two must float over the page (a bar, a sheet, a menu); inside the page
 * they draw plain.
 *
 * And one for a control that is part of the page:
 *  - GlassRim: only the lens's edge, the rim light and the shadow inside it,
 *    over the control's own background.
 *
 * All three render nothing unless `useGlassThemeLiquid()` is true, so callers
 * keep their own background as the look everywhere else.
 */

/** The phone can draw liquid glass and the switch is on, whatever the theme. */
export function useLiquidGlassOn(): boolean {
  const { enabled } = useLiquidGlassSetting();
  return liquidGlassAvailable && enabled;
}

/** The glass theme is on, the phone can draw liquid glass, and the switch is on. */
export function useGlassThemeLiquid(): boolean {
  const { glass } = useTheme();
  const on = useLiquidGlassOn();
  return glass && on;
}

// Numbers are in dp. Bars follow the nav bar; sheets are blurred more and
// tinted more, because they carry forms and lists that must stay readable.
const BAR = { blur: 8, lensHeight: 16, lensAmount: 20, tint: 0.4 };
const SHEET = { blur: 18, lensHeight: 20, lensAmount: 24, tint: 0.5 };
// The lens: a little blur and shade keep a label readable over whatever is
// behind; the rest is the moving pill.
const LENS = {
  blur: 5,
  lensHeight: 8,
  lensAmount: 12,
  shade: 0.36,
  /** The shade of a lens that is part of the page (see GlassLens). */
  pageShade: 0.06,
  innerShadow: 6,
  shadow: 0.6,
};

type PanelEdge = "top" | "bottom" | "left" | "right";

/**
 * Frosted glass filling its parent. `flush` names the edges that meet the
 * screen edge: such an edge is no glass edge, so it has no round corners, no
 * rim light and no bending (the bottom of a bottom sheet, the top of a panel
 * that drops from the top). Put it first inside the surface.
 */
export function LiquidPanel({
  kind,
  radius = 999,
  flush,
}: {
  kind: "bar" | "sheet";
  radius?: number;
  flush?: PanelEdge | readonly PanelEdge[];
}) {
  const { colors } = useTheme();
  const tag = useTabGlassTag();
  if (!LiquidGlass) return null;
  const look = kind === "sheet" ? SHEET : BAR;
  const flushEdges: readonly PanelEdge[] =
    flush === undefined ? [] : typeof flush === "string" ? [flush] : flush;
  // Far enough past a flush edge that its corners, rim and bending are out of sight.
  const reach = -Math.max(radius, look.lensHeight);
  const tint = processColor(
    withAlpha(kind === "sheet" ? colors.overlay : colors.deep, look.tint),
  ) as number;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      <LiquidGlass
        targetTag={tag}
        cornerRadius={radius}
        blurRadius={look.blur}
        refractionHeight={look.lensHeight}
        refractionAmount={look.lensAmount}
        tintColor={tint}
        highlightOpacity={1}
        highlightEven
        // The glass reaches past its flush edges; the wrapper cuts it off there.
        style={[
          styles.fill,
          flushEdges.includes("top") ? { top: reach } : null,
          flushEdges.includes("bottom") ? { bottom: reach } : null,
          flushEdges.includes("left") ? { left: reach } : null,
          flushEdges.includes("right") ? { right: reach } : null,
        ]}
      />
    </View>
  );
}

/**
 * How much of its band's colour the dark theme's header pane keeps. The rest
 * is the page behind it, blurred.
 */
const DARK_HEADER_OPACITY = 0.55;

/**
 * The pane behind the pinned page header (see PinnedHeader), on phones with
 * liquid glass, in every theme: frosted glass right across the screen. Only
 * its bottom is a glass edge, which bends the page a little and has no light
 * line on it. Put it first inside the header's holder.
 *
 * What colours it depends on the theme:
 *  - glass: the bar's own tint;
 *  - dark: the header band's colour, see-through;
 *  - light: coloured glass in the band's colour. Over the plain page it is
 *    exactly that colour, and what scrolls behind shows as darker shapes. A
 *    see-through cover would turn a bright band pale instead.
 */
export function HeaderPane() {
  const { colors, glass, scheme } = useTheme();
  const tag = useTabGlassTag();
  if (!LiquidGlass) return null;
  const coloured = !glass && scheme !== "dark";
  const tint = glass
    ? withAlpha(colors.deep, BAR.tint)
    : coloured
      ? bandGlassOver(colors.accent, colors.ice)
      : bandTintOver(colors.deep, colors.ice, DARK_HEADER_OPACITY);
  // Past the top and the sides, so only the bottom edge is in sight.
  const reach = -BAR.lensHeight;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      <LiquidGlass
        targetTag={tag}
        cornerRadius={0}
        blurRadius={BAR.blur}
        refractionHeight={BAR.lensHeight}
        refractionAmount={BAR.lensAmount}
        // Coloured glass takes the page's colours as they are: made stronger
        // first, the band would come out off its colour.
        saturation={coloured ? 1 : 1.5}
        tintColor={processColor(tint) as number}
        tintMultiply={coloured}
        style={[styles.fill, { top: reach, left: reach, right: reach }]}
      />
    </View>
  );
}

/**
 * What a lens button is:
 *  - clear: soft, outlined and icon buttons;
 *  - accent: the main action, glass with the theme colour in it (like the
 *    nav bar's + button);
 *  - danger: a delete-type action, glass with red in it.
 */
export type LensTone = "clear" | "accent" | "danger";

/**
 * How much of the theme colour an accent lens has: more than the + button's
 * (which stands out by its size and place), so a main action still stands out
 * from the clear lenses around it.
 */
const ACCENT_LENS_TINT = 0.45;
const DANGER_LENS_TINT = "rgba(240, 113, 120, 0.24)";

/**
 * The lens look behind a control. Put it first inside the control; the
 * control's own background stays as the look where there is no liquid glass.
 * `tone` gives it the theme colour or red; `tint` is any other colour laid
 * over the lens (a selected or warning state). `evenRim` makes the rim light
 * the same all the way round, instead of lit from one side.
 *
 * On a sheet, a menu, a dock or the page header it shows the page behind. A
 * control that is part of the page shows the page's background instead (the
 * page cannot be drawn inside itself).
 */
export function GlassLens({
  radius = 999,
  tone = "clear",
  tint,
  evenRim = false,
}: {
  radius?: number;
  tone?: LensTone;
  tint?: string;
  evenRim?: boolean;
}) {
  const liquid = useGlassThemeLiquid();
  const { colors } = useTheme();
  const tag = useTabGlassTag();
  const backdropTag = useBackdropGlassTag();
  if (!liquid || !LiquidGlass) return null;
  const color =
    tint ??
    (tone === "accent"
      ? withAlpha(colors.accent, ACCENT_LENS_TINT)
      : tone === "danger"
        ? DANGER_LENS_TINT
        : undefined);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LiquidGlass
        targetTag={tag}
        fallbackTargetTag={backdropTag}
        // A control that is part of the page shows only the page's background:
        // the card it sits on is added back as a light wash, and it is shaded
        // much less, or it would read as a dark hole in the card.
        fallbackShadeOpacity={LENS.pageShade}
        fallbackTintColor={processColor(colors.paper) as number}
        cornerRadius={radius}
        blurRadius={LENS.blur}
        refractionHeight={LENS.lensHeight}
        refractionAmount={LENS.lensAmount}
        dispersion={1}
        tintColor={color ? (processColor(color) as number) : undefined}
        shadeOpacity={LENS.shade}
        highlightOpacity={1}
        highlightEven={evenRim}
        shadowOpacity={LENS.shadow}
        innerShadowRadius={LENS.innerShadow}
        innerShadowOpacity={1}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/**
 * The lens's edge on a control that is part of the page: an even rim light
 * and a shadow just inside the top edge. Such a control cannot show the page
 * through itself (it is in it), so its own background stays. Put it first
 * inside the control.
 */
export function GlassRim({
  radius = 999,
  thin = false,
}: {
  radius?: number;
  /** A hairline rim for the square icon tiles (see ICON_TILE). */
  thin?: boolean;
}) {
  const liquid = useGlassThemeLiquid();
  if (!liquid || !LiquidGlass) return null;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LiquidGlass
        cornerRadius={radius}
        highlightOpacity={thin ? ICON_TILE.rimOpacity : 1}
        highlightEven
        highlightWidth={thin ? ICON_TILE.rimWidth : undefined}
        innerShadowRadius={thin ? 0 : LENS.innerShadow}
        innerShadowOpacity={thin ? 0 : 1}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/**
 * Icon tiles get a hairline: the rim light 1px wide (0.5dp is 2px on most
 * phones) and softer, and no shadow band inside the top edge, which on a
 * small tile read as part of a thick border.
 */
const ICON_TILE = { rimWidth: 0.2, rimOpacity: 0.55 };

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  fill: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 },
});
