import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PixelRatio, StyleSheet, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/ui/AppText";
import { useScreenSwipeGesture } from "@/components/ui/Screen";
import { withAlpha } from "@/constants/theme";
import { useI18n } from "@/providers/LanguageProvider";
import { SWIPE_ACTION_TONE, type SwipeAction } from "@/features/items/utils/swipe-actions";
import { CARD_RADIUS } from "@/features/items/components/purchase-row";
import { useTheme } from "@/providers/ThemeProvider";

/** How far the card must be pulled, as a share of its width, for the action to run. */
const COMMIT_RATIO = 0.4;
/**
 * With a long swipe there are two stages: the action from a quarter of the
 * width, the list on that side from half. Without one, the action keeps 0.4.
 */
const SHORT_RATIO = 0.25;
const LIST_RATIO = 0.5;
const RETURN_MS = 220;
const FLY_MS = 200;
/** A flown-off card comes back if its row is still there (the action was cancelled). */
const FLY_BACK_MS = 700;

type SwipeableItemProps = {
  enabled: boolean;
  /** Kept for callers; a short swipe now springs back instead of staying open. */
  revealed?: boolean;
  leftAction: SwipeAction;
  rightAction: SwipeAction;
  onReveal?: (open: boolean) => void;
  onAction: (action: SwipeAction) => void;
  /**
   * Long swipe: the name of the list a far pull opens, by physical side
   * (`leftList` for a swipe to the left). Null when there is none that way.
   */
  leftList?: string | null;
  rightList?: string | null;
  /** "next" for a swipe to the left, "previous" to the right (the pager's terms). */
  onOpenList?: (direction: "next" | "previous") => void;
  /** The list name while the card is pulled far enough to open it, else null. */
  onListPeek?: (name: string | null) => void;
  children: ReactNode;
};

