import { useState } from "react";
import { Linking, View } from "react-native";
import { AppButton } from "@/components/ui/AppButton";
import { AppLogo } from "@/components/ui/AppLogo";
import { GlassBackdrop } from "@/components/ui/GlassBackdrop";
import { AppText } from "@/components/ui/AppText";
import {
  BackdropGlassScope,
  PageGlassScope,
} from "@/components/ui/TabBlurTarget";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";

type ForceUpdateProps = {
  downloadUrl: string | null;
  /** When set, the update is optional and a "Later" button calls this. */
  onLater?: () => void;
};

export function ForceUpdate({ downloadUrl, onLater }: ForceUpdateProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  // The background alone, for the glass buttons on it (see BackdropGlassScope).
  // No page: over the app (an optional update) the page under this screen is
  // hidden by it and must not show through its buttons.
  const [backdropTag, setBackdropTag] = useState<number | null>(null);

  return (
    <PageGlassScope tag={null}>
      <BackdropGlassScope tag={backdropTag}>
        <View
          className="flex-1 items-center justify-center px-8"
          style={{ backgroundColor: colors.ice }}
        >
          <GlassBackdrop onGlassTag={setBackdropTag} />
          <AppLogo size={88} />
          <AppText className="mt-6 text-center text-2xl font-semibold text-cove-ink">
            {t(onLater ? "updateAvailable" : "updateRequired")}
          </AppText>
          <AppText className="mt-3 text-center text-base leading-6 text-cove-muted">
            {t(onLater ? "updateAvailableBody" : "updateRequiredBody")}
          </AppText>
          <View className="mt-8 w-full max-w-sm gap-3">
            {downloadUrl ? (
              <AppButton
                label={t("updateNow")}
                onPress={() =>
                  void Linking.openURL(downloadUrl).catch(() => undefined)
                }
              />
            ) : null}
            {onLater ? (
              <AppButton
                label={t("updateLater")}
                variant="ghost"
                onPress={onLater}
              />
            ) : null}
          </View>
        </View>
      </BackdropGlassScope>
    </PageGlassScope>
  );
}
