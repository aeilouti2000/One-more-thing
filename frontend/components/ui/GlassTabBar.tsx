import type { BottomTabBarProps } from "expo-router/js-tabs";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  processColor,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  ZoomIn,
  ZoomOut,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/ui/AppText";
import { GlassFill } from "@/components/ui/BlurBackdrop";
import { spacing, tabBar, withAlpha } from "@/constants/theme";
import { useWideLayout } from "@/hooks/use-wide-layout";
import { useTabBarCenter } from "@/components/ui/TabBarVisibility";
import { useTabGlassTarget } from "@/components/ui/TabBlurTarget";
import { useLiquidGlassSetting } from "@/lib/liquid-glass";
import {
  AnimatedLiquidGlass,
  liquidGlassAvailable,
  useGlassTargetTag,
} from "@/modules/liquid-glass/src";
import { useMotionOff } from "@/providers/MotionProvider";
import { useTheme } from "@/providers/ThemeProvider";

const CONTENT_PAD = 16;
const EDGE_GAP = 4;
const CENTER_PILL_EXTRA = 0;
const MOVE_MS = 250;
const FADE_MS = 220;
// The pill's two ends ride separate springs: whichever end faces the new tab
// follows the fast one and the other follows the slow one, so the pill
// stretches toward its target and then settles.
const LEAD_SPRING = { mass: 1, stiffness: 720, damping: 42 };
const TRAIL_SPRING = { mass: 1, stiffness: 235, damping: 28 };
// Tighter springs while a finger drags the pill, so it keeps up with the hand.
const DRAG_LEAD_SPRING = { mass: 1, stiffness: 900, damping: 46 };
const DRAG_TRAIL_SPRING = { mass: 1, stiffness: 330, damping: 30 };
/** Sideways travel (dp) before a touch on the bar becomes a pill drag. */
const DRAG_START = 8;
/** How much the pill grows while held. */
const HELD_SCALE = 0.08;
const ICON_SPRING = { mass: 1, stiffness: 420, damping: 16 };
const PRESS_SPRING = { mass: 1, stiffness: 600, damping: 30 };

/** Apple's Liquid Glass, iOS 26+ only. Everywhere else the bar stays blurred. */
function hasLiquidGlass() {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
}
const REAL_GLASS = hasLiquidGlass();

// Android 13+ liquid glass. The numbers are in dp and follow the bar this was
// modelled on: a lightly blurred, strongly bent bar, and a pill that is frosted
// at rest and turns into a clear lens while it is held or travelling.
/** Blur of the page behind the bar and behind the resting pill. */
const GLASS_BLUR = 8;
/** How far the bar's edge bending reaches in, and how hard it pulls. */
const BAR_LENS = 24;
/** The same two numbers for the pill at full lens. */
const PILL_LENS_HEIGHT = 10;
const PILL_LENS_AMOUNT = 14;
const PILL_INNER_SHADOW = 8;
/** See-through value of the bar's own colour over the page. */
const BAR_TINT = 0.4;
/** The resting pill's wash, and the faint shade left on the clear lens. */
const PILL_TINT = 0.12;
const PILL_TINT_LIGHT = 0.16;
const LENS_SHADE = 0.03;
/**
 * The glass pill's own motion, after the same bar: it follows on a stiff
 * spring with no bounce, swells a little while it is a lens, and stretches
 * with speed. All of it runs on the UI thread and only moves and scales the
 * pill, so it never waits for JavaScript.
 */
