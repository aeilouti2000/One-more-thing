import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FloatingGlass, GlassLens, useGlassSurfaces } from "@/components/ui/LiquidSurfaces";
import { AppText } from "@/components/ui/AppText";
import { usePinnedHeaderMode } from "@/components/ui/PinnedHeader";
import { TabFadeView } from "@/components/ui/TabTransition";
import { headerActionStyle, iconSize, spacing } from "@/constants/theme";
import { SyncStatusButton } from "@/features/offline/components/sync-status-button";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";

/** Matches the settings icon frame so split panes share one header height. */
const SPLIT_HEADER_BODY = 56;
/** Cover pane hairline + antialias gap between fold headers. */
const SPLIT_COVER = StyleSheet.hairlineWidth + 1;

type ScreenHeaderProps = {
  title?: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  icon?: ReactNode;
  right?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  compact?: boolean;
  /**
   * Fold master–detail: which horizontal edge meets the other pane.
   * Locks height and paints over the divider so headers read as one band.
   */
  splitJoin?: "start" | "end";
};

export function ScreenHeader({
  title,
  subtitle,
  showBack = false,
  onBack,
  icon,
  right,
  footer,
  children,
  flush = true,
  compact = false,
  splitJoin,
}: ScreenHeaderProps) {
  const { colors, glass, scheme } = useTheme();
  const { isRTL, t } = useI18n();
  const insets = useSafeAreaInsets();
  // Glass has no band: the title sits straight on the page's backdrop.
  const band = glass ? "" : scheme === "dark" ? "bg-cove-deep" : "bg-cove-accent";
  const headerFg = scheme === "dark" ? colors.ink : colors.onAccent;
  const backAction = headerActionStyle(scheme, colors);
  const padTop = (compact ? spacing.lg : spacing.xl) + insets.top;
  const padBottom = compact ? spacing.lg : 28;
  const split = Boolean(splitJoin);
  // How the page shell holds this header at the top of the screen, if it
  // does (see PinnedHeader). Held there it spans the screen by itself, so it
  // does not reach out of the page's padding, and the gap under it belongs to
  // the page. "band": the same band as when it scrolls with the page.
  // "glass": it lies on a pane of glass, which is its band; the glass theme's
  // own header is a little shorter there.
  const pinned = usePinnedHeaderMode();
  // Glass sheets on: the header's round buttons are clear lenses. Pinned on
  // its pane of glass it floats over the page, so they show the page behind.
  const floating = pinned === "glass";
  const lens = useGlassSurfaces(floating);

  return (
    <FloatingGlass on={floating}>
      <View
        className={
          pinned === "glass"
            ? glass
              ? "px-4"
              : `px-4 ${compact ? "pb-4" : "pb-7"}`
            : pinned === "band"
              ? `overflow-hidden px-4 ${compact ? "pb-4" : "pb-7"} ${band}`
              : `overflow-hidden px-4 ${compact ? "pb-4" : "mb-6 pb-7"} ${band}`
        }
        style={
          pinned === "glass"
            ? glass
              ? { paddingTop: padTop, paddingBottom: spacing.lg }
              : { paddingTop: padTop }
            : pinned === "band"
              ? { paddingTop: padTop }
              : {
                paddingTop: padTop,
                ...(flush ? { marginTop: -spacing.sm } : null),
                ...(flush || split
                  ? {
                      marginLeft: -(
                        (flush ? spacing.screen : 0) +
                        (splitJoin === "start" ? SPLIT_COVER : 0)
                      ),
                      marginRight: -(
                        (flush ? spacing.screen : 0) +
                        (splitJoin === "end" ? SPLIT_COVER : 0)
                      ),
                    }
                  : null),
                ...(split
                  ? {
                      minHeight: padTop + SPLIT_HEADER_BODY + padBottom,
                      zIndex: 2,
                    }
                  : null),
              }
        }
      >
        {/* Header sits on accent/deep — keep status icons light. */}
        <StatusBar style="light" />

        {/* The header's text and buttons: in a tab they fade with the tab
            switch, while the band they sit on stays solid. A plain View
            everywhere else. */}
        <TabFadeView
          className={`flex-row justify-between gap-3 ${
            children || icon || split ? "items-center" : "items-start"
          }`}
          style={split ? { minHeight: SPLIT_HEADER_BODY } : undefined}
        >
          <View className="min-w-0 flex-1 flex-row items-center gap-3">
            {showBack ? (
              <Pressable
                onPress={() => (onBack ? onBack() : router.back())}
                accessibilityRole="button"
                accessibilityLabel={t("back")}
                className="h-10 w-10 items-center justify-center rounded-full active:opacity-80"
                style={{ backgroundColor: lens ? "transparent" : backAction.backgroundColor }}
              >
                <GlassLens />
                <Ionicons
                  name={isRTL ? "chevron-forward" : "chevron-back"}
                  size={iconSize.sm}
                  color={lens ? colors.ink : backAction.color}
                />
              </Pressable>
            ) : null}
            {icon ? (
              <View className="shrink-0" style={{ alignSelf: "center" }}>
                {icon}
              </View>
            ) : null}
            <View className="min-w-0 flex-1">
              {children ?? (
                <>
                  {title ? (
                    <AppText
                      className="text-3xl font-semibold tracking-tight"
                      style={{ color: headerFg }}
                    >
                      {title}
                    </AppText>
                  ) : null}
                  {subtitle ? (
                    <AppText
                      className="mt-1 text-base"
                      style={{ color: headerFg, opacity: 0.88 }}
                    >
                      {subtitle}
                    </AppText>
                  ) : null}
                </>
              )}
            </View>
          </View>
          {/* Only there while offline or while changes wait to be sent. */}
          <SyncStatusButton />
          {right}
        </TabFadeView>
        {footer ? <TabFadeView className="mt-4">{footer}</TabFadeView> : null}
      </View>
    </FloatingGlass>
  );
}
