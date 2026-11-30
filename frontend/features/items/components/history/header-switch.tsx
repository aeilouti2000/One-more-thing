import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, processColor, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { AppText } from "@/components/ui/AppText";
import { useLiquidGlassOn } from "@/components/ui/LiquidSurfaces";
import { usePinnedHeaderMode } from "@/components/ui/PinnedHeader";
import { useTabGlassTag } from "@/components/ui/TabBlurTarget";
import {
  bandGlassOver,
  headerActionStyle,
  hexToHsl,
  hslToHex,
  withAlpha,
} from "@/constants/theme";
import {
  AnimatedLiquidGlass,
  LiquidGlassTarget,
  useGlassTargetTag,
} from "@/modules/liquid-glass/src";
import { useI18n } from "@/providers/LanguageProvider";
import { useMotionOff } from "@/providers/MotionProvider";
import { useTheme } from "@/providers/ThemeProvider";

export type HistoryMode = "list" | "invoice";

type SwitchProps = {
  value: HistoryMode;
  label: string;
  options: {
    id: HistoryMode;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }[];
  onChange: (id: HistoryMode) => void;
};

/**
 * The Purchases / Invoices switch. Wherever the header is a pane of liquid
 * glass over the page (liquid glass on, any theme), it is real glass like the nav bar
 * (GlassHeaderSwitch). Everywhere else it is the switch drawn for the
 * coloured header band.
 */
export function HeaderSwitch(props: SwitchProps) {
  const liquid = useLiquidGlassOn();
  const pinned = usePinnedHeaderMode();
  // Only over the page: a glass view inside the page it shows cannot draw it.
  if (liquid && pinned === "glass" && AnimatedLiquidGlass) {
    return <GlassHeaderSwitch {...props} />;
  }
  return <BandHeaderSwitch {...props} />;
}

/**
 * The switch drawn for the coloured header band. The pill moves at once on a
 * tap, while the page slides to the other view.
 */
