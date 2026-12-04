import { Ionicons } from "@expo/vector-icons";
import { Directory, File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AppText } from "@/components/ui/AppText";
import { wallpaperSource } from "@/components/ui/Wallpaper";
import type { TranslationKey } from "@/constants/i18n";
import { glassBackdropStyle, withAlpha } from "@/constants/theme";
import { showToast } from "@/lib/toast";
import {
  BUILTIN_WALLPAPERS,
  WALLPAPER_STEPS,
  sameChoice,
  useWallpaperSettings,
  writeWallpaperSettings,
  type BuiltinWallpaper,
  type WallpaperChoice,
} from "@/lib/wallpaper";
import { useI18n } from "@/providers/LanguageProvider";
import { useMotionOff } from "@/providers/MotionProvider";
import { useTheme } from "@/providers/ThemeProvider";

const BUILTIN_LABELS: Record<BuiltinWallpaper, TranslationKey> = {
  ember: "wallpaperEmber",
  lagoon: "wallpaperLagoon",
  dusk: "wallpaperDusk",
};

const LEVEL_LABELS: TranslationKey[] = [
  "wallpaperLevel0",
  "wallpaperLevel1",
  "wallpaperLevel2",
  "wallpaperLevel3",
  "wallpaperLevel4",
];

/** Where the chosen photo is kept: the app's own folder, so the gallery copy can go. */
const WALLPAPER_FOLDER = "wallpaper";

/** The summary for the Appearance card. */
export function useWallpaperSummary(): string {
  const { t } = useI18n();
  const { choice } = useWallpaperSettings();
  if (choice.kind === "builtin") return t(BUILTIN_LABELS[choice.id]);
  if (choice.kind === "photo") return t("wallpaperPhoto");
  if (choice.kind === "theme") return t("wallpaperTheme");
  return t("wallpaperNone");
}

/**
 * Picks a photo from the gallery and keeps a copy in the app's folder. Null
 * when nothing was picked; "failed" when the copy could not be made.
 */
async function pickWallpaperPhoto(): Promise<string | null | "failed"> {
  // Android's photo picker needs no permission.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.9,
    exif: false,
  });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset?.uri) return null;
  try {
    const folder = new Directory(Paths.document, WALLPAPER_FOLDER);
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    // The picker's own file first: it may have re-encoded the photo (a HEIC
    // named photo comes back as a JPEG).
    const extension =
      /\.(\w{2,5})$/.exec(asset.uri)?.[1] ?? /\.(\w{2,5})$/.exec(asset.fileName ?? "")?.[1] ?? "jpg";
    // A new name each time: the picture cache knows files by name.
    const kept = new File(folder, `${Date.now()}.${extension}`);
    await new File(asset.uri).copy(kept);
    return kept.uri;
  } catch {
    return "failed";
  }
}

/** Removes kept photos other than `keep`, once the settings point at it. */
function removeOtherPhotos(keep: string) {
  try {
    const folder = new Directory(Paths.document, WALLPAPER_FOLDER);
    if (!folder.exists) return;
    for (const entry of folder.list()) {
      if (entry instanceof File && entry.uri !== keep) entry.delete();
    }
  } catch {
    // A leftover file is only space; the next pick tries again.
  }
}

