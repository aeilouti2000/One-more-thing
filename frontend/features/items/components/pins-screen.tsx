import { useCallback, useEffect, useState } from "react";
import Animated, { Easing, FadeInDown } from "react-native-reanimated";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { GlassRim } from "@/components/ui/LiquidSurfaces";
import { RequireSession } from "@/features/auth/components/require-session";
import { CategoryFilter } from "@/features/items/components/category-filter";
import { AppText } from "@/components/ui/AppText";
import { BottomSheet } from "@/components/ui/BottomSheet";
import {
  Chip,
  ItemSheetForm,
  ItemSheetToggle,
  PIN_INTERVAL_KEYS,
} from "@/features/items/components/item-sheet-form";
import { parseQuantity } from "@/lib/validation";
import { GlassFill } from "@/components/ui/BlurBackdrop";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { FloatMessage } from "@/components/ui/FloatMessage";
import { ToastMessage } from "@/components/ui/ToastMessage";
import { Screen } from "@/components/ui/Screen";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ShimmerBlock } from "@/components/ui/ShimmerBlock";
import { getCategoryLabel } from "@/constants/categories";
import { cardLift, tabBar, withAlpha } from "@/constants/theme";
import { useCategories } from "@/features/items/providers/categories-provider";
import { useHousehold } from "@/features/homes/hooks/use-household";
import { usePurchases } from "@/features/items/hooks/use-purchases";
import { resolvePreferredListId } from "@/features/items/utils/list-storage";
import { fetchLists, listLabel, type HomeList } from "@/features/items/api/lists";
import { readCachedLists, readCachedPins } from "@/features/offline/saved";
import { pinnedNotice } from "@/features/items/utils/pin-notice";
import {
  createPin,
  deletePin,
  fetchPins,
  updatePin,
  type Pin,
  type PinInterval,
} from "@/features/items/api/pins";
import {
  useSettingsShowBack,
  useSettingsSplitJoin,
  useSettingsTabBarInset,
} from "@/features/settings/hooks/use-settings-chrome";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";
import { useMotionOff } from "@/providers/MotionProvider";
import type { TranslationKey } from "@/constants/i18n";
import type { PurchaseCategory } from "@/features/items/types/purchase";
import { WallpaperFrost } from "@/components/ui/Wallpaper";

const intervalKeys: Record<PinInterval, TranslationKey> = {
  0: "intervalOnce",
  1: "intervalDay",
  7: "intervalWeek",
  14: "intervalTwoWeeks",
  30: "intervalMonth",
};

const danger = "#F87171";

export default function PinsScreen() {
  return (
    <RequireSession requireHome>
      <PinsBody />
    </RequireSession>
  );
}