export function SwipeableItem({
  enabled,
  leftAction,
  rightAction,
  onAction,
  leftList = null,
  rightList = null,
  onOpenList,
  onListPeek,
  children,
}: SwipeableItemProps) {
  const { t } = useI18n();
  const screenSwipe = useScreenSwipeGesture();
  const widthSV = useSharedValue(0);
  const travel = useSharedValue(0);
  // 0 → 1 once the pull is far enough to run the action.
  const armed = useSharedValue(0);
  const isArmed = useSharedValue(false);
  // 0 → 1 once the pull is far enough to open the list on that side.
  const far = useSharedValue(0);
  const isFar = useSharedValue(false);
  const hasLeftList = useSharedValue(false);
  const hasRightList = useSharedValue(false);
  const longSwipe = Boolean(leftList || rightList);
  const armRatio = useSharedValue(COMMIT_RATIO);
  useEffect(() => {
    hasLeftList.set(Boolean(leftList));
    hasRightList.set(Boolean(rightList));
    armRatio.set(longSwipe ? SHORT_RATIO : COMMIT_RATIO);
  }, [armRatio, hasLeftList, hasRightList, leftList, longSwipe, rightList]);
  const flyBack = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbacks = useRef({ onAction, leftAction, rightAction, leftList, rightList, onOpenList, onListPeek });
  useLayoutEffect(() => {
    callbacks.current = { onAction, leftAction, rightAction, leftList, rightList, onOpenList, onListPeek };
  });
  useEffect(
    () => () => {
      if (flyBack.current) clearTimeout(flyBack.current);
    },
    [],
  );

  // The two lanes (a dozen or more animated styles) are built on the row's
  // first touch, not with every row: a list opens without them. The touch
  // lands well before the pan activates (18px) and the lanes stay invisible
  // until the card has moved 6%, so they are drawn before they show. The card
  // never waits for them: every swipe acts exactly as it always did.
  const [lanesBuilt, setLanesBuilt] = useState(false);
  const lanesReady = useSharedValue(false);
  useLayoutEffect(() => {
    if (lanesBuilt) lanesReady.set(true);
  }, [lanesBuilt, lanesReady]);

  function buildLanes() {
    setLanesBuilt(true);
  }

  function tick() {
    void Haptics.selectionAsync();
  }

  function peek(direction: number) {
    const { leftList: toLeft, rightList: toRight, onListPeek: report } = callbacks.current;
    report?.(direction < 0 ? toLeft : direction > 0 ? toRight : null);
  }

  function openList(direction: number) {
    callbacks.current.onOpenList?.(direction < 0 ? "next" : "previous");
  }

  function commit(direction: number, flown: boolean) {
    const action =
      direction < 0 ? callbacks.current.leftAction : callbacks.current.rightAction;
    callbacks.current.onAction(action);
    if (!flown) return;
    if (flyBack.current) clearTimeout(flyBack.current);
    flyBack.current = setTimeout(() => {
      armed.set(0);
      travel.set(withTiming(0, { duration: RETURN_MS, easing: Easing.out(Easing.cubic) }));
    }, FLY_BACK_MS);
  }

  const leftFlies = leftAction === "buy";
  const rightFlies = rightAction === "buy";
  const gesture = usePanGesture({
    enabled,
    activeOffsetX: [-18, 18],
    failOffsetY: [-14, 14],
    // A swipe on the card belongs to the item action, not the list pager.
    block: enabled ? (screenSwipe ?? undefined) : undefined,
    onBegin: () => {
      if (!lanesReady.value) runOnJS(buildLanes)();
    },
    onUpdate: (event) => {
      const width = Math.max(widthSV.value, 1);
      const next = Math.max(-width, Math.min(width, event.translationX));
      travel.set(next);
      const pulled = Math.abs(next);
      const arm = pulled >= width * armRatio.value;
      if (arm !== isArmed.value) {
        isArmed.set(arm);
        armed.set(withTiming(arm ? 1 : 0, { duration: 120 }));
        if (arm) runOnJS(tick)();
      }
      const listThatWay = next < 0 ? hasLeftList.value : hasRightList.value;
      const opens = listThatWay && pulled >= width * LIST_RATIO;
      if (opens !== isFar.value) {
        isFar.set(opens);
        far.set(withTiming(opens ? 1 : 0, { duration: 120 }));
        // The same small tick as the first stage.
        if (opens) runOnJS(tick)();
        runOnJS(peek)(opens ? (next < 0 ? -1 : 1) : 0);
      }
    },
    onDeactivate: (event) => {
      const width = Math.max(widthSV.value, 1);
      const direction = travel.value < 0 ? -1 : 1;
      const opens = !event.canceled && isFar.value;
      if (isFar.value) runOnJS(peek)(0);
      isFar.set(false);
      if (opens) {
        // The card comes back and the page slides to that list.
        isArmed.set(false);
        runOnJS(openList)(direction);
        travel.set(
          withTiming(0, { duration: RETURN_MS, easing: Easing.out(Easing.cubic) }, () => {
            armed.set(0);
            far.set(0);
          }),
        );
        return;
      }
      far.set(withTiming(0, { duration: 120 }));
      const runs = !event.canceled && isArmed.value;
      isArmed.set(false);
      if (!runs) {
        armed.set(withTiming(0, { duration: 120 }));
        travel.set(withTiming(0, { duration: RETURN_MS, easing: Easing.out(Easing.cubic) }));
        return;
      }
      const flies = direction < 0 ? leftFlies : rightFlies;
      if (flies) {
        travel.set(
          withTiming(direction * width * 1.05, { duration: FLY_MS }, () => {
            runOnJS(commit)(direction, true);
          }),
        );
        return;
      }
      // Actions that keep the row, or ask first, just let the card come back.
      runOnJS(commit)(direction, false);
      travel.set(
        withTiming(0, { duration: RETURN_MS, easing: Easing.out(Easing.cubic) }, () => {
          armed.set(0);
        }),
      );
    },
  });

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateX: travel.value }] }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        onLayout={(event) => {
          widthSV.set(event.nativeEvent.layout.width);
        }}
        style={{ borderRadius: CARD_RADIUS }}
      >
        {/* Swiping right opens the lane on the left edge, and the other way round. */}
        {lanesBuilt ? (
          <ActionLane
            action={rightAction}
            label={actionLabel(rightAction, t)}
            listLabel={rightList}
            side="left"
            travel={travel}
            width={widthSV}
            armed={armed}
            far={far}
          />
        ) : null}
        {lanesBuilt ? (
          <ActionLane
            action={leftAction}
            label={actionLabel(leftAction, t)}
            listLabel={leftList}
            side="right"
            travel={travel}
            width={widthSV}
            armed={armed}
            far={far}
          />
        ) : null}
        <Animated.View style={cardStyle}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

