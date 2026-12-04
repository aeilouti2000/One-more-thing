import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  StyleSheet,
  View,
  type Animated as CoreAnimated,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassBackdrop } from "@/components/ui/GlassBackdrop";
import { useLiquidGlassOn } from "@/components/ui/LiquidSurfaces";
import { bandTintOver, spacing } from "@/constants/theme";
import { useWideLayout } from "@/hooks/use-wide-layout";
import {
  switchTabPages,
  TAB_ARRIVING,
  TAB_HAND_OVER_RANGE,
  TAB_HIDDEN,
  TAB_RETURNING,
  TAB_SHOWN,
  TAB_SOLID_RANGE,
  TAB_SWITCH_MS,
  tabContentAt,
  tabZoomAt,
  type TabPage,
} from "@/lib/tab-transition";
import { useMotionOff } from "@/providers/MotionProvider";
import { useTheme } from "@/providers/ThemeProvider";

/**
 * Moving between the bottom tabs (see `lib/tab-transition.ts` for the idea,
 * the timing and the rules).
 *
 * The tab navigator's own transition can only fade a whole page, header band
 * and background included, which is what turned the band pale. Here it only
 * decides which of the two pages is on screen (`handOverTabScene`), and the
 * pages fade their own content:
 *  - `TabSwitchScope` is around the whole navigator. It owns the clock and
 *    plays each switch.
 *  - `TabScene` is around everything of one tab and owns that tab's page.
 *  - `TabFadeBody` (in `Screen`) fades and grows what is under the header.
 *  - `TabFadeView` (in `ScreenHeader`) fades the header's text and buttons.
 * Bands, glass panes and backgrounds are in none of them, so they stay solid.
 *
 * Outside the tabs none of this exists: a page that is not in a `TabScene`
 * gets the same views as before.
 */

/** One tab's page, as values the animation thread reads (see `TabPage`). */
type TabSceneValues = {
  role: SharedValue<number>;
  from: SharedValue<number>;
  zoomFrom: SharedValue<number>;
};

type TabScope = {
  /** How far the switch that is playing has got, in ms. Rests at the end. */
  clock: SharedValue<number>;
  /** The tabs that have a page, by name. */
  scenes: Map<string, TabSceneValues>;
  /** The tab that was open when the tabs first appeared. */
  first: string | null;
  /** False where nothing is to fade (animations off, the unfolded layout). */
  fades: boolean;
};

/** Null: not inside the tab navigator. */
const TabScopeContext = createContext<TabScope | null>(null);
/** A page's own values and the clock. Null: this page is not inside a tab (nothing fades). */
const TabSceneContext = createContext<(TabSceneValues & { clock: SharedValue<number> }) | null>(
  null,
);

function readPage(scene: TabSceneValues): TabPage {
  "worklet";
  return { role: scene.role.value, from: scene.from.value, zoomFrom: scene.zoomFrom.value };
}

function writePage(scene: TabSceneValues, page: TabPage) {
  "worklet";
  scene.from.value = page.from;
  scene.zoomFrom.value = page.zoomFrom;
  scene.role.value = page.role;
}

/** All of it in one go, so both pages change on the same frame. */
function playTabSwitch(
  clock: SharedValue<number>,
  prev: TabSceneValues | null,
  next: TabSceneValues,
  others: TabSceneValues[],
) {
  "worklet";
  const plan = switchTabPages({
    t: clock.value,
    prev: prev ? readPage(prev) : null,
    next: readPage(next),
  });
  if (plan.others) {
    for (const other of others) writePage(other, plan.others);
  }
  writePage(next, plan.next);
  if (prev && plan.prev) writePage(prev, plan.prev);
  if (plan.restart) {
    clock.value = 0;
    clock.value = withTiming(TAB_SWITCH_MS, { duration: TAB_SWITCH_MS, easing: Easing.linear });
  }
}

/** The open tab's page is whole, or on its way to being whole. Never anything else. */
function settleTabPage(open: TabSceneValues) {
  "worklet";
  const role = open.role.value;
  if (role !== TAB_ARRIVING && role !== TAB_RETURNING) open.role.value = TAB_SHOWN;
}

/**
 * Where nothing fades, every page is whole all the time. The navigator alone
 * swaps them, so a page can never be seen empty, not even for one frame.
 */
