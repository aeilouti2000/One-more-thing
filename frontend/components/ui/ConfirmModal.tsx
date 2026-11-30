import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { AppText } from "@/components/ui/AppText";
import {
  FloatedCard,
  FloatedCardHeader,
} from "@/components/ui/FloatedCard";
import { FormMessage } from "@/components/ui/FormMessage";
import { GlassLens, useGlassThemeLiquid } from "@/components/ui/LiquidSurfaces";
import { withAlpha } from "@/constants/theme";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";

const SHEET_BUTTON_RADIUS = 16;

type ConfirmModalProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  icon?: keyof typeof Ionicons.glyphMap;
  error?: string | null;
  loading?: boolean;
  alert?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  icon = "warning-outline",
  error,
  loading = false,
  alert = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const { colors, scheme } = useTheme();
  const { isRTL } = useI18n();
  const danger = scheme === "dark" ? "#F07178" : "#C2414A";
  // Glass theme: lens buttons, red in the confirm, the theme colour in an alert's OK.
  const lens = useGlassThemeLiquid();

  return (
    <BottomSheet visible={visible} onClose={onCancel} locked={loading}>
        <FloatedCard>
          <FloatedCardHeader
            title={title}
            icon={icon}
            iconTone="danger"
            accent={false}
            className="mb-3"
          />

          <AppText
            className="mb-1 text-sm leading-5"
            style={{
              color: colors.muted,
              textAlign: isRTL ? "right" : "left",
            }}
          >
            {message}
          </AppText>

          {children}

          <FormMessage message={error} />

          {alert ? (
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              className="mt-5 h-[52px] items-center justify-center px-4 active:opacity-80"
              style={{
                backgroundColor: lens ? "transparent" : colors.accent,
                borderRadius: SHEET_BUTTON_RADIUS,
              }}
            >
              <GlassLens radius={SHEET_BUTTON_RADIUS} tone="accent" />
              <AppText
                className="text-sm font-semibold"
                style={{ color: lens ? colors.ink : colors.onAccent }}
              >
                {cancelLabel}
              </AppText>
            </Pressable>
          ) : (
            <View className="mt-5 gap-3">
              <Pressable
                disabled={loading}
                onPress={onConfirm}
                accessibilityRole="button"
                accessibilityState={{ disabled: loading, busy: loading }}
                className="h-[52px] items-center justify-center px-4 active:opacity-80"
                style={{
                  backgroundColor: lens ? "transparent" : danger,
                  borderRadius: SHEET_BUTTON_RADIUS,
                }}
              >
                <GlassLens radius={SHEET_BUTTON_RADIUS} tone="danger" />
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <AppText className="text-[15px] font-semibold text-white">
                    {confirmLabel}
                  </AppText>
                )}
              </Pressable>
              <Pressable
                disabled={loading}
                onPress={onCancel}
                accessibilityRole="button"
                accessibilityState={{ disabled: loading }}
                className="h-[52px] items-center justify-center px-4 active:opacity-70"
                style={{
                  borderRadius: SHEET_BUTTON_RADIUS,
                  borderWidth: lens ? 0 : 1.5,
                  borderColor:
                    scheme === "dark" ? withAlpha(colors.white, 0.22) : withAlpha("#12141A", 0.18),
                }}
              >
                <GlassLens radius={SHEET_BUTTON_RADIUS} />
                <AppText className="text-[15px] font-semibold" style={{ color: colors.ink }}>
                  {cancelLabel}
                </AppText>
              </Pressable>
            </View>
          )}
        </FloatedCard>
    </BottomSheet>
  );
}