function actionLabel(
  action: SwipeAction,
  t: (
    key:
      | "markSelectedBought"
      | "pinSelected"
      | "moveSelected"
      | "markSelectedUrgent"
      | "laterAction"
      | "delete",
  ) => string,
) {
  if (action === "buy") return t("markSelectedBought");
  if (action === "pin") return t("pinSelected");
  if (action === "move") return t("moveSelected");
  if (action === "urgent") return t("markSelectedUrgent");
  if (action === "later") return t("laterAction");
  return t("delete");
}

type LaneProps = {
  action: SwipeAction;
  label: string;
  /** The list a far pull to this lane's side opens, if any. */
  listLabel: string | null;
  far: SharedValue<number>;
  side: "left" | "right";
  travel: SharedValue<number>;
  width: SharedValue<number>;
  armed: SharedValue<number>;
};

/**
 * Two components, not one with a switch inside: Reanimated never takes back a
 * style key a view stops receiving, so the theme changing under a mounted lane
 * would leave the other theme's values on it. A different component remounts.
 */
function ActionLane(props: LaneProps) {
  const { glass } = useTheme();
  return glass ? <GlassLane {...props} /> : <SolidLane {...props} />;
}

/** The lane lies under the whole card, which hides all but the strip it has left. */
function SolidLane({ action, label, listLabel, side, travel, width, armed, far }: LaneProps) {
  const { colors } = useTheme();
  const accent = colors.accent;
  const solid = SWIPE_ACTION_TONE[action].solid;
  const soft = withAlpha(solid, 0.22);
  const sign = side === "left" ? 1 : -1;

  const laneStyle = useAnimatedStyle(() => {
    const pulled = (sign * travel.value) / Math.max(width.value, 1);
    return {
      opacity: interpolate(pulled, [0, 0.06], [0, 1], Extrapolation.CLAMP),
      backgroundColor: interpolateColor(
        far.value,
        [0, 1],
        [interpolateColor(armed.value, [0, 1], [soft, solid]), accent],
      ),
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: CARD_RADIUS },
        laneContentStyle(side),
        laneStyle,
      ]}
    >
      <LaneContent
        action={action}
        label={label}
        listLabel={listLabel}
        side={side}
        sign={sign}
        travel={travel}
        width={width}
        armed={armed}
        far={far}
      />
    </Animated.View>
  );
}

/**
 * A glass card is see-through, so the lane cannot lie under it. It is drawn as
 * the part of the row the card has left, cut to the card's rounded edge, which
 * looks the same as the solid lane: the colour runs up to the card with no gap.
 *
 * The cut is the inside of a border: an empty box that starts at the card's
 * edge, with the card's corners, and a border wide enough to cover the row.
 * It is shown through a strip that ends where the card's corners end, so none
 * of that border reaches over the card. Everything moves by transform, so the
 * lane keeps to the same frame as the card.
 */
function GlassLane({ action, label, listLabel, side, travel, width, armed, far }: LaneProps) {
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useTheme();
  const accent = colors.accent;
  const solid = SWIPE_ACTION_TONE[action].solid;
  const soft = withAlpha(solid, 0.22);
  const sign = side === "left" ? 1 : -1;
  // Wider than the row, and than the card's flight past its edge.
  const reach = PixelRatio.roundToNearestPixel(Math.ceil(windowWidth * 1.1));

  const rowStyle = useAnimatedStyle(() => {
    const pulled = (sign * travel.value) / Math.max(width.value, 1);
    return { opacity: interpolate(pulled, [0, 0.06], [0, 1], Extrapolation.CLAMP) };
  });
  const stripStyle = useAnimatedStyle(() => ({ transform: [{ translateX: travel.value }] }));
  const paintStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      far.value,
      [0, 1],
      [interpolateColor(armed.value, [0, 1], [soft, solid]), accent],
    ),
  }));
  // The icon and label stay at the row's edge and are cut off at the card's:
  // a window that ends at the card, holding content moved back by as much.
  const windowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: travel.value - sign * width.value }],
  }));
  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sign * width.value - travel.value }],
  }));

  // From far outside the row to the end of the card's corners, on the side the card leaves.
  const strip = { width: reach + CARD_RADIUS, ...(side === "left" ? { left: -reach } : { right: -reach }) };
  const paint = side === "left" ? { left: 0 } : { right: 0 };

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        // Physical sides: the lane follows the finger, not the reading direction.
        { borderRadius: CARD_RADIUS, overflow: "hidden", direction: "ltr" },
        rowStyle,
      ]}
    >
      <Animated.View
        style={[{ position: "absolute", top: 0, bottom: 0, overflow: "hidden" }, strip, stripStyle]}
      >
        <Animated.View
          style={[
            {
              position: "absolute",
              top: -reach,
              bottom: -reach,
              // The empty middle is wider than the strip shows, so only its
              // two corners on the card's side are ever seen.
              width: reach * 2 + CARD_RADIUS * 4,
              borderWidth: reach,
              borderRadius: CARD_RADIUS + reach,
            },
            paint,
            paintStyle,
          ]}
        />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { overflow: "hidden" }, windowStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, laneContentStyle(side), contentStyle]}>
          <LaneContent
            action={action}
            label={label}
            listLabel={listLabel}
            side={side}
            sign={sign}
            travel={travel}
            width={width}
            armed={armed}
            far={far}
          />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

