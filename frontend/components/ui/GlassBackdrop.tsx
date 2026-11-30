import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { glassBackdropStyle } from "@/constants/theme";
import type { ViewHandle } from "@/lib/native-refs";
import {
  LiquidGlassTarget,
  liquidGlassAvailable,
  useGlassTargetTag,
} from "@/modules/liquid-glass/src";
import { useTheme } from "@/providers/ThemeProvider";

/**
 * The glass theme's page background: the theme colour at the top of the page,
 * fading to near black at the bottom. Put it first inside a page's root so
 * everything else draws over it. Renders nothing in the light and dark themes.
 *
 * Every page paints its own: pages in a stack sit on top of each other, so
 * one shared background behind see-through pages would show the page below.
 * The fade only runs top to bottom, so two pages side by side (the unfolded
 * layout) still read as one background.
 *
 * With `onGlassTag` it is also a glass target on phones that can draw liquid
 * glass, and reports its tag: glass buttons that are part of the page show
 * this background through themselves (see BackdropGlassScope).
 */
export function GlassBackdrop({ onGlassTag }: { onGlassTag?: (tag: number | null) => void }) {
  const { accent, glass } = useTheme();
  const target = useRef<ViewHandle>(null);
  const asTarget = glass && liquidGlassAvailable && onGlassTag !== undefined;
  const tag = useGlassTargetTag(asTarget ? target : null);

  useEffect(() => {
    onGlassTag?.(asTarget ? tag : null);
  }, [asTarget, onGlassTag, tag]);

  if (!glass) return null;
  const fade = (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, glassBackdropStyle(accent)]} />
  );
  if (!asTarget) return fade;
  return (
    <LiquidGlassTarget ref={target} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {fade}
    </LiquidGlassTarget>
  );
}
