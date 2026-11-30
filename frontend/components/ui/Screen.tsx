import {
  createContext,
  createElement,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Dimensions,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  GestureDetector,
  usePanGesture,
  type PanGesture,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassBackdrop } from "@/components/ui/GlassBackdrop";
import { HeaderPane, useLiquidGlassOn } from "@/components/ui/LiquidSurfaces";
import {
  PinnedHeaderProvider,
  PinnedHeaderRoomProvider,
  type PinnedHeaderMode,
} from "@/components/ui/PinnedHeader";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import {
  BackdropGlassScope,
  PageGlassScope,
  TabBlurSurface,
} from "@/components/ui/TabBlurTarget";
import { TabFadeBody } from "@/components/ui/TabTransition";
import { spacing, tabBar } from "@/constants/theme";
import { useWideLayout } from "@/hooks/use-wide-layout";
import { SETTINGS_MASTER_WIDTH } from "@/lib/layout";
import type { ViewHandle } from "@/lib/native-refs";
import { isMotionOff, motionOffOnUI } from "@/lib/motion";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";

const SWIPE_DISTANCE = 48;
const SWIPE_VELOCITY = 650;
const SWIPE_ACTIVE_X = 24;
const SWIPE_FAIL_Y = 18;
const SLIDE_IN_MS = 220;
const screenWidth = Dimensions.get("window").width;

/** Space between the glass theme's glass header and the page's first content. */
const GLASS_HEADER_GAP = spacing.lg;
/**
 * Space between the header band and the page's first content in the light
 * and dark themes: what the header leaves under its band when it scrolls
 * with the page (its `mb-6`, which is 21 with this app's 14-point rem), so a
 * page at rest looks the same pinned or not.
 */
const BAND_HEADER_GAP = 21;

function isScreenHeader(node: ReactNode) {
  return isValidElement(node) && node.type === ScreenHeader;
}

type SwipeDirection = "next" | "previous";

type ScreenSwipeContextValue = {
  translateX: SharedValue<number>;
  /** Opacity of the sliding content; below 1 only during a tab-button switch. */
  fade: SharedValue<number>;
};

/** A tab-button switch: the page drifts this far while it fades, not a full slide. */
const SOFT_SHIFT = 44;
const SOFT_OUT_MS = 130;
const SOFT_IN_MS = 260;

const ScreenSwipeContext = createContext<ScreenSwipeContextValue | null>(null);
const ScreenSwipeGestureContext = createContext<PanGesture | null>(null);

/**
 * The page's scroll view, for content that scrolls it itself (a dragged row
 * near the edge). `edgeTop` / `edgeBottom` are the parts of the scroll view
 * that something lies over (the glass header, the tab bar), so the visible
 * part is the frame minus those.
 */
export type ScreenScroll = {
  ref: AnimatedRef<Animated.ScrollView>;
  offset: SharedValue<number>;
  contentHeight: SharedValue<number>;
  edgeTop: number;
  edgeBottom: number;
};

const ScreenScrollContext = createContext<ScreenScroll | null>(null);

/** Null where the page does not scroll in a screen scroll view that offers it. */
export function useScreenScroll() {
  return useContext(ScreenScrollContext);
}

type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  scrollEnabled?: boolean;
  tabBarInset?: boolean;
  /** Keep content below the status bar. Off by default so ScreenHeader can cover it. */
  safeTop?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  floating?: ReactNode;
  top?: ReactNode;
  dock?: ReactNode;
  /** Full-screen overlay layer for a floating action button (positions itself). */
  fab?: ReactNode;
  /**
   * Full-screen layer above the page and outside its blur target, so glass in
   * it can blur the page. It positions itself and does not move `floating`.
   */
  overlay?: ReactNode;
  /** Kept at the page's scroll offset (plain scrolling pages only). */
  scrollY?: SharedValue<number>;
  /** Place the dock in the gap beside the centered fold tab bar. */
  dockBeside?: boolean;
  onSwipe?: (direction: SwipeDirection) => void;
  canSwipe?: (direction: SwipeDirection) => boolean;
  /**
   * Filled with a function that plays the swipe (slide out, onSwipe, slide in)
   * without a finger, e.g. from a tab button. It returns false when it can't
   * run (already moving, or canSwipe says no), so the caller can switch plainly.
   */
  slideRef?: RefObject<((direction: SwipeDirection) => boolean) | null>;
  /**
   * The page brings its own virtualized list (a FlatList) instead of the
   * screen's ScrollView. The swipe between views still works; the list does
   * its own padding and pull-to-refresh.
   */
  virtualized?: boolean;
  /**
   * On phones the page's header stays at the top of the screen while the page
   * scrolls: as a pane of glass the page slides behind where the phone has
   * liquid glass, above the scrolling page as it is everywhere else. The
   * header is the ScreenHeader among the page's direct children (or `top`,
   * for glass). False keeps it where the page put it (a page with its own
   * thing to pin).
   */
  pinHeader?: boolean;
  /**
   * The header of a page that renders it somewhere the screen cannot see (in
   * its own list): the one to pin. The page wraps its own copy in
   * PinnedHeaderSlot, which leaves the room for it.
   */
  pinnedHeader?: ReactNode;
};