/** What goes in the Wallpaper sheet. Every change shows at once on the page behind the sheet. */
export function WallpaperSettings() {
  const { t } = useI18n();
  const { scheme } = useTheme();
  const settings = useWallpaperSettings();
  const [picking, setPicking] = useState(false);
  // Two quick taps come before the re-render that shows `picking`.
  const pickingRef = useRef(false);
  const on = settings.choice.kind !== "none";

  const choose = (choice: WallpaperChoice) => {
    if (sameChoice(choice, settings.choice)) return;
    void Haptics.selectionAsync();
    writeWallpaperSettings({ choice });
  };

  const pickPhoto = async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    try {
      const uri = await pickWallpaperPhoto();
      if (uri === "failed") showToast(t("wallpaperPhotoFailed"));
      else if (uri) {
        writeWallpaperSettings({ choice: { kind: "photo", uri }, photo: uri });
        removeOtherPhotos(uri);
      }
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };

  return (
    <View className="gap-5">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingVertical: 4, paddingHorizontal: 2 }}
      >
        <Thumb
          label={t("wallpaperNone")}
          selected={settings.choice.kind === "none"}
          onPress={() => choose({ kind: "none" })}
        >
          <NoneThumb />
        </Thumb>
        <Thumb
          label={t("wallpaperTheme")}
          selected={settings.choice.kind === "theme"}
          onPress={() => choose({ kind: "theme" })}
        >
          <GlowThumb />
        </Thumb>
        {BUILTIN_WALLPAPERS.map((id) => (
          <Thumb
            key={id}
            label={t(BUILTIN_LABELS[id])}
            selected={settings.choice.kind === "builtin" && settings.choice.id === id}
            onPress={() => choose({ kind: "builtin", id })}
          >
            <PictureThumb choice={{ kind: "builtin", id }} />
          </Thumb>
        ))}
        {settings.photo ? (
          <Thumb
            label={t("wallpaperPhoto")}
            selected={settings.choice.kind === "photo"}
            onPress={() => choose({ kind: "photo", uri: settings.photo as string })}
          >
            <PictureThumb choice={{ kind: "photo", uri: settings.photo }} />
          </Thumb>
        ) : null}
        <Thumb
          label={t("wallpaperChoosePhoto")}
          selected={false}
          action
          busy={picking}
          onPress={() => void pickPhoto()}
        >
          <AddPhotoThumb busy={picking} />
        </Thumb>
      </ScrollView>

      {on ? (
        <View className="gap-4">
          {/* The colour glow is a smooth fade already: blurring it changes nothing. */}
          {settings.choice.kind !== "theme" ? (
            <StepSlider
              label={t("wallpaperBlur")}
              value={settings.blur}
              valueLabel={settings.blur === 0 ? t("wallpaperOff") : t(LEVEL_LABELS[settings.blur])}
              onChange={(blur) => writeWallpaperSettings({ blur })}
            />
          ) : null}
          <StepSlider
            label={t("wallpaperShade")}
            value={settings.shade}
            valueLabel={
              settings.shade === 0 && scheme === "dark" ? t("wallpaperOff") : t(LEVEL_LABELS[settings.shade])
            }
            onChange={(shade) => writeWallpaperSettings({ shade })}
          />
          <StepSlider
            label={t("wallpaperFrost")}
            value={settings.frost}
            valueLabel={t(LEVEL_LABELS[settings.frost])}
            onChange={(frost) => writeWallpaperSettings({ frost })}
          />
        </View>
      ) : null}
    </View>
  );
}

const THUMB_WIDTH = 62;
const THUMB_HEIGHT = 104;
const THUMB_RADIUS = 14;

