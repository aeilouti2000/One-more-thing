import { Ionicons } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useReducedMotion } from "react-native-reanimated";
import { RequireSession } from "@/features/auth/components/require-session";
import { GlassTabBar } from "@/components/ui/GlassTabBar";
import { TabBarVisibility, useTabBarVisibility } from "@/components/ui/TabBarVisibility";
import {
  handOverTabScene,
  solidTabScene,
  TabScene,
  TabSwitchScope,
} from "@/components/ui/TabTransition";
import { useWideLayout } from "@/hooks/use-wide-layout";
import { TAB_SWITCH_MS, tabHandOverEasing } from "@/lib/tab-transition";
import { useI18n } from "@/providers/LanguageProvider";
import { useMotionOff } from "@/providers/MotionProvider";
import { useTheme } from "@/providers/ThemeProvider";

export default function TabsLayout() {
  return (
    <TabBarVisibility>
      <TabScreens />
    </TabBarVisibility>
  );
}

/** Hide the tab bar on settings / home subpages on phone only; fold keeps the bar. */
function useSettingsSectionOpen() {
  const pathname = usePathname();
  const wide = useWideLayout();
  if (wide) return false;
  return pathname.startsWith("/settings/") || pathname.startsWith("/home/");
}

function TabScreens() {
  const { hidden } = useTabBarVisibility();
  const settingsSectionOpen = useSettingsSectionOpen();
  const { t } = useI18n();
  const { colors } = useTheme();
  const motionOff = useMotionOff();
  const wide = useWideLayout();
  // On phones the phone's own "remove animations" setting counts as off too:
  // the pages' content follows it, and the two have to agree.
  const systemStill = useReducedMotion();
  const still = motionOff || systemStill;

  return (
    <RequireSession requireHome>
      <Tabs
        tabBar={(props) => (
          <GlassTabBar {...props} hidden={hidden || settingsSectionOpen} />
        )}
        // The move between tabs is a fade through (see TabTransition): each
        // page fades its own content, and the header band stays solid.
        layout={({ state, children }) => (
          <TabSwitchScope open={state.routes[state.index]?.name ?? null}>{children}</TabSwitchScope>
        )}
        screenLayout={({ route, children }) => <TabScene name={route.name}>{children}</TabScene>}
        screenOptions={{
          headerShown: false,
          // Phones: the navigator's own transition no longer fades a whole
          // page. It only passes the screen from one page to the other, part
          // of the way through the switch.
          // Animations off: no page is hidden at all. The old page stays
          // until the navigator takes it off the screen, which is the swap.
          // Unfolded layout: a quick cross-fade between tabs, as it always was
          // (the header band scrolls inside the page there); with animations
          // off the fade stays and only its length drops to 0.
          // Switching to "none" while tabs are mounted leaves a faded-out tab blank.
          animation: "fade",
          ...(wide ? null : { sceneStyleInterpolator: still ? solidTabScene : handOverTabScene }),
          transitionSpec: {
            animation: "timing",
            config: wide
              ? { duration: motionOff ? 0 : 160 }
              : still
                ? { duration: 0 }
                : { duration: TAB_SWITCH_MS, easing: tabHandOverEasing },
          },
          sceneStyle: { backgroundColor: colors.ice },
        }}
      >
        <Tabs.Screen
          name="items"
          options={{
            title: t("tabItems"),
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "list" : "list-outline"}
                size={size}
                color={color as string}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="history"
          options={{
            title: t("tabHistory"),
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "time" : "time-outline"}
                size={size}
                color={color as string}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="home"
          options={{
            title: t("tabHome"),
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "home" : "home-outline"}
                size={size}
                color={color as string}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: t("tabSettings"),
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "settings" : "settings-outline"}
                size={size}
                color={color as string}
              />
            ),
          }}
        />
      </Tabs>
    </RequireSession>
  );
}