function showTabPages(pages: TabSceneValues[]) {
  "worklet";
  for (const page of pages) page.role.value = TAB_SHOWN;
}

/** The standard page header: its top padding, its row and its bottom padding (see ScreenHeader). */
const HEADER_ROW = 56;
const HEADER_PAD_BOTTOM = 24.5;
/** As LiquidSurfaces' header pane in the dark theme. */
const DARK_PANE_OPACITY = 0.55;

/**
 * Behind the tab pages: an empty page, with a header band and nothing under
 * it. It is never seen in an ordinary switch, because one of the two pages
 * always covers it. It is what shows instead of a bare screen if, for a few
 * frames, neither does: after tabs tapped faster than the pages can follow.
 *
 * Phones only. In the unfolded layout the pages fade over one another and
 * their bands do not span the screen, so a band behind them would show
 * through.
 */
function TabsBackdrop() {
  const { colors, glass, scheme, wallpaper } = useTheme();
  const insets = useSafeAreaInsets();
  const liquid = useLiquidGlassOn();
  const wide = useWideLayout();
  if (wide) return null;
  // The glass theme's page has no band, only its backdrop; so does a page over the wallpaper.
  if (glass || wallpaper) return <GlassBackdrop />;
  const band =
    scheme !== "dark"
      ? colors.accent
      : liquid
        ? bandTintOver(colors.deep, colors.ice, DARK_PANE_OPACITY)
        : colors.deep;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.ice }]}>
      <View
        style={{
          height: insets.top + spacing.xl + HEADER_ROW + HEADER_PAD_BOTTOM,
          backgroundColor: band,
        }}
      />
    </View>
  );
}

/**
 * Around the whole tab navigator: give it to the navigator as `layout`, with
 * the name of the navigator's open tab. It plays the switch whenever that
 * name changes.
 *
 * Each tab navigator has its own (a second one can be opened over the first,
 * from a notification), so nothing here is shared between them.
 */
export function TabSwitchScope({ open, children }: { open: string | null; children: ReactNode }) {
  const motionOff = useMotionOff();
  const systemStill = useReducedMotion();
  const wide = useWideLayout();
  // Animations off (the app's setting, or the phone's own): the pages swap at
  // once. The unfolded layout keeps its plain cross-fade, as it always was.
  const fades = !motionOff && !systemStill && !wide;

  const clock = useSharedValue(TAB_SWITCH_MS);
  const [scenes] = useState(() => new Map<string, TabSceneValues>());
  const [first] = useState(open);
  // The open tab and the one that was open before it: the page being left.
  const [tabs, setTabs] = useState<{ open: string | null; last: string | null }>({
    open,
    last: null,
  });
  if (tabs.open !== open) setTabs({ open, last: tabs.open });

  // Right after the navigator has started its own part (its effect runs just
  // before this one), so the two run side by side, and after the new page's
  // views are ready to be moved.
  const played = useRef<string | null>(null);
  useEffect(() => {
    if (tabs.open === null) return;
    const next = scenes.get(tabs.open);
    if (!next) return;
    const switched = played.current !== tabs.open;
    played.current = tabs.open;
    if (!fades) {
      runOnUI(showTabPages)([...scenes.values()]);
      return;
    }
    if (!switched) {
      // Not a switch: the setting or the layout changed under the open tab.
      runOnUI(settleTabPage)(next);
      return;
    }
    const prev = tabs.last === null ? undefined : scenes.get(tabs.last);
    const others: TabSceneValues[] = [];
    for (const [name, scene] of scenes) {
      if (name !== tabs.open && name !== tabs.last) others.push(scene);
    }
    runOnUI(playTabSwitch)(clock, prev ?? null, next, others);
  }, [tabs, fades, clock, scenes]);

  const scope = useMemo(() => ({ clock, scenes, first, fades }), [clock, scenes, first, fades]);

  return (
    <TabScopeContext.Provider value={scope}>
      <TabsBackdrop />
      {children}
    </TabScopeContext.Provider>
  );
}

