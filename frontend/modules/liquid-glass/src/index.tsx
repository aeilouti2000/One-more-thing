import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useState, type ComponentType, type Ref, type RefObject } from "react";
import { Platform, findNodeHandle, type ViewProps } from "react-native";
import Animated from "react-native-reanimated";
import type { ViewHandle } from "@/lib/native-refs";

type LiquidGlassNative = {
  /** Android 13 or newer, and not a low-memory phone. */
  supported?: boolean;
};

// Missing on web, iOS and APKs built before this module existed.
const native: LiquidGlassNative | null =
  Platform.OS === "android"
    ? requireOptionalNativeModule<LiquidGlassNative>("LiquidGlass")
    : null;

/**
 * This phone can draw glass that bends the page behind it. False on iOS (which
 * has Apple's own), on Android 12 and older, on low-memory phones and on an
 * APK built before this existed: callers keep their blur there.
 */
export const liquidGlassAvailable = native?.supported === true;

/** The values that can differ between a surface's resting and pressed look. */
type GlassLook = {
  /** How much the page behind is blurred, in dp. */
  blurRadius?: number;
  /** How far in from the edge the bending reaches, in dp. 0 turns the lens off. */
  refractionHeight?: number;
  /** How far the picture is pulled at the very edge, in dp. */
  refractionAmount?: number;
  /** Multiplies the tint's own see-through value, 0 to 1. */
  tintOpacity?: number;
  /** A black layer over the tint, 0 to 1. */
  shadeOpacity?: number;
  /** The thin light on the rim, 0 to 1. */
  highlightOpacity?: number;
  /** The soft shadow around the surface, 0 to 1. */
  shadowOpacity?: number;
  /** Blur of the shadow just inside the top edge, in dp. */
  innerShadowRadius?: number;
  innerShadowOpacity?: number;
};

export type LiquidGlassProps = ViewProps &
  GlassLook & {
    /** The page shown through the glass: the native tag of a LiquidGlassTarget. */
    targetTag?: number | null;
    /**
     * Shown instead when this surface sits inside `targetTag`'s page (a
     * button that is part of the page): another target, such as one holding
     * only the page's background.
     */
    fallbackTargetTag?: number | null;
    /** While showing the fallback page: the dark layer to use instead of `shadeOpacity`. */
    fallbackShadeOpacity?: number;
    /** While showing the fallback page: a colour laid over the tint (from `processColor`). */
    fallbackTintColor?: number;
    /** Corner radius in dp. Half the height or more makes a capsule. */
    cornerRadius?: number;
    /** Colour strength of the page behind. 1 leaves it alone; the default is 1.5. */
    saturation?: number;
    /** The rainbow fringe at the rim, 0 to 1. */
    dispersion?: number;
    /** Colour laid over the page behind (from `processColor`). */
    tintColor?: number;
    /**
     * True: the tint colours the page behind like coloured glass (over white
     * it is the tint's own colour, dark things come out darker) instead of
     * covering it.
     */
    tintMultiply?: boolean;

    // The pressed look. A value left out stays as it is at rest.
    pressedBlurRadius?: number;
    pressedRefractionHeight?: number;
    pressedRefractionAmount?: number;
    pressedTintOpacity?: number;
    pressedShadeOpacity?: number;
    pressedHighlightOpacity?: number;
    pressedShadowOpacity?: number;
    pressedInnerShadowRadius?: number;
    pressedInnerShadowOpacity?: number;
    /**
     * Which look to show: 0 resting, 1 pressed. The view animates the change
     * itself on the UI thread, so set it once per change, not every frame.
     */
    morph?: number;
    /** False makes that change instant. */
    morphAnimated?: boolean;

    /**
     * True: the rim light is equally bright all the way round, an even
     * border. False (the default): it comes from one side, so it fades out on
     * the two corners facing away.
     */
    highlightEven?: boolean;
    /** How wide the rim light is, in dp (default 0.5). */
    highlightWidth?: number;
    ref?: Ref<ViewHandle>;
  };

type TargetProps = ViewProps & {
  /**
   * A page that stays put and rarely changes (the wallpaper). Glass that
   * blurs it shares one blurred copy, made again only when it changes.
   */
  still?: boolean;
  ref?: Ref<ViewHandle>;
};

const NativeGlass: ComponentType<LiquidGlassProps> | null = liquidGlassAvailable
  ? requireNativeView<LiquidGlassProps>("LiquidGlass", "LiquidGlassView")
  : null;

const NativeTarget: ComponentType<TargetProps> | null = liquidGlassAvailable
  ? requireNativeView<TargetProps>("LiquidGlass", "LiquidGlassTargetView")
  : null;

/**
 * A glass surface with fixed values. Null where `liquidGlassAvailable` is
 * false. It must never be rendered inside the target it shows.
 */
export const LiquidGlass = NativeGlass;

/**
 * A glass surface whose numbers can be driven by Reanimated (`animatedProps`).
 * Null where `liquidGlassAvailable` is false. It must never be rendered inside
 * the target it shows.
 */
export const AnimatedLiquidGlass = NativeGlass
  ? Animated.createAnimatedComponent(NativeGlass)
  : null;

/**
 * Wraps the page that glass surfaces show through. Where glass is not
 * available it renders its children and nothing else.
 */
export function LiquidGlassTarget({ children, ...props }: TargetProps) {
  if (!NativeTarget) return children;
  return (
    <NativeTarget collapsable={false} {...props}>
      {children}
    </NativeTarget>
  );
}

/** The native tag of a mounted LiquidGlassTarget, for `targetTag`. Null until it is on screen. */
export function useGlassTargetTag(target: RefObject<ViewHandle | null> | null): number | null {
  const [tag, setTag] = useState<number | null>(null);

  useEffect(() => {
    const node = target?.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads a native handle once the view is mounted
    setTag(node ? (findNodeHandle(node) ?? null) : null);
  }, [target]);

  return tag;
}