const GLASS_FOLLOW_SPRING = { mass: 1, stiffness: 1000, damping: 63.2 };
const GLASS_SWELL_X_SPRING = { mass: 1, stiffness: 250, damping: 19 };
const GLASS_SWELL_Y_SPRING = { mass: 1, stiffness: 250, damping: 22.1 };
const GLASS_SPEED_SPRING = { mass: 1, stiffness: 300, damping: 17.3 };
/** Size as a lens. The model swells past its bar; this is what fits inside ours. */
const GLASS_LENS_SCALE = 1.1;
/** The pill counts as arrived this close (in tabs) to where it is going. */
const LENS_ARRIVED = 0.08;
/** A touch this short that hardly moved is a tap: the pill leaves at once. */
const TAP_MAX_MS = 450;
const TAP_MAX_MOVE = 12;
/**
 * How long a tapped tab may take to open before the pill goes back by itself.
 * Long, because a busy phone can be slow to answer; a press the screen refuses
 * sends the pill back at once (see the tab's onPress).
 */
const TAP_CONFIRM_MS = 1500;

/** Gap between the middle tabs reserved for the center button. */
export const TAB_BAR_CENTER_GAP = 72;
/**
 * Touch room above the bar for the raised center button and its menu.
 * Android ignores touches outside a parent's bounds, so the bar grows upward
 * (box-none, so empty space still passes touches to the screen).
 */
export const TAB_BAR_CENTER_RISE = 240;

