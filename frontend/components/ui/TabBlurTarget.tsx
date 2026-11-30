import { BlurTargetView } from "expo-blur";
import { useIsFocused } from "expo-router";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Platform } from "react-native";
import type { ViewHandle } from "@/lib/native-refs";
import {
  LiquidGlassTarget,
  liquidGlassAvailable,
  useGlassTargetTag,
} from "@/modules/liquid-glass/src";

type TabBlurContextValue = {
  target: RefObject<ViewHandle | null> | null;
  setTarget: (target: RefObject<ViewHandle | null>) => void;
  /** The same page, for glass surfaces that bend it (Android 13+). */
  glassTarget: RefObject<ViewHandle | null> | null;
  setGlassTarget: (target: RefObject<ViewHandle | null>) => void;
  /** That page's native tag, which is what a glass surface is given. */
  glassTag: number | null;
};

const TabBlurContext = createContext<TabBlurContextValue>({
  target: null,
  setTarget: () => {},
  glassTarget: null,
  setGlassTarget: () => {},
  glassTag: null,
});

export function TabBlurProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<RefObject<ViewHandle | null> | null>(null);
  const [glassTarget, setGlassTarget] = useState<RefObject<ViewHandle | null> | null>(null);
  const glassTag = useGlassTargetTag(glassTarget);
  const value = useMemo(
    () => ({ target, setTarget, glassTarget, setGlassTarget, glassTag }),
    [target, glassTarget, glassTag],
  );
  return <TabBlurContext.Provider value={value}>{children}</TabBlurContext.Provider>;
}

export function useTabBlurTarget() {
  return useContext(TabBlurContext).target;
}

/** The focused page as a glass target. Null where liquid glass is not available. */
export function useTabGlassTarget() {
  return useContext(TabBlurContext).glassTarget;
}

/**
 * One page's own glass target, for surfaces that belong to that page (its
 * pinned header). Undefined outside such a scope.
 */
const PageGlassTagContext = createContext<number | null | undefined>(undefined);

/** Glass surfaces inside show this page, whichever page has the focus. */
export function PageGlassScope({ tag, children }: { tag: number | null; children: ReactNode }) {
  return <PageGlassTagContext.Provider value={tag}>{children}</PageGlassTagContext.Provider>;
}

/**
 * The native tag of the page a glass surface shows, for its `targetTag`: the
 * page it belongs to inside a PageGlassScope, the focused page everywhere else.
 */
export function useTabGlassTag() {
  const page = useContext(PageGlassTagContext);
  const focused = useContext(TabBlurContext).glassTag;
  return page === undefined ? focused : page;
}

/**
 * The page's background as a glass target of its own (see GlassBackdrop). A
 * glass button that is part of the page cannot show the page it sits in; it
 * shows this instead. Null where there is none.
 */
const BackdropGlassTagContext = createContext<number | null>(null);

export function BackdropGlassScope({ tag, children }: { tag: number | null; children: ReactNode }) {
  return <BackdropGlassTagContext.Provider value={tag}>{children}</BackdropGlassTagContext.Provider>;
}

export function useBackdropGlassTag() {
  return useContext(BackdropGlassTagContext);
}

export function TabBlurSurface({
  children,
  onGlassTag,
}: {
  children: ReactNode;
  /** Told this page's own glass target tag once it is on screen (a state setter). */
  onGlassTag?: (tag: number | null) => void;
}) {
  const ref = useRef<ViewHandle>(null);
  const glassRef = useRef<ViewHandle>(null);
  const focused = useIsFocused();
  const { setTarget, setGlassTarget } = useContext(TabBlurContext);
  const ownGlassTag = useGlassTargetTag(liquidGlassAvailable ? glassRef : null);

  useLayoutEffect(() => {
    if (Platform.OS !== "android" || !focused) return;
    setTarget(ref);
    if (liquidGlassAvailable) setGlassTarget(glassRef);
  }, [focused, setTarget, setGlassTarget]);

  useEffect(() => {
    onGlassTag?.(ownGlassTag);
  }, [onGlassTag, ownGlassTag]);

  if (Platform.OS !== "android") return children;

  return (
    <BlurTargetView ref={ref} collapsable={false} style={{ flex: 1 }}>
      {/* Always there on phones that can draw glass, whatever the setting says:
          adding or removing it would rebuild the whole page. */}
      <LiquidGlassTarget ref={glassRef} style={{ flex: 1 }}>
        {children}
      </LiquidGlassTarget>
    </BlurTargetView>
  );
}