function laneContentStyle(side: "left" | "right") {
  return {
    // Physical sides: the lane follows the finger, not the reading direction.
    direction: "ltr",
    flexDirection: side === "left" ? "row" : "row-reverse",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
  } as const;
}

function LaneContent({
  action,
  label,
  listLabel,
  side,
  sign,
  travel,
  width,
  armed,
  far,
}: {
  action: SwipeAction;
  label: string;
  listLabel: string | null;
  side: "left" | "right";
  sign: number;
  travel: SharedValue<number>;
  width: SharedValue<number>;
  armed: SharedValue<number>;
  far: SharedValue<number>;
}) {
  const { colors } = useTheme();
  const solid = SWIPE_ACTION_TONE[action].solid;
  const iconStyle = useAnimatedStyle(() => {
    const pulled = (sign * travel.value) / Math.max(width.value, 1);
    const grow = interpolate(pulled, [0, COMMIT_RATIO], [0.7, 1], Extrapolation.CLAMP);
    return { transform: [{ scale: grow + armed.value * 0.2 }] };
  });
  const restStyle = useAnimatedStyle(() => ({ opacity: 1 - armed.value }));
  const armedStyle = useAnimatedStyle(() => ({ opacity: armed.value }));
  const actionStyle = useAnimatedStyle(() => ({ opacity: 1 - far.value }));
  const listStyle = useAnimatedStyle(() => ({ opacity: far.value }));

  const actionContent = (
    <>
      <Animated.View style={iconStyle}>
        <Animated.View style={restStyle}>
          <ActionIcon action={action} color={solid} />
        </Animated.View>
        <Animated.View style={[{ position: "absolute", top: 0, left: 0 }, armedStyle]}>
          <ActionIcon action={action} color="#FFFFFF" />
        </Animated.View>
      </Animated.View>
      <Animated.View style={armedStyle}>
        <AppText className="text-sm font-semibold" style={{ color: "#FFFFFF" }}>
          {label}
        </AppText>
      </Animated.View>
    </>
  );

  if (!listLabel) return actionContent;

  // Swiping right (lane on the left) goes back a list, left goes forward.
  const arrow = (
    <Ionicons
      name={side === "left" ? "chevron-back" : "chevron-forward"}
      size={20}
      color={colors.onAccent}
    />
  );
  const listIcon = <Ionicons name="list" size={20} color={colors.onAccent} />;
  const name = (
    <AppText
      numberOfLines={1}
      className="shrink text-sm font-semibold"
      style={{ color: colors.onAccent, maxWidth: "60%" }}
    >
      {listLabel}
    </AppText>
  );
  return (
    <>
      <Animated.View style={[laneContentStyle(side), { paddingHorizontal: 0 }, actionStyle]}>
        {actionContent}
      </Animated.View>
      <Animated.View
        style={[
          laneContentStyle(side),
          { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, gap: 6 },
          listStyle,
        ]}
      >
        {/* Row-reverse on the right: reads "icon name ›" there, "‹ icon name" on the left. */}
        {arrow}
        {side === "left" ? listIcon : name}
        {side === "left" ? name : listIcon}
      </Animated.View>
    </>
  );
}

function ActionIcon({ action, color }: { action: SwipeAction; color: string }) {
  if (action === "buy") return <MaterialCommunityIcons name="cart-check" size={24} color={color} />;
  if (action === "pin") return <MaterialCommunityIcons name="pin" size={24} color={color} />;
  if (action === "move") return <Ionicons name="swap-horizontal" size={24} color={color} />;
  if (action === "urgent") return <Ionicons name="flash" size={24} color={color} />;
  if (action === "later") return <Ionicons name="hourglass-outline" size={24} color={color} />;
  return <Ionicons name="trash-outline" size={24} color={color} />;
}