export function GlassTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  hidden,
}: BottomTabBarProps & {
  hidden: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const wide = useWideLayout();
  const { colors, scheme, shadow } = useTheme();
  const center = useTabBarCenter();
  const motionOff = useMotionOff();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const count = state.routes.length;
  const gapAfter = Math.ceil(count / 2) - 1;
  // Pill geometry is computed from these on the UI thread every frame, so it
  // stays glued to its tab while the center gap opens or closes.
  const rowWidth = useSharedValue(0);
  const content = useSharedValue(0);
  const rtl = useSharedValue(0);
  const lead = useSharedValue(state.index);
  const trail = useSharedValue(state.index);
  const gap = useSharedValue(center ? TAB_BAR_CENTER_GAP : 0);
  const held = useSharedValue(0);
  // Tab under the finger while the pill is dragged; the page itself only
  // changes when the finger lifts.
  const hover = useSharedValue(-1);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  // Liquid glass only, from here to the tab widths.
  const glassTag = useGlassTargetTag(useTabGlassTarget());
  const { enabled: liquidEnabled } = useLiquidGlassSetting();
  const liquid = liquidGlassAvailable && liquidEnabled && AnimatedLiquidGlass != null;
  // A phone that can draw liquid glass but has the switch off: the bar keeps
  // the glass bar's layout and pill (drawn flat), so switching it off changes
  // only the effects. Phones without liquid glass (iPhone, web, older
  // Android) keep the plain bar's own pill.
  const flatGlassPill = !liquid && liquidGlassAvailable;
  const glassLayout = liquid || flatGlassPill;
  // A finger resting on the bar, where it came down, and whether it came
  // down recently enough for its lift to count as a tap.
  const pressed = useSharedValue(0);
  const downX = useSharedValue(0);
  const quick = useSharedValue(0);
  // Where the glass pill is and where it is heading, in tabs.
  const spot = useSharedValue(state.index);
  const goal = useSharedValue(state.index);
  // How fast it is being dragged, and its size as a lens.
  const speed = useSharedValue(0);
  const swellX = useSharedValue(1);
  const swellY = useSharedValue(1);
  // 0 frosted, 1 lens. The glass view animates the change itself.
  const lens = useSharedValue(0);
  // The tab that is really open, and a timer that checks a tap was accepted.
  const shown = useSharedValue(state.index);
  const tapCheck = useSharedValue(0);
  const contentWidths = useRef<number[]>([]);
  const tabX = useRef<number[]>([]);

  function saveContent(index: number, width: number) {
    contentWidths.current[index] = width;
    content.set(Math.max(0, ...contentWidths.current.filter(Boolean)));
  }

  function saveTabX(index: number, x: number) {
    tabX.current[index] = x;
    const first = tabX.current[0];
    const last = tabX.current[count - 1];
    if (first != null && last != null) rtl.set(first > last ? 1 : 0);
  }

  const hasCenter = center != null;
  useEffect(() => {
    gap.set(
      withTiming(hasCenter ? TAB_BAR_CENTER_GAP : 0, { duration: MOVE_MS }),
    );
  }, [gap, hasCenter]);

  useEffect(() => {
    lead.set(withSpring(state.index, LEAD_SPRING));
    trail.set(withSpring(state.index, TRAIL_SPRING));
  }, [lead, trail, state.index]);

  useEffect(() => {
    shown.set(state.index);
    goal.set(state.index);
    spot.set(withSpring(state.index, GLASS_FOLLOW_SPRING));
  }, [goal, shown, spot, state.index]);

  // The pill is a lens while a finger is on the bar and while it travels to
  // another tab; it frosts over again once it has arrived.
  useAnimatedReaction(
    () => pressed.value > 0 || Math.abs(spot.value - goal.value) > LENS_ARRIVED,
    (active, previous) => {
      if (active === previous) return;
      lens.set(active ? 1 : 0);
      swellX.set(withSpring(active ? GLASS_LENS_SCALE : 1, GLASS_SWELL_X_SPRING));
      swellY.set(withSpring(active ? GLASS_LENS_SCALE : 1, GLASS_SWELL_Y_SPRING));
    },
  );

  const gapStyle = useAnimatedStyle(() => ({ width: gap.value }));

  /** Tab position (0 = first tab, fractions in between) under bar x. */
  const tabAt = (x: number) => {
    "worklet";
    const width = rowWidth.value;
    if (width <= 0) return 0;
    const tab = (width - gap.value) / count;
    const centerOf = (i: number) =>
      tab * (i + 0.5) + (i > gapAfter ? gap.value : 0);
    const at = rtl.value === 1 ? width - x : x;
    if (at <= centerOf(0)) return 0;
    for (let i = 0; i < count - 1; i++) {
      const from = centerOf(i);
      const to = centerOf(i + 1);
      if (at <= to) return i + (at - from) / (to - from);
    }
    return count - 1;
  };

  // The glass bar lays its tabs out its own way when the center button is
  // shown: the two end tabs keep their full width and the ones between them
  // give up the room. So the pill at either end is the same size, and sits
  // against the bar's edge the same way, on every page. (The old bar squeezes
  // all the tabs alike; see `tabAt` and `indicator`.)
  const endsStayWide = glassLayout && count >= 3;

  /** Left edge of tab i's cell in the glass bar, before mirroring for right-to-left. */
  const glassLeft = (i: number) => {
    "worklet";
    const width = rowWidth.value;
    const room = gap.value;
    if (count < 3) {
      const tab = (width - room) / count;
      return tab * i + (i > gapAfter ? room : 0);
    }
    const full = width / count;
    const inner = Math.max(0, full - room / (count - 2));
    // Cells before i: the first is an end tab, the rest are inner ones.
    const before = i === 0 ? 0 : full + inner * (i - 1);
    return before + (i > gapAfter ? room : 0);
  };

  /** Width of tab i's cell in the glass bar. */
  const glassWidth = (i: number) => {
    "worklet";
    const width = rowWidth.value;
    const room = gap.value;
    if (count < 3) return (width - room) / count;
    const full = width / count;
    return i === 0 || i === count - 1
      ? full
      : Math.max(0, full - room / (count - 2));
  };

  /** Like `tabAt`, for the glass bar's cells. */
  const glassAt = (x: number) => {
    "worklet";
    const width = rowWidth.value;
    if (width <= 0) return 0;
    const centerOf = (i: number) => glassLeft(i) + glassWidth(i) / 2;
    const at = rtl.value === 1 ? width - x : x;
    if (at <= centerOf(0)) return 0;
    for (let i = 0; i < count - 1; i++) {
      const from = centerOf(i);
      const to = centerOf(i + 1);
      if (at <= to) return i + (at - from) / (to - from);
    }
    return count - 1;
  };

  /** The tab whose cell holds bar x, or -1 in the room kept for the center button. */
  const cellAt = (x: number) => {
    "worklet";
    const width = rowWidth.value;
    if (width <= 0) return -1;
    const at = rtl.value === 1 ? width - x : x;
    for (let i = 0; i < count; i++) {
      const left = glassLeft(i);
      if (at >= left && at <= left + glassWidth(i)) return i;
    }
    return -1;
  };

  function showHover(index: number) {
    setHoverIndex(index);
    void Haptics.selectionAsync();
  }

  function dropOn(index: number) {
    setHoverIndex(null);
    const route = state.routes[index];
    if (!route) return;
    const focused = state.index === index;
    const event = emitter.emit({
      type: "tabPress",
      target: route.key,
      canPreventDefault: true,
    });
    if (!focused && !event.defaultPrevented) {
      navigateToTab(route.key);
    } else if (!focused) {
      // The screen refused the switch, so the pill goes back home.
      lead.set(withSpring(state.index, LEAD_SPRING));
      trail.set(withSpring(state.index, TRAIL_SPRING));
      goal.set(state.index);
      spot.set(withSpring(state.index, GLASS_FOLLOW_SPRING));
    }
  }

  // Slide a finger along the bar and the pill follows it; let go and the app
  // opens whichever tab the pill is over. A plain tap never gets this far.
  const drag = Gesture.Pan()
    .activeOffsetX([-DRAG_START, DRAG_START])
    .failOffsetY([-24, 24])
    .onBegin((event) => {
      pressed.set(1);
      downX.set(event.x);
      // 1 for a short while after the finger lands, then 0.
      quick.set(1);
      quick.set(withDelay(TAP_MAX_MS, withTiming(0, { duration: 0 })));
    })
    .onStart((event) => {
      held.set(withSpring(1, PRESS_SPRING));
      const at = glassLayout ? glassAt(event.x) : tabAt(event.x);
      hover.set(Math.round(at));
      lead.set(withSpring(at, DRAG_LEAD_SPRING));
      trail.set(withSpring(at, DRAG_TRAIL_SPRING));
      spot.set(withSpring(at, GLASS_FOLLOW_SPRING));
      runOnJS(setHoverIndex)(Math.round(at));
    })
    .onUpdate((event) => {
      const at = glassLayout ? glassAt(event.x) : tabAt(event.x);
      lead.set(withSpring(at, DRAG_LEAD_SPRING));
      trail.set(withSpring(at, DRAG_TRAIL_SPRING));
      spot.set(withSpring(at, GLASS_FOLLOW_SPRING));
      // Finger speed as a share of the whole bar per second, as the model measures it.
      const tab = rowWidth.value / count;
      if (tab > 0) {
        speed.set(
          withSpring(
            event.velocityX / tab / Math.max(1, count - 1) / 10,
            GLASS_SPEED_SPRING,
          ),
        );
      }
      const over = Math.round(at);
      if (over !== hover.value) {
        hover.set(over);
        runOnJS(showHover)(over);
      }
    })
    .onFinalize((event, success) => {
      pressed.set(0);
      speed.set(withSpring(0, GLASS_SPEED_SPRING));
      if (hover.value < 0) {
        // No drag began. If it was a tap on a tab, the glass pill leaves for
        // that tab now, without waiting for the press to reach JavaScript.
        const still =
          Math.abs(event.translationX) < TAP_MAX_MOVE &&
          Math.abs(event.translationY) < TAP_MAX_MOVE;
        const cell = quick.value === 1 && still ? cellAt(downX.value) : -1;
        if (cell >= 0 && cell !== goal.value) {
          goal.set(cell);
          spot.set(withSpring(cell, GLASS_FOLLOW_SPRING));
          // If that tab never opens (the press was not accepted), go back.
          tapCheck.set(0);
          tapCheck.set(
            withDelay(
              TAP_CONFIRM_MS,
              withTiming(1, { duration: 0 }, (finished) => {
                if (finished && goal.value !== shown.value) {
                  goal.set(shown.value);
                  spot.set(withSpring(shown.value, GLASS_FOLLOW_SPRING));
                }
              }),
            ),
          );
        }
        return;
      }
      held.set(withSpring(0, PRESS_SPRING));
      const target = success ? hover.value : state.index;
      hover.set(-1);
      lead.set(withSpring(target, LEAD_SPRING));
      trail.set(withSpring(target, TRAIL_SPRING));
      goal.set(target);
      spot.set(withSpring(target, GLASS_FOLLOW_SPRING));
      if (success) runOnJS(dropOn)(target);
      else runOnJS(setHoverIndex)(null);
    });

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const indicator = useAnimatedStyle(() => {
    const width = rowWidth.value;
    if (width <= 0 || content.value <= 0) return { opacity: 0 };
    const tab = (width - gap.value) / count;
    const centerOf = (i: number) =>
      tab * (i + 0.5) + (i > gapAfter ? gap.value : 0);
    // 0 normally, 1 while the center "+" is shown (animates with the gap).
    const centered = gap.value / TAB_BAR_CENTER_GAP;
    // With the center "+" the tabs get narrow and the edge tabs would shrink
    // the pill, so it grows wider and slides inward instead of squashing.
    const extra = CENTER_PILL_EXTRA * centered;
    /** Left and right edge of a resting pill at tab position `at`. */
    const edges = (at: number) => {
      const p = Math.min(count - 1, Math.max(0, at));
      const from = Math.floor(p);
      const to = Math.min(count - 1, Math.ceil(p));
      let middle =
        centerOf(from) + (centerOf(to) - centerOf(from)) * (p - from);
      if (rtl.value === 1) middle = width - middle;
      const room = Math.min(middle - EDGE_GAP, width - EDGE_GAP - middle);
      const pill = Math.max(
        0,
        Math.min(
          content.value + CONTENT_PAD * 2 + extra,
          tab + extra,
          room * 2 + (tab + extra) * centered,
        ),
      );
      const left = Math.min(
        Math.max(middle - pill / 2, EDGE_GAP),
        width - EDGE_GAP - pill,
      );
      return [left, left + pill];
    };
    const fast = edges(lead.value);
    const slow = edges(trail.value);
    const left = Math.min(fast[0], slow[0]);
    const pill = Math.max(fast[1], slow[1]) - left;
    return {
      opacity: 1,
      width: pill,
      // The pill rests centred in the bar and is moved with a transform.
      // A `left` offset gets mirrored by the system on right-to-left phones,
      // which sent the pill to the opposite tab.
      transform: [
        { translateX: left + pill / 2 - width / 2 },
        { scale: 1 + HELD_SCALE * held.value },
      ],
    };
  });

  // The glass pill: as wide as a full tab on every page, moved and scaled only
  // (never resized while it travels), so each frame is cheap.
  const glassPill = useAnimatedStyle(() => {
    const width = rowWidth.value;
    if (width <= 0) return { opacity: 0 };
    const pill = Math.max(0, width / count - EDGE_GAP * 2);
    const centerOf = (i: number) => glassLeft(i) + glassWidth(i) / 2;
    const at = Math.min(count - 1, Math.max(0, spot.value));
    const from = Math.floor(at);
    const to = Math.min(count - 1, Math.ceil(at));
    let middle = centerOf(from) + (centerOf(to) - centerOf(from)) * (at - from);
    if (rtl.value === 1) middle = width - middle;
    // Faster is longer and flatter, like a drop being pulled.
    const pull = Math.abs(speed.value);
    // The flat pill is no lens: it neither swells nor stretches.
    const scaleX = flatGlassPill ? 1 : swellX.value / (1 - Math.min(0.2, pull * 0.75));
    const scaleY = flatGlassPill ? 1 : swellY.value * (1 - Math.min(0.2, pull * 0.25));
    // Whatever its size, the pill stays inside the bar.
    const half = (pill * scaleX) / 2;
    const room = EDGE_GAP / 2;
    middle = Math.min(width - room - half, Math.max(room + half, middle));
    return {
      opacity: 1,
      width: pill,
      transform: [{ translateX: middle - width / 2 }, { scaleX }, { scaleY }],
    };
  });

  // Only says which look to show; the glass view animates between them itself.
  const pillGlass = useAnimatedProps(() => ({ morph: lens.value }));

  if (hidden || keyboardOpen) return null;

  const dark = scheme === "dark";
  const pillFill = dark
    ? withAlpha(colors.white, 0.0)
    : withAlpha(colors.accentText, 0.14);
  const pillTint = withAlpha(colors.accentText, dark ? 0.1 : 0.1);
  const pillBorder = withAlpha(colors.accentText, dark ? 0.55 : 0.38);
  const pillSheen = dark
    ? ([withAlpha(colors.white, 0.2), withAlpha(colors.white, 0)] as const)
    : ([withAlpha(colors.white, 0.65), withAlpha(colors.white, 0.05)] as const);

  // The flat glass pill: the glass pill's wash, and on light themes a fine
  // light edge in place of its rim.
  const pillFlat = dark
    ? withAlpha(colors.white, PILL_TINT)
    : withAlpha(colors.accentText, PILL_TINT_LIGHT);
  const pillEdge = dark ? "transparent" : withAlpha(colors.white, 0.7);

  const barTint = processColor(
    withAlpha(dark ? colors.deep : colors.mist, BAR_TINT),
  ) as number;
  // The resting pill's wash: white on dark, the theme colour on light (plain
  // black there turns the pill grey).
  const pillWash = processColor(
    dark
      ? withAlpha(colors.white, PILL_TINT)
      : withAlpha(colors.accentText, PILL_TINT_LIGHT),
  ) as number;

  const sideInset = spacing.xl;
  const shellWidth = wide
    ? Math.min(tabBar.maxWidth, Math.max(0, windowWidth - sideInset * 2))
    : undefined;

  const shellSize = shellWidth != null ? { width: shellWidth } : null;
  const shellContent = (
    <>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.track]}
      >
        {liquid && AnimatedLiquidGlass ? (
          <Animated.View style={[styles.pillLiquid, glassPill]}>
            {/* Frosted at rest; a clear lens with a lit rim while pressed. On a
                light theme the frosted pill hardly stands out from the bar, so
                there it wears the lens's rim and shadows at rest too. */}
            <AnimatedLiquidGlass
              targetTag={glassTag}
              cornerRadius={tabBar.radius - EDGE_GAP}
              dispersion={1}
              tintColor={pillWash}
              blurRadius={GLASS_BLUR}
              refractionHeight={dark ? 0 : PILL_LENS_HEIGHT}
              refractionAmount={dark ? 0 : PILL_LENS_AMOUNT}
              highlightOpacity={dark ? 0 : 1}
              // Light themes: the same border all the way round, at rest and moving.
              highlightEven={!dark}
              shadowOpacity={dark ? 0 : 1}
              innerShadowRadius={dark ? 0 : PILL_INNER_SHADOW}
              innerShadowOpacity={dark ? 0 : 1}
              pressedBlurRadius={0}
              pressedRefractionHeight={PILL_LENS_HEIGHT}
              pressedRefractionAmount={PILL_LENS_AMOUNT}
              pressedTintOpacity={0}
              pressedShadeOpacity={LENS_SHADE}
              pressedHighlightOpacity={1}
              pressedShadowOpacity={1}
              pressedInnerShadowRadius={PILL_INNER_SHADOW}
              pressedInnerShadowOpacity={1}
              morphAnimated={!motionOff}
              animatedProps={pillGlass}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        ) : flatGlassPill ? (
          // The glass pill's size, place and motion, with its resting wash
          // drawn flat (there is no page behind it to frost).
          <Animated.View
            style={[
              styles.pill,
              { backgroundColor: pillFlat, borderColor: pillEdge },
              glassPill,
            ]}
          />
        ) : (
          <Animated.View
            style={[
              styles.pill,
              {
                backgroundColor: pillFill,
                borderColor: pillBorder,
              },
              indicator,
            ]}
          >
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: pillTint }]}
            />
            <LinearGradient
              colors={[...pillSheen]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
      </View>
      <View
        accessibilityRole="tablist"
        collapsable={false}
        onLayout={(event) => {
          const width = event.nativeEvent.layout.width;
          if (width > 0) rowWidth.set(width);
        }}
        style={[StyleSheet.absoluteFill, styles.row]}
      >
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const label =
            typeof options.tabBarLabel === "string"
              ? options.tabBarLabel
              : (options.title ?? route.name);

          const tab = (
            <TabItem
              key={route.key}
              focused={focused}
              highlighted={(hoverIndex ?? state.index) === index}
              label={label}
              icon={options.tabBarIcon}
              activeColor={colors.accentText}
              idleColor={colors.muted}
              onPress={() => {
                const event = emitter.emit({
                  type: "tabPress",
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) {
                  navigateToTab(route.key);
                } else if (!focused) {
                  // Refused: the glass pill already left on the tap, so call it back.
                  goal.set(state.index);
                  spot.set(withSpring(state.index, GLASS_FOLLOW_SPRING));
                }
              }}
              onLongPress={() => {
                emitter.emit({ type: "tabLongPress", target: route.key });
              }}
              onTabX={(x) => saveTabX(index, x)}
              onContentWidth={(width) => saveContent(index, width)}
              cellStyle={
                endsStayWide
                  ? [
                      styles.tabCell,
                      {
                        flexBasis: `${100 / count}%`,
                        // Only the tabs between the two ends make room.
                        flexShrink: index === 0 || index === count - 1 ? 0 : 1,
                      },
                    ]
                  : undefined
              }
            />
          );
          // Middle gap for the raised center button; animates open/closed.
          if (index === gapAfter) {
            return [tab, <Animated.View key="center-gap" style={gapStyle} />];
          }
          return tab;
        })}
      </View>
    </>
  );

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.position,
        wide ? styles.positionWide : styles.positionPhone,
        { paddingTop: TAB_BAR_CENTER_RISE },
        {
          bottom: Math.max(insets.bottom, spacing.md) + spacing.sm,
          shadowColor: shadow.color,
          shadowOffset: shadow.offset,
          shadowOpacity: dark ? 0.42 : 0.16,
          shadowRadius: 24,
          elevation: shadow.elevation,
        },
      ]}
    >
      <GestureDetector gesture={drag}>
        {REAL_GLASS ? (
          <GlassView
            glassEffectStyle="regular"
            colorScheme={dark ? "dark" : "light"}
            style={[styles.shell, styles.shellGlass, shellSize]}
          >
            {shellContent}
          </GlassView>
        ) : liquid && AnimatedLiquidGlass ? (
          <View
            collapsable={false}
            style={[styles.shell, styles.shellGlass, shellSize]}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <AnimatedLiquidGlass
                targetTag={glassTag}
                cornerRadius={tabBar.radius}
                blurRadius={GLASS_BLUR}
                refractionHeight={BAR_LENS}
                refractionAmount={BAR_LENS}
                tintColor={barTint}
                highlightOpacity={1}
                highlightEven
                style={StyleSheet.absoluteFill}
              />
            </View>
            {shellContent}
          </View>
        ) : (
          <View
            collapsable={false}
            style={[
              styles.shell,
              shellSize,
              {
                borderColor: withAlpha(
                  dark ? colors.muted : colors.accentText,
                  0.34,
                ),
                backgroundColor: withAlpha(
                  dark ? colors.deep : colors.mist,
                  dark ? 0.55 : 0.72,
                ),
              },
            ]}
          >
            <GlassFill soft screenBlur />
            {shellContent}
          </View>
        )}
      </GestureDetector>
      {/* Always mounted so the button's exit animation can play. */}
      <View pointerEvents="box-none" style={styles.center}>
        {center ? (
          <Animated.View
            pointerEvents="box-none"
            entering={motionOff ? undefined : ZoomIn.duration(MOVE_MS)}
            exiting={motionOff ? undefined : ZoomOut.duration(180)}
          >
            {center}
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

type TabItemProps = {
  focused: boolean;
  /** Drawn as selected: the open tab, or the one under a dragged pill. */
  highlighted: boolean;
  label: string;
  icon?: (props: {
    focused: boolean;
    color: string;
    size: number;
  }) => ReactNode;
  activeColor: string;
  idleColor: string;
  onPress: () => void;
  onLongPress: () => void;
  onTabX: (x: number) => void;
  onContentWidth: (width: number) => void;
  /** The tab's place in the row when it is not the usual equal share. */
  cellStyle?: StyleProp<ViewStyle>;
};

/**
 * One tab. The idle and selected looks are stacked and cross-faded, so the
 * colour and the outline/filled icon change smoothly instead of snapping.
 */
function TabItem({
  focused,
  highlighted,
  label,
  icon,
  activeColor,
  idleColor,
  onPress,
  onLongPress,
  onTabX,
  onContentWidth,
  cellStyle,
}: TabItemProps) {
  const active = useSharedValue(highlighted ? 1 : 0);
  const pop = useSharedValue(highlighted ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    active.set(withTiming(highlighted ? 1 : 0, { duration: FADE_MS }));
    pop.set(withSpring(highlighted ? 1 : 0, ICON_SPRING));
  }, [active, pop, highlighted]);

  const idleStyle = useAnimatedStyle(() => ({ opacity: 1 - active.value }));
  const activeStyle = useAnimatedStyle(() => ({ opacity: active.value }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -pop.value },
      { scale: (1 + 0.12 * pop.value) * (1 - 0.12 * pressed.value) },
    ],
  }));

  const face = (selected: boolean) => {
    const color = selected ? activeColor : idleColor;
    return (
      <>
        <Animated.View style={iconStyle}>
          {icon?.({ focused: selected, color, size: 22 })}
        </Animated.View>
        <AppText
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={{
            color,
            fontSize: tabBar.labelSize,
            fontWeight: "600",
            textAlign: "center",
          }}
        >
          {label}
        </AppText>
      </>
    );
  };

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => pressed.set(withSpring(1, PRESS_SPRING))}
      onPressOut={() => pressed.set(withSpring(0, PRESS_SPRING))}
      onLayout={(event) => {
        const { x, width } = event.nativeEvent.layout;
        if (width > 0) onTabX(x);
      }}
      style={cellStyle ?? styles.tab}
    >
      <View
        onLayout={(event) => {
          const { width } = event.nativeEvent.layout;
          if (width > 0) onContentWidth(width);
        }}
      >
        <Animated.View style={[styles.label, idleStyle]}>
          {face(false)}
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, styles.label, activeStyle]}
        >
          {face(true)}
        </Animated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  position: {
    position: "absolute",
    zIndex: 20,
  },
  positionPhone: {
    left: spacing.xl,
    right: spacing.xl,
  },
  center: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  positionWide: {
    left: 0,
    right: 0,
    alignItems: "center",
  },
  shell: {
    height: tabBar.height,
    borderRadius: tabBar.radius,
    borderWidth: tabBar.borderWidth,
    overflow: "hidden",
  },
  shellGlass: {
    borderWidth: 0,
  },
  row: {
    flexDirection: "row",
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // A tab with its width set by the row (see `endsStayWide`).
  tabCell: {
    flexGrow: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  track: {
    alignItems: "center",
    paddingVertical: EDGE_GAP,
  },
  pill: {
    flex: 1,
    borderRadius: tabBar.radius - EDGE_GAP,
    borderWidth: 0.5,
    overflow: "hidden",
  },
  // The glass pill clips and outlines itself, and its shadow needs room.
  pillLiquid: {
    flex: 1,
  },
});