function Thumb({
  label,
  selected,
  action = false,
  busy = false,
  onPress,
  children,
}: {
  label: string;
  selected: boolean;
  /** A button (add a photo), not one of the choices. */
  action?: boolean;
  busy?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={action ? "button" : "radio"}
      accessibilityState={action ? { busy } : { checked: selected }}
      accessibilityLabel={label}
      className="items-center gap-1.5 active:opacity-80"
    >
      <View
        style={{
          width: THUMB_WIDTH + 6,
          height: THUMB_HEIGHT + 6,
          borderRadius: THUMB_RADIUS + 3,
          borderWidth: 2,
          borderColor: selected ? colors.accentText : "transparent",
          padding: 1,
        }}
      >
        <View
          style={{
            flex: 1,
            borderRadius: THUMB_RADIUS,
            overflow: "hidden",
            borderWidth: 1,
            borderColor: withAlpha(colors.muted, 0.25),
          }}
        >
          {children}
        </View>
      </View>
      <AppText
        numberOfLines={1}
        className={`max-w-[72px] text-xs ${selected ? "font-semibold text-cove-accent-text" : "text-cove-muted"}`}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** "Theme color": the theme colour fading to near black. */
function GlowThumb() {
  const { accent } = useTheme();
  return <View style={[{ flex: 1 }, glassBackdropStyle(accent)]} />;
}

/** "None": the page as it is without a wallpaper. */
function NoneThumb() {
  const { accent, colors, glass } = useTheme();
  return (
    <View
      style={[
        { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.ice },
        glass ? glassBackdropStyle(accent) : null,
      ]}
    >
      <Ionicons name="ban-outline" size={20} color={colors.muted} />
    </View>
  );
}

function PictureThumb({ choice }: { choice: WallpaperChoice }) {
  const source = wallpaperSource(choice);
  if (!source) return null;
  return <Image source={source} contentFit="cover" transition={0} style={{ flex: 1 }} />;
}

function AddPhotoThumb({ busy }: { busy: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: withAlpha(colors.muted, 0.12),
        opacity: busy ? 0.5 : 1,
      }}
    >
      <Ionicons name="add" size={24} color={colors.accentText} />
    </View>
  );
}

const KNOB = 24;
const TRACK = 6;

/**
 * A stepped slider: a label and the step's name above, the track below. Tap a
 * step to jump to it, or drag along the track.
 */
function StepSlider({
  label,
  value,
  valueLabel,
  onChange,
}: {
  label: string;
  value: number;
  valueLabel: string;
  onChange: (next: number) => void;
}) {
  const { colors } = useTheme();
  const { isRTL } = useI18n();
  const [width, setWidth] = useState(0);
  const progress = useSharedValue(value);
  const last = WALLPAPER_STEPS - 1;

  const motionOff = useMotionOff();
  useEffect(() => {
    progress.set(motionOff ? value : withTiming(value, { duration: 180 }));
  }, [motionOff, progress, value]);

  const span = Math.max(0, width - KNOB);
  const knobStyle = useAnimatedStyle(() => {
    const x = (progress.value / last) * span;
    return { transform: [{ translateX: isRTL ? span - x : x }] };
  });
  const fillStyle = useAnimatedStyle(() => ({ width: (progress.value / last) * span }));

  const select = (next: number) => {
    const clamped = Math.min(last, Math.max(0, next));
    if (clamped === value) return;
    void Haptics.selectionAsync();
    onChange(clamped);
  };

  // Where a touch on the track lands, as a step.
  const stepAt = (x: number) => {
    if (span <= 0) return value;
    const along = Math.min(span, Math.max(0, x - KNOB / 2));
    const share = along / span;
    return Math.round((isRTL ? 1 - share : share) * last);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: valueLabel }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) =>
        select(value + (event.nativeEvent.actionName === "increment" ? 1 : -1))
      }
      className="gap-2"
    >
      <View className="flex-row items-center justify-between">
        <AppText className="text-sm font-semibold text-cove-ink">{label}</AppText>
        <AppText className="text-sm text-cove-muted">{valueLabel}</AppText>
      </View>
      <View
        style={{ height: KNOB + 8, justifyContent: "center", direction: "ltr" }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => select(stepAt(event.nativeEvent.locationX))}
        onResponderMove={(event) => select(stepAt(event.nativeEvent.locationX))}
      >
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: KNOB / 2,
            right: KNOB / 2,
            height: TRACK,
            borderRadius: TRACK / 2,
            backgroundColor: withAlpha(colors.muted, 0.22),
          }}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              ...(isRTL ? { right: KNOB / 2 } : { left: KNOB / 2 }),
              height: TRACK,
              borderRadius: TRACK / 2,
              backgroundColor: colors.accent,
            },
            fillStyle,
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              width: KNOB,
              height: KNOB,
              borderRadius: KNOB / 2,
              backgroundColor: colors.white,
              borderWidth: 3,
              borderColor: colors.accentText,
              elevation: 3,
            },
            knobStyle,
          ]}
        />
      </View>
    </View>
  );
}
