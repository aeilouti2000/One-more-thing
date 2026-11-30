import { Ionicons } from "@expo/vector-icons";
import { useMemo, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Pressable,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { GlassLens, useGlassThemeLiquid } from "@/components/ui/LiquidSurfaces";
import { AppButton } from "@/components/ui/AppButton";
import { AppText } from "@/components/ui/AppText";
import { FormSheetModal } from "@/components/ui/FormSheetModal";
import { SurfaceDepthBar } from "@/components/ui/SurfaceDepthBar";
import {
  DEFAULT_ACCENT,
  DEFAULT_SURFACE_DEPTH,
  getColors,
  getGlassColors,
  hexToHsl,
  withAlpha,
} from "@/constants/theme";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";
import type { ViewHandle } from "@/lib/native-refs";

type Hsv = { h: number; s: number; v: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function hsvToHex({ h, s, v }: Hsv) {
  const sat = clamp(s, 0, 1);
  const val = clamp(v, 0, 1);
  const c = val * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = val - c;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (channel: number) =>
    Math.round((channel + m) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsv(hex: string): Hsv {
  const { h, s, l } = hexToHsl(hex);
  const sat = s / 100;
  const light = l / 100;
  const v = light + sat * Math.min(light, 1 - light);
  const hsvS = v === 0 ? 0 : 2 * (1 - light / v);
  return {
    h,
    s: clamp(hsvS, 0, 1),
    v: clamp(v, 0, 1),
  };
}

const HUE_COLORS = [
  "#FF0000",
  "#FFFF00",
  "#00FF00",
  "#00FFFF",
  "#0000FF",
  "#FF00FF",
  "#FF0000",
] as const;

const PANEL_HEIGHT = 168;
const SWATCH = 44;
/** Quick accent choices; anything else comes from the custom palette. */
const PRESETS = [
  DEFAULT_ACCENT,
  "#5B6CFF",
  "#8E5BE8",
  "#E5487A",
  "#E5484D",
  "#F08C2E",
  "#2EAD6B",
  "#14A8A0",
] as const;
const SLIDER_HEIGHT = 28;
const THUMB = 22;

export function ThemeColorPicker() {
  const { t } = useI18n();
  const { accent, colors, glass, glassFrost, scheme, setAccent, surfaceDepth, setSurfaceDepth } =
    useTheme();
  const lens = useGlassThemeLiquid();
  // Surface depth darkens the dark theme's solid cards; glass has none.
  const showsDepth = scheme === "dark" && !glass;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Hsv>(() => hexToHsv(accent));
  const [draftAccent, setDraftAccent] = useState(accent);
  const panelRef = useRef<ViewHandle>(null);
  const hueRef = useRef<ViewHandle>(null);
  const panelSize = useRef({ width: 1, height: PANEL_HEIGHT, x: 0, y: 0 });
  const hueSize = useRef({ width: 1, x: 0 });

  if (accent !== draftAccent) {
    setDraftAccent(accent);
    setDraft(hexToHsv(accent));
  }

  const draftHex = useMemo(() => hsvToHex(draft), [draft]);
  const draftPalette = useMemo(
    () =>
      glass
        ? getGlassColors(draftHex, glassFrost)
        : getColors(scheme, draftHex, surfaceDepth),
    [glass, glassFrost, scheme, draftHex, surfaceDepth],
  );
  const pureHue = useMemo(() => hsvToHex({ h: draft.h, s: 1, v: 1 }), [draft.h]);
  const dirty = draftHex.toUpperCase() !== accent.toUpperCase();
  const isPreset = PRESETS.some((hex) => hex.toUpperCase() === accent.toUpperCase());
  const depthDirty = surfaceDepth !== DEFAULT_SURFACE_DEPTH;

  function openPicker() {
    setDraft(hexToHsv(accent));
    setDraftAccent(accent);
    setOpen(true);
  }

  function closePicker() {
    setDraft(hexToHsv(accent));
    setDraftAccent(accent);
    setOpen(false);
  }

  function applyColor() {
    setAccent(draftHex);
    setDraftAccent(draftHex);
    setOpen(false);
  }

  function resetColor() {
    setDraft(hexToHsv(DEFAULT_ACCENT));
    setDraftAccent(DEFAULT_ACCENT);
    setAccent(DEFAULT_ACCENT);
    setSurfaceDepth(DEFAULT_SURFACE_DEPTH);
    setOpen(false);
  }

  function setPanelColor(
    pageX: number,
    pageY: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) {
    if (width <= 0 || height <= 0) return;
    setDraft((prev) => ({
      ...prev,
      s: clamp((pageX - x) / width, 0, 1),
      v: clamp(1 - (pageY - y) / height, 0, 1),
    }));
  }

  function setHueColor(pageX: number, x: number, width: number) {
    if (width <= 0) return;
    setDraft((prev) => ({
      ...prev,
      h: clamp(((pageX - x) / width) * 360, 0, 359.999),
    }));
  }

  function onPanelGrant(event: GestureResponderEvent) {
    const { pageX, pageY } = event.nativeEvent;
    panelRef.current?.measureInWindow((x, y, width, height) => {
      panelSize.current = { width, height, x, y };
      setPanelColor(pageX, pageY, x, y, width, height);
    });
  }

  function onPanelMove(event: GestureResponderEvent) {
    const { pageX, pageY } = event.nativeEvent;
    const { width, height, x, y } = panelSize.current;
    setPanelColor(pageX, pageY, x, y, width, height);
  }

  function onHueGrant(event: GestureResponderEvent) {
    const { pageX } = event.nativeEvent;
    hueRef.current?.measureInWindow((x, _y, width) => {
      hueSize.current = { width, x };
      setHueColor(pageX, x, width);
    });
  }

  function onHueMove(event: GestureResponderEvent) {
    const { pageX } = event.nativeEvent;
    const { width, x } = hueSize.current;
    setHueColor(pageX, x, width);
  }

  function onPanelLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    panelSize.current = { ...panelSize.current, width, height };
    panelRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      panelSize.current = {
        width: measuredWidth || width,
        height: measuredHeight || height,
        x,
        y,
      };
    });
  }

  function onHueLayout(event: LayoutChangeEvent) {
    const width = event.nativeEvent.layout.width;
    hueSize.current = { ...hueSize.current, width };
    hueRef.current?.measureInWindow((x, _y, measuredWidth) => {
      hueSize.current = { width: measuredWidth || width, x };
    });
  }

  return (
    <View accessibilityLabel={t("themeColor")}>
      {/* Preset swatches + a custom one that opens the full palette. */}
      <View className="flex-row flex-wrap" style={{ gap: 12 }}>
        {PRESETS.map((hex) => {
          const selected = hex.toUpperCase() === accent.toUpperCase();
          return (
            <Pressable
              key={hex}
              onPress={() => setAccent(hex)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={hex}
              hitSlop={4}
              className="active:opacity-80"
            >
              <View
                style={{
                  width: SWATCH,
                  height: SWATCH,
                  borderRadius: SWATCH / 2,
                  padding: 3,
                  borderWidth: 2,
                  borderColor: selected ? hex : "transparent",
                }}
              >
                <View
                  style={{
                    flex: 1,
                    borderRadius: SWATCH / 2,
                    backgroundColor: hex,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {selected ? <Ionicons name="checkmark" size={18} color="#FFFFFF" /> : null}
                </View>
              </View>
            </Pressable>
          );
        })}
        <Pressable
          onPress={openPicker}
          accessibilityRole="button"
          accessibilityLabel={t("themeColorCustom")}
          hitSlop={4}
          className="active:opacity-80"
        >
          <View
            style={{
              width: SWATCH,
              height: SWATCH,
              borderRadius: SWATCH / 2,
              padding: 3,
              borderWidth: 2,
              borderColor: isPreset ? "transparent" : accent,
            }}
          >
            <View style={{ flex: 1, borderRadius: SWATCH / 2, overflow: "hidden" }}>
              <LinearGradient
                colors={isPreset ? [...HUE_COLORS] : [accent, accent]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons
                  name={isPreset ? "color-wand-outline" : "checkmark"}
                  size={isPreset ? 16 : 18}
                  color="#FFFFFF"
                />
              </LinearGradient>
            </View>
          </View>
        </Pressable>
      </View>

      <View className="mt-4 gap-3">
        <View className="flex-row items-center gap-2">
          <View
            style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: accent }}
          />
          <AppText numberOfLines={1} className="min-w-0 flex-1 text-sm text-cove-muted">
            {isPreset ? t("themeColorPreview") : t("themeColorCustom")} · {accent.toUpperCase()}
          </AppText>
        </View>
        {accent.toUpperCase() !== DEFAULT_ACCENT.toUpperCase() || depthDirty ? (
          <Pressable
            onPress={resetColor}
            accessibilityRole="button"
            accessibilityLabel={t("themeColorReset")}
            className="self-start active:opacity-80"
          >
            <View
              className="flex-row items-center gap-1.5 px-3.5"
              style={{
                height: 34,
                borderRadius: 17,
                backgroundColor: lens ? "transparent" : withAlpha(colors.accentText, 0.1),
              }}
            >
              <GlassLens />
              <Ionicons name="refresh" size={15} color={colors.accentText} />
              <AppText className="text-sm font-semibold text-cove-accent-text">{t("themeColorReset")}</AppText>
            </View>
          </Pressable>
        ) : null}
      </View>

      {showsDepth ? (
        <View className="mt-5">
          <AppText className="text-sm font-medium text-cove-muted">{t("surfaceDepth")}</AppText>
          <AppText className="mt-1 text-sm text-cove-muted">{t("surfaceDepthBody")}</AppText>
          <View className="mt-3">
            <SurfaceDepthBar value={surfaceDepth} onChange={setSurfaceDepth} />
          </View>
        </View>
      ) : null}

      <FormSheetModal visible={open} onClose={closePicker}>
        <View className="py-1">
          <View className="mb-4 flex-row items-center gap-3">
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: draftPalette.accent,
                borderWidth: 2,
                borderColor: withAlpha(draftPalette.ink, 0.18),
              }}
            />
            <View className="min-w-0 flex-1">
              <AppText className="text-base font-semibold text-cove-ink">{draftHex}</AppText>
              <AppText className="mt-0.5 text-xs text-cove-muted">{t("themeColorPreview")}</AppText>
            </View>
          </View>

          <View
            ref={panelRef}
            className="overflow-hidden rounded-2xl"
            style={{ height: PANEL_HEIGHT, borderWidth: 1, borderColor: colors.line }}
            onLayout={onPanelLayout}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={onPanelGrant}
            onResponderMove={onPanelMove}
          >
            <LinearGradient
              pointerEvents="none"
              colors={["#FFFFFF", pureHue]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", "#000000"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: `${draft.s * 100}%`,
                top: `${(1 - draft.v) * 100}%`,
                width: THUMB,
                height: THUMB,
                marginLeft: -THUMB / 2,
                marginTop: -THUMB / 2,
                borderRadius: THUMB / 2,
                borderWidth: 2,
                borderColor: "#FFFFFF",
                backgroundColor: draftHex,
                shadowColor: "#000000",
                shadowOpacity: 0.35,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 1 },
                elevation: 3,
              }}
            />
          </View>

          <View
            ref={hueRef}
            className="mt-3 justify-center overflow-hidden rounded-full"
            style={{ height: SLIDER_HEIGHT, borderWidth: 1, borderColor: colors.line }}
            onLayout={onHueLayout}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={onHueGrant}
            onResponderMove={onHueMove}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[...HUE_COLORS]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: `${(draft.h / 360) * 100}%`,
                top: (SLIDER_HEIGHT - THUMB) / 2,
                width: THUMB,
                height: THUMB,
                marginLeft: -THUMB / 2,
                borderRadius: THUMB / 2,
                borderWidth: 2,
                borderColor: "#FFFFFF",
                backgroundColor: pureHue,
                shadowColor: "#000000",
                shadowOpacity: 0.28,
                shadowRadius: 3,
                shadowOffset: { width: 0, height: 1 },
                elevation: 2,
              }}
            />
          </View>

          <View className="mt-4 overflow-hidden rounded-2xl border border-cove-line">
            <View className="flex-row">
              {[
                draftPalette.ice,
                draftPalette.mist,
                draftPalette.line,
                draftPalette.accent,
                draftPalette.accentDeep,
                draftPalette.ink,
              ].map((shade, index) => (
                <View
                  key={`${shade}-${index}`}
                  style={{ flex: 1, height: 28, backgroundColor: shade }}
                />
              ))}
            </View>
          </View>

          {showsDepth ? (
            <View className="mt-4">
              <AppText className="mb-2 text-sm font-medium text-cove-muted">
                {t("surfaceDepth")}
              </AppText>
              <SurfaceDepthBar
                value={surfaceDepth}
                onChange={setSurfaceDepth}
                accentHex={draftHex}
              />
            </View>
          ) : null}

          <View className="mt-4 gap-2">
            <AppButton
              label={t("themeColorApply")}
              disabled={!dirty}
              onPress={applyColor}
              fill={{ background: draftPalette.accent, label: draftPalette.onAccent }}
            />
            <AppButton
              label={t("themeColorClose")}
              variant="ghost"
              onPress={closePicker}
            />
            {accent.toUpperCase() !== DEFAULT_ACCENT.toUpperCase() || dirty || depthDirty ? (
              <Pressable onPress={resetColor} className="items-center py-2 active:opacity-80">
                <AppText className="text-sm font-semibold text-cove-accent-text">
                  {t("themeColorReset")}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </View>
      </FormSheetModal>
    </View>
  );
}