export function useScreenSwipeGesture() {
  return useContext(ScreenSwipeGestureContext);
}

/**
 * The swipe's slide and fade for one part of a virtualized page (a list row
 * or the list's header), without the extra wrapper of SwipeSlideContent.
 */
export function useSwipeSlideStyle() {
  const swipe = useContext(ScreenSwipeContext);
  const translateX = swipe?.translateX;
  const fade = swipe?.fade;
  return useAnimatedStyle(() => ({
    opacity: fade?.value ?? 1,
    transform: [{ translateX: translateX?.value ?? 0 }],
  }));
}

export function SwipeSlideContent({ children }: { children: ReactNode }) {
  const swipe = useContext(ScreenSwipeContext);
  const translateX = swipe?.translateX;
  const fade = swipe?.fade;
  const slideStyle = useAnimatedStyle(() => ({
    opacity: fade?.value ?? 1,
    transform: [{ translateX: translateX?.value ?? 0 }],
  }));

  if (!translateX) {
    return <>{children}</>;
  }

  return (
    <View style={{ overflow: "hidden", alignSelf: "stretch" }}>
      <Animated.View
        needsOffscreenAlphaCompositing
        style={[{ width: "100%" }, slideStyle]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

export function Screen({
  children,
  scroll = true,
  scrollEnabled = true,
  tabBarInset = false,
  safeTop = false,
  refreshing = false,
  onRefresh,
  floating,
  top,
  dock,
  fab,
  overlay: overlayLayer,
  scrollY,
  dockBeside = false,
  onSwipe,
  canSwipe,
  slideRef,
  virtualized = false,
  pinHeader = true,
  pinnedHeader,
}: ScreenProps) {
  const { colors, glass, scheme } = useTheme();
  const { isRTL } = useI18n();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  // The pinned header (see PinnedHeader). Where nothing is pinned, nothing
  // below changes: `flow` is `children`, and there is no glass or band header.
  const liquid = useLiquidGlassOn();
  const wide = useWideLayout();
  // Not in the unfolded layout: the two panes' headers join into one band there.
  const pinMode: PinnedHeaderMode | null = wide || !pinHeader ? null : liquid ? "glass" : "band";
  const childList: ReactNode[] = Array.isArray(children) ? children : [children];
  const headerAt = pinMode && !top && !pinnedHeader ? childList.findIndex(isScreenHeader) : -1;
  // The header taken out of the page: the one the page handed over, or the one found in it.
  const lifted: ReactNode = pinMode
    ? pinnedHeader || (headerAt >= 0 ? childList[headerAt] : null)
    : null;
  // Glass: drawn over the page, and so is `top`.
  const glassHeader: ReactNode = pinMode === "glass" ? top || lifted : null;
  const pinning = Boolean(glassHeader);
  // Band: drawn above the scrolling page, in the place of `top` (which keeps it when given).
  const bandHeader: ReactNode = pinMode === "band" && !top ? lifted : null;
  // Its place in the page is left empty, so every other child keeps its own.
  const flow: ReactNode =
    headerAt >= 0
      ? createElement(
          Fragment,
          null,
          ...childList.map((child, index) => (index === headerAt ? null : child)),
        )
      : children;
  const pinnedRef = useRef<ViewHandle>(null);
  const [pinnedHeight, setPinnedHeight] = useState(0);
  const [glassTag, setGlassTag] = useState<number | null>(null);
  // The background alone, for glass buttons that are part of the page.
  const [backdropTag, setBackdropTag] = useState<number | null>(null);
  const notePinnedHeight = useCallback((height: number) => {
    if (height > 0) setPinnedHeight((last) => (Math.abs(last - height) < 0.5 ? last : height));
  }, []);
  // Measured before the first paint, so the page does not jump down a frame later.
  useLayoutEffect(() => {
    if (!pinning) return;
    pinnedRef.current?.measure((_x, _y, _width, height) => notePinnedHeight(height));
  }, [notePinnedHeight, pinning]);
  /**
   * Top padding of the page's content under a pinned header: past the glass
   * header lying over it, or the gap under the band above it. Null: nothing
   * is pinned and the padding is the page's usual one.
   */
  const glassGap = glass ? GLASS_HEADER_GAP : BAND_HEADER_GAP;
  const pinnedInset = pinning
    ? pinnedHeight + glassGap
    : bandHeader
      ? BAND_HEADER_GAP
      : null;
  /** Under the glass header the pull-to-refresh spinner has to start below it. */
  const refreshOffset = pinning ? pinnedHeight + glassGap : undefined;

  // Same bottom as GlassTabBar. On fold settings the dock sits beside the bar.
  const dockBottom = Math.max(insets.bottom, spacing.md) + spacing.sm;
  const dockBesideTabBar = Boolean(dockBeside && dock);
  // A bottom-docked card (not beside the tab bar) pushes floating toasts above it.
  const [dockHeight, setDockHeight] = useState(0);
  const floatingAboveDock =
    dock && !dockBesideTabBar && dockHeight > 0
      ? { bottom: dockBottom + dockHeight + spacing.md }
      : null;
  const swipeRef = useRef(onSwipe);
  const canSwipeRef = useRef(canSwipe);
  const commitSwipeRef = useRef<(direction: SwipeDirection, soft?: boolean) => void>(() => {});
  const rejectSwipeRef = useRef<() => void>(() => {});
  const translateX = useSharedValue(0);
  const fade = useSharedValue(1);
  const isAnimating = useSharedValue(false);
  const swipeScrollRef = useAnimatedRef<Animated.ScrollView>();
  const swipeScrollOffset = useScrollOffset(swipeScrollRef);
  const swipeContentHeight = useSharedValue(0);
  const trackScroll = useAnimatedScrollHandler((event) => {
    scrollY?.set(event.contentOffset.y);
  });
  const canNext = useSharedValue(1);
  const canPrev = useSharedValue(1);
  const bottomPad = tabBarInset ? (fab ? "pb-40" : "pb-32") : "pb-10";
  const padding = top
    ? `px-4 ${bottomPad} pt-4`
    : `px-4 ${bottomPad} pt-2`;

  const sideInset = spacing.xl;
  const tabShellWidth = Math.min(
    tabBar.maxWidth,
    Math.max(0, windowWidth - sideInset * 2),
  );
  const tabBarLeft = (windowWidth - tabShellWidth) / 2;
  const tabBarRight = tabBarLeft + tabShellWidth;
  const dockGap = spacing.sm;
  // Screen is the settings detail pane on fold — convert window coords to local.
  const dockBesideStyle = dockBesideTabBar
    ? isRTL
      ? {
          left: sideInset,
          right: Math.max(
            spacing.screen,
            windowWidth -
              SETTINGS_MASTER_WIDTH -
              (tabBarLeft - dockGap),
          ),
        }
      : {
          left: Math.max(
            spacing.screen,
            tabBarRight + dockGap - SETTINGS_MASTER_WIDTH,
          ),
          right: sideInset,
        }
    : null;
  useEffect(() => {
    swipeRef.current = onSwipe;
  }, [onSwipe]);

  useEffect(() => {
    canSwipeRef.current = canSwipe;
    canNext.set(canSwipe?.("next") === false ? 0 : 1);
    canPrev.set(canSwipe?.("previous") === false ? 0 : 1);
  }, [canNext, canPrev, canSwipe]);

  const startEnter = useCallback((soft = false) => {
    const duration = soft ? SOFT_IN_MS : SLIDE_IN_MS;
    fade.set(withTiming(1, { duration, easing: Easing.out(Easing.quad) }));
    translateX.set(
      withTiming(0, {
        duration,
        easing: Easing.out(Easing.cubic),
      }, (finished) => {
        if (finished) {
          isAnimating.set(false);
        }
      }),
    );
  }, [fade, isAnimating, translateX]);

  const commitSwipe = useCallback(
    (direction: SwipeDirection, soft = false) => {
      const distance = soft ? SOFT_SHIFT : screenWidth;
      const enterX = direction === "next" ? distance : -distance;
      // Park off-screen opposite the exit, swap list content, then enter.
      translateX.set(enterX);
      swipeRef.current?.(direction);
      // Double rAF waits for React to commit/paint the new list while off-screen.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          startEnter(soft);
        });
      });
    },
    [startEnter, translateX],
  );

  const rejectSwipe = useCallback(() => {
    translateX.set(
      withTiming(0, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      }, (finished) => {
        if (finished) {
          isAnimating.set(false);
        }
      }),
    );
  }, [isAnimating, translateX]);

  useEffect(() => {
    commitSwipeRef.current = commitSwipe;
    rejectSwipeRef.current = rejectSwipe;
  }, [commitSwipe, rejectSwipe]);

  function callRejectSwipe() {
    rejectSwipeRef.current();
  }

  function callCommitSoft(direction: SwipeDirection) {
    commitSwipeRef.current(direction, true);
  }

  /**
   * Animations off: the new view simply replaces the old one. Fading out
   * first would leave the page empty for a few frames, which reads as a fade.
   */
  function swapNow(direction: SwipeDirection) {
    swipeRef.current?.(direction);
  }

  useEffect(() => {
    if (!slideRef) return;
    slideRef.current = (direction) => {
      if (!swipeRef.current || isAnimating.get()) return false;
      if (canSwipeRef.current?.(direction) === false) return false;
      if (isMotionOff()) {
        swapNow(direction);
        return true;
      }
      isAnimating.set(true);
      // Fade through with a short drift: the old view leaves, the new one
      // arrives from the other side. Nothing crosses the whole screen, so it
      // reads as one calm motion even while the new list is being drawn.
      const exitX = direction === "next" ? -SOFT_SHIFT : SOFT_SHIFT;
      fade.set(withTiming(0, { duration: SOFT_OUT_MS, easing: Easing.in(Easing.quad) }));
      translateX.set(
        withTiming(
          exitX,
          { duration: SOFT_OUT_MS, easing: Easing.in(Easing.quad) },
          (finished) => {
            if (!finished) {
              fade.set(1);
              isAnimating.set(false);
              return;
            }
            runOnJS(callCommitSoft)(direction);
          },
        ),
      );
      return true;
    };
    return () => {
      slideRef.current = null;
    };
  });

  const listPan = usePanGesture({
    enabled: Boolean(onSwipe),
    activeOffsetX: [-SWIPE_ACTIVE_X, SWIPE_ACTIVE_X],
    failOffsetY: [-SWIPE_FAIL_Y, SWIPE_FAIL_Y],
    onUpdate: (event) => {
      // Animations off: the page stays put under the finger and swaps on release.
      if (isAnimating.value || motionOffOnUI.value) return;
      const goingNext = event.translationX < 0;
      const allowed = goingNext ? canNext.value === 1 : canPrev.value === 1;
      translateX.set(allowed ? event.translationX : 0);
    },
    onDeactivate: (event) => {
      if (isAnimating.value || event.canceled) return;

      const distance = Math.abs(event.translationX);
      const velocity = Math.abs(event.velocityX);
      const passed =
        distance >= SWIPE_DISTANCE || velocity >= SWIPE_VELOCITY;

      if (!passed) {
        translateX.set(
          withTiming(0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          }),
        );
        return;
      }

      const direction: SwipeDirection =
        event.translationX < 0 ? "next" : "previous";
      const allowed = direction === "next" ? canNext.value : canPrev.value;

      if (!allowed) {
        runOnJS(callRejectSwipe)();
        return;
      }

      if (motionOffOnUI.value) {
        translateX.set(0);
        runOnJS(swapNow)(direction);
        return;
      }

      isAnimating.set(true);
      // Same ending as the tab button: from wherever the finger let go, the
      // page drifts a little further and fades; the new one fades in.
      const exitX = event.translationX + (direction === "next" ? -SOFT_SHIFT : SOFT_SHIFT);
      fade.set(withTiming(0, { duration: SOFT_OUT_MS, easing: Easing.out(Easing.quad) }));
      translateX.set(
        withTiming(
          exitX,
          {
            duration: SOFT_OUT_MS,
            easing: Easing.out(Easing.quad),
          },
          (finished) => {
            if (!finished) {
              fade.set(1);
              isAnimating.set(false);
              return;
            }
            runOnJS(callCommitSoft)(direction);
          },
        ),
      );
    },
    onFinalize: (event) => {
      if (event.canceled && !isAnimating.value) {
        translateX.set(
          withTiming(0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          }),
        );
      }
    },
  });

  // Stable context identity — avoid re-renders from inline onSwipe props.
  const swipeContext = useMemo(
    (): ScreenSwipeContextValue => ({ translateX, fade }),
    [fade, translateX],
  );

  // Android 0.85+ defaults nested scrolling on, which can leave the refresh
  // spinner on screen after the pull ends.
  const nestedScrollEnabled = Platform.OS === "android" ? false : undefined;
  const refreshControl = onRefresh ? (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor={colors.accentText}
      colors={[colors.accentText]}
      progressBackgroundColor={scheme === "dark" ? colors.deep : colors.white}
      progressViewOffset={refreshOffset}
    />
  ) : undefined;

  const scrollContent = onSwipe ? (
    <ScreenSwipeContext.Provider value={swipeContext}>
      <ScreenSwipeGestureContext.Provider value={listPan}>
        {flow}
      </ScreenSwipeGestureContext.Provider>
    </ScreenSwipeContext.Provider>
  ) : (
    flow
  );

  const swipeEdgeTop = pinning ? (pinnedInset ?? 0) : 0;
  const swipeEdgeBottom = tabBarInset ? tabBar.height + dockBottom : 0;
  const swipeScroll = useMemo<ScreenScroll>(
    () => ({
      ref: swipeScrollRef,
      offset: swipeScrollOffset,
      contentHeight: swipeContentHeight,
      edgeTop: swipeEdgeTop,
      edgeBottom: swipeEdgeBottom,
    }),
    [swipeContentHeight, swipeEdgeBottom, swipeEdgeTop, swipeScrollOffset, swipeScrollRef],
  );

  const swipeBody = (
    <View style={{ flex: 1, width: "100%" }}>
      {/* A plain ScrollView, not gesture-handler's: when a text field's
          long-press asks parents to let go of the touch, the gesture-handler
          scroll view cancels the touch and selection never opens. (Reanimated's
          Animated.ScrollView is the plain one, animated so a dragged row can
          scroll it from the UI thread.)
          enableContextMenu keeps the browser's copy/paste menu on web. */}
      <GestureDetector gesture={listPan} enableContextMenu>
        <Animated.ScrollView
          ref={swipeScrollRef}
          style={{ flex: 1, width: "100%" }}
          scrollEnabled={scrollEnabled}
          onContentSizeChange={(_width, height) => swipeContentHeight.set(height)}
          removeClippedSubviews={false}
          contentContainerStyle={{
            width: "100%",
            paddingHorizontal: spacing.screen,
            paddingTop: pinnedInset ?? (top ? spacing.lg : spacing.sm),
            paddingBottom: tabBarInset ? (fab ? 160 : 128) : 40,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled={nestedScrollEnabled}
          refreshControl={refreshControl}
        >
          <ScreenScrollContext.Provider value={swipeScroll}>
            {scrollContent}
          </ScreenScrollContext.Provider>
        </Animated.ScrollView>
      </GestureDetector>
    </View>
  );

  const listBody = (
    <View style={{ flex: 1, width: "100%" }}>
      {onSwipe ? (
        <GestureDetector gesture={listPan} enableContextMenu>
          <View style={{ flex: 1, width: "100%" }} collapsable={false}>
            {scrollContent}
          </View>
        </GestureDetector>
      ) : (
        flow
      )}
    </View>
  );

  const body = (
    <SafeAreaView
      className="flex-1 bg-cove-ice"
      style={{ backgroundColor: colors.ice }}
      edges={safeTop && !top ? ["top"] : []}
    >
      <GlassBackdrop onGlassTag={setBackdropTag} />
      {bandHeader ? (
        <View style={styles.bandHeader}>
          <PinnedHeaderProvider value="band">{bandHeader}</PinnedHeaderProvider>
        </View>
      ) : top && !pinning ? (
        <View style={{ zIndex: 2 }}>{top}</View>
      ) : null}
      {/* In a tab, what is under the header fades with the tab switch. The
          background, the backdrop and the band above stay as they are. */}
      <TabFadeBody>
      {virtualized ? (
        listBody
      ) : scroll ? (
        onSwipe ? (
          swipeBody
        ) : scrollY ? (
          <Animated.ScrollView
            style={{ flex: 1 }}
            scrollEnabled={scrollEnabled}
            removeClippedSubviews={false}
            contentContainerStyle={{
              paddingHorizontal: spacing.screen,
              paddingTop: pinnedInset ?? (top ? spacing.lg : spacing.sm),
              paddingBottom: tabBarInset ? (fab ? 160 : 128) : 40,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={nestedScrollEnabled}
            refreshControl={refreshControl}
            onScroll={trackScroll}
            scrollEventThrottle={16}
          >
            {flow}
          </Animated.ScrollView>
        ) : (
        <ScrollView
          className="flex-1"
          scrollEnabled={scrollEnabled}
          removeClippedSubviews={false}
          contentContainerClassName={padding}
          // Under a pinned header the content starts below it. Spread, so the
          // prop does not exist at all on every other page.
          {...(pinnedInset === null ? null : { contentContainerStyle: { paddingTop: pinnedInset } })}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled={nestedScrollEnabled}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.accentText}
                colors={[colors.accentText]}
                progressBackgroundColor={scheme === "dark" ? colors.deep : colors.white}
                progressViewOffset={refreshOffset}
              />
            ) : undefined
          }
        >
          {flow}
        </ScrollView>
        )
      ) : (
        <View
          className={`flex-1 ${padding}`}
          {...(pinnedInset === null ? null : { style: { paddingTop: pinnedInset } })}
        >
          {flow}
        </View>
      )}
      </TabFadeBody>
    </SafeAreaView>
  );

  const overlay = (
    <>
      {pinning ? (
        // First, so everything else that floats over the page is above it.
        <View
          ref={pinnedRef}
          collapsable={false}
          onLayout={(event) => notePinnedHeight(event.nativeEvent.layout.height)}
          style={styles.pinnedHeader}
        >
          {/* It shows its own page, also while another page has the focus. */}
          <PageGlassScope tag={glassTag}>
            <HeaderPane />
            <PinnedHeaderProvider value="glass">{glassHeader}</PinnedHeaderProvider>
          </PageGlassScope>
        </View>
      ) : null}
      {overlayLayer}
      {floating ? (
        <View
          pointerEvents="box-none"
          className={`absolute inset-x-0 ${fab ? "bottom-40" : "bottom-28"} items-center px-4`}
          style={floatingAboveDock}
        >
          {floating}
        </View>
      ) : null}
      {fab}
      {dock ? (
        <View
          pointerEvents="box-none"
          className={dockBesideTabBar ? "absolute" : "absolute inset-x-4"}
          onLayout={(event) => setDockHeight(event.nativeEvent.layout.height)}
          style={[
            { bottom: dockBottom, zIndex: 30 },
            dockBesideStyle,
            dockBesideTabBar ? { height: tabBar.height } : null,
          ]}
        >
          {dock}
        </View>
      ) : null}
    </>
  );

  // Glass on this page always shows this page, also while it fades out and
  // another page already has the focus: a button that is part of the page is
  // then turned down by its own page and shows the background instead, rather
  // than the incoming page.
  return (
    <PageGlassScope tag={glassTag}>
      <BackdropGlassScope tag={backdropTag}>
        <View style={{ flex: 1 }}>
          <TabBlurSurface onGlassTag={setGlassTag}>
            <PinnedHeaderRoomProvider
              value={pinnedInset === null ? null : { space: pinnedInset, refreshOffset }}
            >
              {body}
            </PinnedHeaderRoomProvider>
          </TabBlurSurface>
          {overlay}
        </View>
      </BackdropGlassScope>
    </PageGlassScope>
  );
}

const styles = StyleSheet.create({
  bandHeader: {
    zIndex: 2,
    // Not for scrolling: with it the header is measured the way it is inside
    // the scrolling page, by its content alone. Measured against the height of
    // the screen instead, a header row that says `flex-1` collapses to nothing.
    overflow: "scroll",
  },
  pinnedHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
});