/** Everything of one tab. Give it to the tab navigator as `screenLayout`. */
export function TabScene({ name, children }: { name: string; children: ReactNode }) {
  const scope = useContext(TabScopeContext);
  // The page the tabs open on is simply there, and so is every page where
  // nothing fades. Any other page is drawn for the first time because its tab
  // is being opened: it starts with no content and the switch brings it in.
  const [startsShown] = useState(() => !scope || name === scope.first || !scope.fades);
  const role = useSharedValue(startsShown ? TAB_SHOWN : TAB_HIDDEN);
  const from = useSharedValue(startsShown ? 1 : 0);
  const zoomFrom = useSharedValue(1);
  const values = useMemo(() => ({ role, from, zoomFrom }), [role, from, zoomFrom]);

  const scenes = scope?.scenes;
  useLayoutEffect(() => {
    if (!scenes) return;
    scenes.set(name, values);
    return () => {
      if (scenes.get(name) === values) scenes.delete(name);
    };
  }, [scenes, name, values]);

  const clock = scope?.clock;
  const scene = useMemo(() => (clock ? { ...values, clock } : null), [values, clock]);

  return <TabSceneContext.Provider value={scene}>{children}</TabSceneContext.Provider>;
}

function SceneBody({
  scene,
  children,
}: {
  scene: TabSceneValues & { clock: SharedValue<number> };
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const page = readPage(scene);
    const t = scene.clock.value;
    return { opacity: tabContentAt(page, t), transform: [{ scale: tabZoomAt(page, t) }] };
  });
  return (
    // Faded as one picture. Without this each card fades by itself and the
    // shadow under it shows through as a grey frame.
    <Animated.View needsOffscreenAlphaCompositing style={[styles.fill, style]}>
      {children}
    </Animated.View>
  );
}

/**
 * Around what is under a page's header (the scrolling part). In a tab it
 * fades and grows with the tab switch; anywhere else it is not there at all.
 */
export function TabFadeBody({ children }: { children: ReactNode }) {
  const scene = useContext(TabSceneContext);
  if (!scene) return children;
  return <SceneBody scene={scene}>{children}</SceneBody>;
}

function SceneFadeView({
  scene,
  style,
  ...rest
}: ViewProps & { scene: TabSceneValues & { clock: SharedValue<number> } }) {
  const fade = useAnimatedStyle(() => ({
    opacity: tabContentAt(readPage(scene), scene.clock.value),
  }));
  return <Animated.View {...rest} style={[style, fade]} />;
}

/**
 * A View whose content fades with the tab switch when it is in a tab (the
 * header's text and buttons). Anywhere else it is a plain View.
 */
export function TabFadeView(props: ViewProps) {
  const scene = useContext(TabSceneContext);
  if (!scene) return <View {...props} />;
  return <SceneFadeView scene={scene} {...props} />;
}

type TabSceneStyle = { sceneStyle: CoreAnimated.WithAnimatedValue<StyleProp<ViewStyle>> };
type TabSceneProgress = { current: { progress: CoreAnimated.Value } };

/**
 * A `sceneStyleInterpolator` for the tab navigator that draws each page as
 * `range` says, from the navigator's value for that page. One style per
 * value, made once: the navigator asks again on every render.
 *
 * The opacity is tied to the navigator's value also where the answer is
 * always 1. A page view that the navigator has faded once keeps its last
 * opacity until something sets it again.
 */
function tabSceneStyle(range: { inputRange: number[]; outputRange: number[] }) {
  const made = new WeakMap<CoreAnimated.Value, TabSceneStyle>();
  return ({ current }: TabSceneProgress): TabSceneStyle => {
    let style = made.get(current.progress);
    if (!style) {
      style = { sceneStyle: { opacity: current.progress.interpolate(range) } };
      made.set(current.progress, style);
    }
    return style;
  };
}

/**
 * Phones, animations on: which of the two pages is on screen during a
 * switch. The page under is always drawn; the page over is cut in or out
 * part of the way through (`TAB_HAND_OVER_RANGE`).
 *
 * This part stays with the navigator's own value because that value starts
 * to move with the update that puts the new page on screen.
 */
export const handOverTabScene = tabSceneStyle(TAB_HAND_OVER_RANGE);

/** Phones, animations off: every page is simply drawn (`TAB_SOLID_RANGE`). */
export const solidTabScene = tabSceneStyle(TAB_SOLID_RANGE);

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