function PinsBody() {
  const { needed, addItem, updateItem } = usePurchases();
  const { household } = useHousehold();
  const { t, locale, isRTL } = useI18n();
  const { categories } = useCategories();
  const { colors, seeThrough, scheme, shadow } = useTheme();
  const motionOff = useMotionOff();
  const showBack = useSettingsShowBack({ nested: true });
  const tabBarInset = useSettingsTabBarInset();
  const splitJoin = useSettingsSplitJoin("detail");
  const dark = scheme === "dark";

  function categoryName(id: string) {
    const match = categories.find((item) => item.id === id);
    if (match && !match.builtin && match.name) return match.name;
    return getCategoryLabel(id, locale);
  }

  const [pins, setPins] = useState<Pin[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<PurchaseCategory>("supermarket");
  const [urgent, setUrgent] = useState(false);
  const [intervalDays, setIntervalDays] = useState<PinInterval>(7);
  const [monthDay, setMonthDay] = useState(() => new Date().getDate());
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [addNow, setAddNow] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [editingPin, setEditingPin] = useState<Pin | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [listPresence, setListPresence] = useState<
    Record<string, { count: number; listName: string }>
  >({});
  const [categoryFilter, setCategoryFilter] = useState<PurchaseCategory | "all">("all");
  const [isChoosingCategory, setIsChoosingCategory] = useState(false);
  const [pinPendingDelete, setPinPendingDelete] = useState<Pin | null>(null);
  const [floatMessage, setFloatMessage] = useState<string | null>(null);
  const [lists, setLists] = useState<HomeList[]>([]);
  const [pinListId, setPinListId] = useState<string | null>(null);
  // Cards that replace the skeleton rise in; cached cards just appear.
  const [revealing, setRevealing] = useState(false);
  const showLists = lists.length > 1;

  function listName(id: string | null | undefined) {
    const list = lists.find((entry) => entry.id === id) ?? lists[0];
    return listLabel(list?.name ?? t("defaultList"), t("defaultList"));
  }

  /** The list a pin repeats onto: its own, else the home's first. */
  function pinList(pin: Pin) {
    return lists.some((list) => list.id === pin.listId) ? pin.listId : (lists[0]?.id ?? null);
  }

  const load = useCallback(async () => {
    if (!household) {
      setPins([]);
      setIsLoading(false);
      return;
    }
    // Seed lists from cache alongside cached pins so the first paint already
    // has the list chip; otherwise rows grow taller when the fetch resolves.
    const cachedLists = readCachedLists<HomeList>(household.id);
    if (cachedLists) setLists(cachedLists);
    void fetchLists(household.id).then((result) => {
      if (!result.error) setLists(result.lists);
    });
    const cached = readCachedPins<Pin>(household.id);
    if (cached) {
      setPins(cached);
      setError(null);
      setIsLoading(false);
    }
    const result = await fetchPins(household.id);
    if (result.error && cached) {
      setIsLoading(false);
      return;
    }
    setPins(result.pins);
    setError(result.error);
    setIsLoading(false);
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const waitingForPins = isLoading && pins.length === 0 && !error;
  if (waitingForPins && !revealing) setRevealing(true);
  useEffect(() => {
    if (waitingForPins || !revealing) return;
    // Once the first cards have mounted, pins added later don't animate.
    const timer = setTimeout(() => setRevealing(false), 600);
    return () => clearTimeout(timer);
  }, [waitingForPins, revealing]);

  async function onSave() {
    if (!household) return;
    if (!name.trim()) {
      setError(t("errorEnterItemName"));
      return;
    }

    const parsedQuantity = parseQuantity(quantity);
    if (parsedQuantity === null) {
      setError(t("errorQuantityMin"));
      return;
    }

    setIsSaving(true);
    setError(null);
    if (editingPin) {
      const result = await updatePin(editingPin.id, {
        name: name.trim(),
        category,
        urgent,
        intervalDays,
        monthDay,
        quantity: parsedQuantity,
        unit,
        listId: pinListId ?? undefined,
      });
      setIsSaving(false);
      if (result.error) {
        setError(result.error);
        return;
      }
      setIsAdding(false);
      setEditingPin(null);
      setFloatMessage(t("pinUpdated"));
      await load();
      return;
    }

    // The pin repeats onto this list, and "Add to the list now" uses it too.
    let listId = pinListId ?? undefined;
    if (!listId) {
      const listsResult = await fetchLists(household.id);
      if (listsResult.error) {
        setIsSaving(false);
        setError(listsResult.error);
        return;
      }
      listId = resolvePreferredListId(listsResult.lists, household.id) ?? undefined;
    }
    const result = await createPin(household.id, {
      name: name.trim(),
      quantity: parsedQuantity,
      unit: unit || undefined,
      category,
      urgent,
      intervalDays,
      monthDay,
      addNow,
      listId,
    });
    setIsSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setName("");
    setUrgent(false);
    setIsAdding(false);
    setFloatMessage(pinnedNotice(t, intervalDays, monthDay));
    await load();
  }

  useEffect(() => {
    if (!floatMessage) return;
    const timer = setTimeout(() => setFloatMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [floatMessage]);

  function closeForm() {
    setIsAdding(false);
    setEditingPin(null);
    setError(null);
  }

  function openForm() {
    setEditingPin(null);
    setName("");
    setCategory("supermarket");
    setUrgent(false);
    setIntervalDays(7);
    setMonthDay(new Date().getDate());
    setQuantity("1");
    setUnit("");
    setAddNow(true);
    setPinListId(household ? resolvePreferredListId(lists, household.id) : null);
    setError(null);
    setIsAdding(true);
  }

  function openEdit(pin: Pin) {
    setEditingPin(pin);
    setName(pin.name);
    setCategory(pin.category);
    setUrgent(pin.urgent);
    setIntervalDays(pin.intervalDays);
    // Older monthly pins have no day yet: start from their next due date.
    setMonthDay(
      pin.monthDay ??
        (pin.intervalDays === 30 ? new Date(pin.nextDueAt).getDate() : new Date().getDate()),
    );
    setQuantity(String(pin.quantity || 1));
    setUnit(pin.unit ?? "");
    setAddNow(false);
    setPinListId(pinList(pin));
    setError(null);
    setIsAdding(true);
  }

  async function onAddToList(pin: Pin) {
    if (!household || addingId) return;
    setAddingId(pin.id);
    setError(null);
    const listsResult = await fetchLists(household.id);
    if (listsResult.error) {
      setAddingId(null);
      setError(listsResult.error);
      return;
    }

    // Into the pin's own list (if it still exists), like when it repeats.
    const listId =
      (listsResult.lists.some((list) => list.id === pin.listId) ? pin.listId : null) ??
      resolvePreferredListId(listsResult.lists, household.id) ??
      undefined;
    const targetList = listId
      ? listsResult.lists.find((list) => list.id === listId) ?? null
      : null;
    const match = needed.find(
      (item) =>
        (!listId || item.listId === listId) &&
        item.name.trim().toLowerCase() === pin.name.trim().toLowerCase() &&
        // 2 l and 500 ml don't add up: different units stay separate items.
        (item.unit ?? "") === (pin.unit ?? ""),
    );
    const nextQuantity = match ? match.quantity + pin.quantity : pin.quantity;
    const result = match
      ? await updateItem(match.id, {
          name: match.name,
          quantity: nextQuantity,
          category: match.category,
          urgent: match.urgent,
          notes: match.notes ?? undefined,
        })
      : await addItem({
          name: pin.name,
          quantity: pin.quantity,
          category: pin.category,
          unit: pin.unit,
          urgent: pin.urgent,
          listId,
        });

    setAddingId(null);
    if (result.error) {
      setError(result.error);
      return;
    }

    const copies = Math.max(1, Math.round(nextQuantity / pin.quantity));
    const presenceName = listLabel(targetList?.name ?? t("defaultList"), t("defaultList"));
    setListPresence((current) => ({
      ...current,
      [pin.id]: { count: copies, listName: presenceName },
    }));
  }

  async function onRemove(id: string) {
    setRemovingId(id);
    setError(null);
    const result = await deletePin(id);
    setRemovingId(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    setPinPendingDelete(null);
    await load();
  }

  // Nothing saved on the phone yet: pin-shaped placeholders until the server answers.
  const showSkeleton = isLoading && pins.length === 0 && !error;

  const visiblePins =
    categoryFilter === "all"
      ? pins
      : pins.filter((pin) => pin.category === categoryFilter);

  return (
    <Screen
      tabBarInset={tabBarInset}
      dockBeside={tabBarInset}
      floating={floatMessage ? <FloatMessage message={floatMessage} tone="success" /> : null}
      dock={
        <View
          style={{
            flex: tabBarInset ? 1 : undefined,
            height: tabBarInset ? "100%" : undefined,
            borderRadius: tabBarInset ? tabBar.radius : 28,
            borderWidth: 1,
            overflow: "hidden",
            borderColor: withAlpha(dark ? colors.muted : colors.accentText, 0.34),
            backgroundColor: withAlpha(dark ? colors.deep : colors.mist, dark ? 0.55 : 0.72),
            shadowColor: shadow.color,
            shadowOffset: shadow.offset,
            shadowOpacity: dark ? 0.42 : 0.16,
            shadowRadius: 24,
            elevation: shadow.elevation,
          }}
        >
          <GlassFill soft screenBlur radius={tabBarInset ? tabBar.radius : 28} />
          <Pressable
            onPress={openForm}
            accessibilityRole="button"
            accessibilityLabel={t("addPin")}
            className="active:opacity-80"
            style={
              tabBarInset
                ? {
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    paddingHorizontal: 12,
                  }
                : {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                  }
            }
          >
            <View
              className="bg-cove-accent"
              style={{
                width: tabBarInset ? 36 : 44,
                height: tabBarInset ? 36 : 44,
                borderRadius: tabBarInset ? 18 : 16,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MaterialCommunityIcons
                name="pin"
                size={tabBarInset ? 18 : 20}
                color={colors.onAccent}
                style={{ textAlign: "center" }}
              />
            </View>
            <AppText
              className="min-w-0 flex-1 font-semibold text-cove-ink"
              numberOfLines={1}
              style={{
                fontSize: tabBarInset ? tabBar.labelSize + 2 : 16,
                textAlignVertical: "center",
                includeFontPadding: false,
              }}
            >
              {t("addPin")}
            </AppText>
            <View
              style={{
                width: 22,
                height: 22,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Ionicons
                name={isRTL ? "chevron-back" : "chevron-forward"}
                size={18}
                color={colors.muted}
                style={{ textAlign: "center" }}
              />
            </View>
          </Pressable>
        </View>
      }
    >
      <ScreenHeader
        title={t("pinsTitle")}
        subtitle={t("pinsSubtitle")}
        showBack={showBack}
        splitJoin={splitJoin}
      />
      {isAdding ? null : <ToastMessage message={error} />}

      {pins.length > 0 ? (
        <View className="mb-4">
          <CategoryFilter
            layout="bar"
            manage={false}
            value={categoryFilter}
            open={isChoosingCategory}
            onOpen={() => setIsChoosingCategory(true)}
            onClose={() => setIsChoosingCategory(false)}
            onChange={setCategoryFilter}
          />
        </View>
      ) : null}

      {showSkeleton ? (
        <PinsSkeleton />
      ) : pins.length === 0 ? (
        <EmptyState title={t("pinsEmpty")} message={t("pinsEmptyBody")} />
      ) : visiblePins.length === 0 ? (
        <View className="mb-8">
          <EmptyState title={t("filterPinnedEmpty")} message={t("filterPinnedEmptyBody")} />
        </View>
      ) : (
        <View className="mb-6 gap-3">
          {visiblePins.map((pin, index) => {
            const once = pin.intervalDays === 0;
            const due = once
              ? null
              : new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", {
                  month: "short",
                  day: "numeric",
                }).format(new Date(pin.nextDueAt));
            const isAddingThis = addingId === pin.id;
            const isRemovingThis = removingId === pin.id;
            const busy = isAddingThis || isRemovingThis;

            return (
              <Animated.View
                key={pin.id}
                // Fade the row as one picture, so the card's shadow does not
                // show through the half-see-through card as a dark ring.
                needsOffscreenAlphaCompositing
                entering={
                  motionOff
                    ? undefined
                    : revealing
                    ? FadeInDown.delay(Math.min(index, 8) * 30)
                        .duration(420)
                        .easing(Easing.out(Easing.cubic))
                    : undefined
                }
              >
              <Pressable
                onPress={() => openEdit(pin)}
                accessibilityRole="button"
                className="rounded-3xl bg-cove-paper px-3.5 py-3 active:opacity-80"
                style={{
                  shadowColor: scheme === "dark" ? "#000000" : colors.ink,
                  shadowOpacity: scheme === "dark" ? 0.28 : 0.08,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 4 },
                  ...cardLift(seeThrough, 2),
                }}
              >
                <WallpaperFrost radius={21} />
                <View className="flex-row items-center gap-3">
                  <MaterialCommunityIcons name="pin" size={18} color={colors.accentText} />
                  <View className="min-w-0 flex-1 gap-1.5">
                    <View className="flex-row items-center gap-2">
                      <AppText
                        numberOfLines={1}
                        className="min-w-0 flex-1 text-base font-semibold text-cove-ink"
                      >
                        {pin.name}
                      </AppText>
                      {due ? (
                        <View className="flex-row items-center gap-1">
                          <Ionicons name="calendar-outline" size={12} color={colors.accentText} />
                          <AppText
                            numberOfLines={1}
                            className="text-xs font-semibold"
                            style={{ color: colors.accentText }}
                          >
                            {due}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                    {/* One line only, so every card is the same height; long names get "…". */}
                    <View className="flex-row items-center gap-1.5 overflow-hidden">
                      <MetaChip label={categoryName(pin.category)} shrink />
                      <MetaChip label={t(intervalKeys[pin.intervalDays])} />
                      {showLists ? <MetaChip label={listName(pinList(pin))} shrink /> : null}
                      {listPresence[pin.id] ? (
                        <MetaChip
                          shrink
                          label={t("pinnedOnList", {
                            name: listPresence[pin.id].listName,
                            count: listPresence[pin.id].count,
                          })}
                          accent
                        />
                      ) : null}
                    </View>
                  </View>
                  <View className="flex-row items-center gap-1">
                    <Pressable
                      disabled={busy}
                      onPress={() => void onAddToList(pin)}
                      accessibilityRole="button"
                      accessibilityLabel={t("addPinnedToList")}
                      className={`h-9 w-9 items-center justify-center rounded-full ${
                        busy ? "opacity-45" : "active:opacity-80"
                      }`}
                      style={{ backgroundColor: colors.accent }}
                    >
                      {/* One on every row: only the light edge, like the bought rows. */}
                      <GlassRim />
                      {isAddingThis ? (
                        <ActivityIndicator color={colors.onAccent} size="small" />
                      ) : (
                        <Ionicons name="add" size={18} color={colors.onAccent} />
                      )}
                    </Pressable>
                    <Pressable
                      disabled={busy}
                      onPress={() => {
                        setError(null);
                        setPinPendingDelete(pin);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t("removePin")}
                      className={`h-9 w-9 items-center justify-center rounded-full ${
                        busy ? "opacity-45" : "active:opacity-80"
                      }`}
                    >
                      {isRemovingThis ? (
                        <ActivityIndicator color={danger} size="small" />
                      ) : (
                        <Ionicons name="trash-outline" size={18} color={colors.muted} />
                      )}
                    </Pressable>
                  </View>
                </View>
              </Pressable>
              </Animated.View>
            );
          })}
        </View>
      )}

      <View className="h-24" />

      <BottomSheet visible={isAdding} onClose={closeForm} locked={isSaving}>
        <ItemSheetForm
          title={editingPin ? t("editPin") : t("addPin")}
          titleIcon="pin"
          onClose={closeForm}
          name={name}
          onChangeName={(value) => {
            setName(value);
            setError(null);
          }}
          autoFocusName={!editingPin}
          repeat={{
            value: intervalDays,
            onChange: setIntervalDays,
            monthDay,
            onChangeMonthDay: setMonthDay,
          }}
          quantity={quantity}
          onChangeQuantity={setQuantity}
          unit={unit}
          onChangeUnit={setUnit}
          urgent={urgent}
          onChangeUrgent={setUrgent}
          category={category}
          onChangeCategory={setCategory}
          extra={
            <View className="gap-4">
              {showLists ? (
                <View className="gap-2">
                  <AppText className="text-xs font-semibold text-cove-muted">{t("pinAddsTo")}</AppText>
                  <View className="flex-row flex-wrap gap-2">
                    {lists.map((list) => (
                      <Chip
                        key={list.id}
                        label={listName(list.id)}
                        selected={pinListId === list.id}
                        compact
                        onPress={() => {
                          setPinListId(list.id);
                          setError(null);
                        }}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              {editingPin ? null : (
                <ItemSheetToggle
                  label={t("addToListNow")}
                  icon="playlist-plus"
                  value={addNow}
                  onChange={setAddNow}
                />
              )}
            </View>
          }
          error={error}
          submitLabel={
            editingPin
              ? t("saveChanges")
              : t("pinNameInterval", {
                  name: name.trim(),
                  interval: t(PIN_INTERVAL_KEYS[intervalDays]).toLowerCase(),
                })
          }
          disabledLabel={t("typeNameToAdd")}
          canSubmit={Boolean(name.trim())}
          submitting={isSaving}
          onSubmit={() => void onSave()}
        />
      </BottomSheet>

      <ConfirmModal
        visible={pinPendingDelete !== null}
        title={t("removePinTitle", { name: pinPendingDelete?.name ?? "" })}
        message={t("removePinMessage")}
        confirmLabel={t("removePin")}
        cancelLabel={t("cancel")}
        icon="trash-outline"
        error={error}
        loading={removingId !== null}
        onConfirm={() => {
          if (pinPendingDelete) void onRemove(pinPendingDelete.id);
        }}
        onCancel={() => {
          if (removingId) return;
          setPinPendingDelete(null);
          setError(null);
        }}
      />
    </Screen>
  );
}

function MetaChip({
  label,
  accent = false,
  shrink = false,
}: {
  label: string;
  accent?: boolean;
  /** May be cut with "…" when the row runs out of room. */
  shrink?: boolean;
}) {
  const { colors, scheme } = useTheme();

  return (
    <View
      className="rounded-full px-2 py-0.5"
      style={{
        flexShrink: shrink ? 1 : 0,
        minWidth: shrink ? 0 : undefined,
        backgroundColor: accent
          ? withAlpha(colors.accentText, scheme === "dark" ? 0.22 : 0.14)
          : scheme === "dark"
            ? colors.mist
            : colors.soft,
      }}
    >
      <AppText
        numberOfLines={1}
        className="text-xs font-medium"
        style={{ color: accent ? colors.accentText : colors.muted }}
      >
        {label}
      </AppText>
    </View>
  );
}

/** Placeholder cards shaped like pin cards: pin, name, chips, add and delete. */
function PinsSkeleton() {
  const { colors, scheme } = useTheme();
  const tone = scheme === "dark" ? colors.mist : "#E7EBF0";

  return (
    <View className="mb-6 gap-3">
      {[0, 1, 2, 3, 4].map((index) => (
        <View
          key={index}
          className="glass-edge flex-row items-center gap-3 rounded-3xl px-3.5 py-3"
          style={{ backgroundColor: colors.paper }}
        >
          <ShimmerBlock width={14} height={14} tone={tone} />
          <View className="min-w-0 flex-1 gap-2">
            <ShimmerBlock width={index % 2 === 0 ? 96 : 72} height={13} tone={tone} />
            <View className="flex-row gap-1.5">
              <ShimmerBlock width={index % 2 === 0 ? 58 : 76} height={16} tone={tone} />
              <ShimmerBlock width={66} height={16} tone={tone} />
              <ShimmerBlock width={44} height={16} tone={tone} />
            </View>
          </View>
          <ShimmerBlock width={34} height={34} tone={tone} />
          <ShimmerBlock width={18} height={18} tone={tone} />
        </View>
      ))}
    </View>
  );
}