function BandHeaderSwitch({
  value,
  label,
  options,
  onChange,
}: {
  value: HistoryMode;
  label: string;
  options: {
    id: HistoryMode;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }[];
  onChange: (id: HistoryMode) => void;
}) {
  const { colors, scheme } = useTheme();
  const { isRTL } = useI18n();
  const chosen = headerActionStyle(scheme, colors);
  const headerFg = scheme === "dark" ? colors.ink : colors.onAccent;
  const [shown, setShown] = useState(value);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setShown(value);
  }

  const index = Math.max(
    0,
    options.findIndex((option) => option.id === shown),
  );
  // The row is mirrored in Arabic, so the pill's slot is counted from the other end.
  const slot = isRTL ? options.length - 1 - index : index;
  const position = useSharedValue(slot);
  const trackWidth = useSharedValue(0);
  useEffect(() => {
    position.set(
      withTiming(slot, { duration: 220, easing: Easing.out(Easing.cubic) }),
    );
  }, [position, slot]);
  const count = options.length;
  const pillStyle = useAnimatedStyle(() => {
    const cell = Math.max(0, trackWidth.value - SWITCH_PAD * 2) / count;
    return { width: cell, left: SWITCH_PAD + position.value * cell };
  });

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
      className="flex-row rounded-full"
      style={{
        padding: SWITCH_PAD,
        backgroundColor:
          scheme === "dark"
            ? withAlpha(colors.white, 0.08)
            : withAlpha("#000000", 0.16),
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            top: SWITCH_PAD,
            bottom: SWITCH_PAD,
            borderRadius: 999,
            backgroundColor: chosen.backgroundColor,
          },
          pillStyle,
        ]}
      />
      {options.map((option) => {
        const selected = option.id === shown;
        return (
          <Pressable
            key={option.id}
            onPress={() => {
              if (selected) return;
              setShown(option.id);
              onChange(option.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            className="h-10 min-w-0 flex-1 flex-row items-center justify-center gap-2 rounded-full px-3"
          >
            <Ionicons
              name={option.icon}
              size={16}
              color={selected ? chosen.color : headerFg}
              style={{ opacity: selected ? 1 : 0.85 }}
            />
            <AppText
              className="text-sm font-semibold"
              numberOfLines={1}
              style={{
                color: selected ? chosen.color : headerFg,
                opacity: selected ? 1 : 0.85,
              }}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const SWITCH_PAD = 4;

// The glass switch follows the nav bar's glass (GlassTabBar): the track is the
// bar's frosted glass, the pill is always the clear lens the nav pill becomes
// while it travels, on the same stiff spring, swelling a little as it moves.
const GLASS_BLUR = 8;
const TRACK_LENS = 16;
const TRACK_TINT = 0.4;
const PILL_LENS_HEIGHT = 12;
// Gentle enough that the top and bottom edges only pick up the plain track:
// pulled harder, they showed coloured copies of the label.
const PILL_LENS_AMOUNT = 8;
const PILL_INNER_SHADOW = 8;
const LENS_SHADE = 0.03;
/** The still pill's light wash, as on the nav pill. */
const PILL_WASH = 0.12;
const PILL_WASH_LIGHT = 0.22;
/** How much darker than the band the track is on light themes (HSL lightness points). */
const TRACK_DARKER = 7;

/** The light themes' track colour: the header band's own colour, a little darker. */
function trackBand(band: string): string {
  const { h, s, l } = hexToHsl(band);
  return hslToHex(h, s, Math.max(0, l - TRACK_DARKER));
}
const FOLLOW_SPRING = { mass: 1, stiffness: 1000, damping: 63.2 };
const SWELL_X_SPRING = { mass: 1, stiffness: 250, damping: 19 };
const SWELL_Y_SPRING = { mass: 1, stiffness: 250, damping: 22.1 };
const LENS_SCALE = 1.1;
const LENS_ARRIVED = 0.08;
/** How far a finger moves sideways before it is dragging the pill, in dp. */
const DRAG_START = 8;

/**
 * The switch as real liquid glass (liquid glass on, header pinned as glass). The
 * frosted track and the pill show the page behind the header, like the nav
 * bar; the pill is a clear lens, like the nav pill while it moves.
 */
function GlassHeaderSwitch({ value, label, options, onChange }: SwitchProps) {
  const { colors, glass, scheme } = useTheme();
  const { isRTL } = useI18n();
  const motionOff = useMotionOff();
  const tag = useTabGlassTag();
  // The track and its labels, recorded so the pill can bend them like a lens
  // (behind the header there is only the plain page, nothing to bend).
  const scene = useRef<ComponentRef<typeof LiquidGlassTarget>>(null);
  const sceneTag = useGlassTargetTag(scene);
  const headerFg = scheme === "dark" ? colors.ink : colors.onAccent;
  const [shown, setShown] = useState(value);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setShown(value);
  }

  const count = options.length;
  const index = Math.max(
    0,
    options.findIndex((option) => option.id === shown),
  );
  const slot = isRTL ? count - 1 - index : index;
  const spot = useSharedValue(slot);
  const goal = useSharedValue(slot);
  const swellX = useSharedValue(1);
  const swellY = useSharedValue(1);
  const trackWidth = useSharedValue(0);
  // A finger holding the pill, and the side it is over while dragging.
  const held = useSharedValue(0);
  const hover = useSharedValue(-1);

  // The side that is really open, for the drag to compare with (state read
  // inside the gesture can be an old copy).
  const open = useSharedValue(slot);

  useEffect(() => {
    open.set(slot);
    goal.set(slot);
    spot.set(withSpring(slot, FOLLOW_SPRING));
  }, [goal, open, spot, slot]);

  function choose(at: number) {
    const option = options[isRTL ? count - 1 - at : at];
    if (!option) return;
    setShown(option.id);
    onChange(option.id);
  }

  /** The pill's place (0 = left side, fractions between) under track x. */
  const slotAt = (x: number) => {
    "worklet";
    const cell = Math.max(1, trackWidth.value - SWITCH_PAD * 2) / count;
    return Math.min(count - 1, Math.max(0, (x - SWITCH_PAD) / cell - 0.5));
  };

  // Hold the pill and slide it, as on the nav bar; let go and the side it is
  // over opens. A plain tap never gets this far (the buttons take it).
  const drag = Gesture.Pan()
    .activeOffsetX([-DRAG_START, DRAG_START])
    .failOffsetY([-24, 24])
    .onStart((event) => {
      held.set(1);
      const at = slotAt(event.x);
      hover.set(Math.round(at));
      spot.set(withSpring(at, FOLLOW_SPRING));
    })
    .onUpdate((event) => {
      const at = slotAt(event.x);
      spot.set(withSpring(at, FOLLOW_SPRING));
      const over = Math.round(at);
      if (over !== hover.value) {
        hover.set(over);
        runOnJS(Haptics.selectionAsync)();
      }
    })
    .onFinalize((_event, success) => {
      if (held.value === 0) return;
      held.set(0);
      const target = success && hover.value >= 0 ? hover.value : goal.value;
      hover.set(-1);
      goal.set(target);
      spot.set(withSpring(target, FOLLOW_SPRING));
      if (target !== open.value) runOnJS(choose)(target);
    });

  // 0 a plain pill, 1 a lens. The glass view animates the change itself.
  const lens = useSharedValue(0);

  // Like the nav pill: a lens that swells a little while it is held or
  // travelling; a plain pill again once it has arrived.
  useAnimatedReaction(
    () => held.value > 0 || Math.abs(spot.value - goal.value) > LENS_ARRIVED,
    (active, previous) => {
      if (active === previous) return;
      lens.set(active ? 1 : 0);
      swellX.set(withSpring(active ? LENS_SCALE : 1, SWELL_X_SPRING));
      swellY.set(withSpring(active ? LENS_SCALE : 1, SWELL_Y_SPRING));
    },
  );

  const pillStyle = useAnimatedStyle(() => {
    const width = trackWidth.value;
    if (width <= 0) return { opacity: 0 };
    const cell = Math.max(0, width - SWITCH_PAD * 2) / count;
    const half = (cell * swellX.value) / 2;
    const room = SWITCH_PAD / 2;
    // Whatever its size, the pill stays inside the track.
    const middle = Math.min(
      width - room - half,
      Math.max(room + half, SWITCH_PAD + (spot.value + 0.5) * cell),
    );
    return {
      opacity: 1,
      width: cell,
      // Moved with a transform: a `left` would be mirrored on right-to-left phones.
      transform: [
        { translateX: middle - width / 2 },
        { scaleX: swellX.value },
        { scaleY: swellY.value },
      ],
    };
  });

  const pillGlass = useAnimatedProps(() => ({ morph: lens.value }));

  if (!AnimatedLiquidGlass) return null;
  const dark = scheme === "dark";
  // Light themes: the header is coloured glass in the band's colour, so the
  // track is coloured glass a little darker (as the old switch was darker than
  // its band), with white labels and a whiter pill.
  const light = !glass && !dark;
  const pillWash = processColor(
    withAlpha(colors.white, light ? PILL_WASH_LIGHT : PILL_WASH),
  ) as number;
  const trackTint = processColor(
    light
      ? bandGlassOver(trackBand(colors.accent), colors.ice)
      : withAlpha(colors.deep, TRACK_TINT),
  ) as number;

  return (
    <GestureDetector gesture={drag}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
        collapsable={false}
        className="flex-row rounded-full"
        style={{ padding: SWITCH_PAD }}
      >
        <LiquidGlassTarget
          ref={scene}
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, glassStyles.scene]}
        >
          <AnimatedLiquidGlass
            targetTag={tag}
            cornerRadius={999}
            blurRadius={GLASS_BLUR}
            refractionHeight={TRACK_LENS}
            refractionAmount={TRACK_LENS}
            tintColor={trackTint}
            tintMultiply={light}
            saturation={light ? 1 : undefined}
            highlightOpacity={1}
            highlightEven
            style={StyleSheet.absoluteFill}
          />
          {options.map((option) => {
            const selected = option.id === shown;
            const tone = light
              ? colors.onAccent
              : selected
                ? colors.accentText
                : headerFg;
            return (
              <View
                key={option.id}
                className="h-10 min-w-0 flex-1 flex-row items-center justify-center gap-2 px-3"
              >
                <Ionicons
                  name={option.icon}
                  size={16}
                  color={tone}
                  style={{ opacity: selected ? 1 : 0.85 }}
                />
                <AppText
                  className="text-sm font-semibold"
                  numberOfLines={1}
                  style={{ color: tone, opacity: selected ? 1 : 0.85 }}
                >
                  {option.label}
                </AppText>
              </View>
            );
          })}
        </LiquidGlassTarget>
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, glassStyles.track]}
        >
          <Animated.View style={[glassStyles.pill, pillStyle]}>
            {/* The nav pill while it moves: a clear lens that bends and
                magnifies what is under it (the track and the label), with a
                rainbow-fringed edge and the same lit border all round. */}
            {sceneTag != null ? (
              <AnimatedLiquidGlass
                targetTag={sceneTag}
                cornerRadius={999}
                dispersion={1}
                // Still: a plain light pill with its border, the label under
                // it clear (no bending, so no copies of it at the edges).
                blurRadius={0}
                tintColor={pillWash}
                refractionHeight={0}
                refractionAmount={0}
                highlightOpacity={1}
                highlightEven
                shadowOpacity={0}
                innerShadowRadius={0}
                innerShadowOpacity={0}
                // Held or moving: the clear lens.
                pressedTintOpacity={0}
                pressedRefractionHeight={PILL_LENS_HEIGHT}
                pressedRefractionAmount={PILL_LENS_AMOUNT}
                pressedShadeOpacity={LENS_SHADE}
                pressedHighlightOpacity={1}
                pressedShadowOpacity={1}
                pressedInnerShadowRadius={PILL_INNER_SHADOW}
                pressedInnerShadowOpacity={1}
                morphAnimated={!motionOff}
                animatedProps={pillGlass}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
          </Animated.View>
        </View>
        {/* The buttons: invisible, over the labels they stand for. */}
        {options.map((option) => {
          const selected = option.id === shown;
          return (
            <Pressable
              key={option.id}
              onPress={() => {
                if (selected) return;
                setShown(option.id);
                onChange(option.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              className="h-10 min-w-0 flex-1 rounded-full"
            />
          );
        })}
      </View>
    </GestureDetector>
  );
}

const glassStyles = StyleSheet.create({
  scene: { flexDirection: "row", padding: SWITCH_PAD, borderRadius: 999 },
  track: { justifyContent: "center", alignItems: "center" },
  pill: {
    position: "absolute",
    top: SWITCH_PAD,
    bottom: SWITCH_PAD,
    borderRadius: 999,
    overflow: "hidden",
  },
});
