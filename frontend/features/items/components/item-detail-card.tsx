import { GlassLens, useGlassThemeLiquid } from "@/components/ui/LiquidSurfaces";
import { InlinePane } from "@/components/ui/InlinePane";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { ItemSheetForm, ItemSheetToggle } from "@/features/items/components/item-sheet-form";
import { CostEntrySheet } from "@/features/items/components/cost-entry-sheet";
import {
  ItemPhotoField,
  ItemPhotoViewer,
  PhotoSourceSheet,
  itemPhotoUri,
  useItemPhotoChooser,
} from "@/features/items/components/item-photo";
import { StatusBadge } from "@/features/items/components/status-badge";
import { AppButton } from "@/components/ui/AppButton";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { AppText } from "@/components/ui/AppText";
import {
  FloatedCard,
  FloatedCardActions,
  FloatedCardHeader,
  FloatedCardSection,
} from "@/components/ui/FloatedCard";
import { FormMessage } from "@/components/ui/FormMessage";
import { FormSheetModal } from "@/components/ui/FormSheetModal";
import { withAlpha } from "@/constants/theme";
import { useCategoryLabel } from "@/features/items/providers/categories-provider";
import { useHousehold } from "@/features/homes/hooks/use-household";
import { usePurchaseActions } from "@/features/items/hooks/use-purchases";
import {
  currencySymbol,
  formatMoney,
  parseCostInput,
} from "@/features/items/utils/currency";
import { appFont, singleLineInput } from "@/constants/font";
import { caretColors, caretGap } from "@/constants/text";
import { createPin, deletePin, fetchPins } from "@/features/items/api/pins";
import { localizeMessage } from "@/constants/i18n";
import { showToast } from "@/lib/toast";
import { parseQuantity } from "@/lib/validation";
import { useI18n } from "@/providers/LanguageProvider";
import { useTheme } from "@/providers/ThemeProvider";
import type { Purchase, PurchaseCategory } from "@/features/items/types/purchase";
import type { PickedPhoto } from "@/features/items/api/items";

type ItemDetailCardProps = {
  purchase: Purchase | null;
  visible: boolean;
  onClose: () => void;
  onDelete?: () => Promise<{ error: string | null }>;
  /** A bought item was edited and saved: its new details, for a screen that shows its own copy. */
  onSaved?: (purchase: Purchase) => void;
  /** Fold detail pane vs phone bottom sheet. */
  presentation?: "sheet" | "pane";
};

export function ItemDetailCard({
  purchase: purchaseProp,
  visible,
  onClose,
  onDelete,
  onSaved,
  presentation = "sheet",
}: ItemDetailCardProps) {
  // Actions only: the card does not redraw when other items change.
  const { updateItem, updateCost, markBought, setItemPhoto } = usePurchaseActions();
  // Keep showing the last item while the sheet slides closed; otherwise the
  // body flips to the empty edit form for a frame when the parent clears it.
  const [lastPurchase, setLastPurchase] = useState<Purchase | null>(purchaseProp);
  if (purchaseProp && purchaseProp !== lastPurchase) setLastPurchase(purchaseProp);
  const purchase = purchaseProp ?? lastPurchase;
  const { household } = useHousehold();
  const { t, isRTL } = useI18n();
  const { colors } = useTheme();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [notes, setNotes] = useState("");
  const [category, setCategory] = useState<PurchaseCategory>("vegetables");
  const [urgent, setUrgent] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pinBaseline, setPinBaseline] = useState(false);
  const [pinnedPinId, setPinnedPinId] = useState<string | null>(null);
  const [quantityError, setQuantityError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [costPromptOpen, setCostPromptOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const editable = purchase?.status === "needed";
  // A bought item opens read-only; "Edit" switches the same sheet to a form.
  const [historyEditing, setHistoryEditing] = useState(false);
  const [costText, setCostText] = useState("");
  const [costInvalid, setCostInvalid] = useState(false);
  const currency = household?.currency ?? "JOD";
  // While a form is open (a needed item, or a bought one being edited) a new
  // or removed photo is a draft: it counts as a change and is only sent on save.
  const drafting = editable || historyEditing;
  const [viewingPhoto, setViewingPhoto] = useState(false);
  // undefined = untouched, null = remove, object = new photo.
  const [photoDraft, setPhotoDraft] = useState<PickedPhoto | null | undefined>(undefined);
  const photoChanged = drafting && photoDraft !== undefined;
  const savedPhotoUri = itemPhotoUri(purchase);
  const photoUri = photoChanged ? (photoDraft?.uri ?? null) : savedPhotoUri;
  const photoTarget = purchase && !purchase.id.startsWith("temp-") ? purchase.id : null;
  const chooser = useItemPhotoChooser({
    onPicked: (photo) => {
      if (!photoTarget) return;
      if (drafting) {
        setPhotoDraft(photo);
        return;
      }
      void setItemPhoto(photoTarget, photo).then((result) => {
        if (result.error) setError(result.error);
      });
    },
    onRemove: () => {
      if (!photoTarget) return;
      if (drafting) {
        // Removing a photo that was never saved just drops the draft.
        setPhotoDraft(savedPhotoUri ? null : undefined);
        return;
      }
      void setItemPhoto(photoTarget, null).then((result) => {
        if (result.error) setError(result.error);
      });
    },
  });
  const photoField = photoTarget ? (
    <ItemPhotoField
      uri={photoUri}
      uploading={!photoChanged && purchase?.photoUploading === true}
      onAdd={chooser.open}
      onView={() => setViewingPhoto(true)}
    />
  ) : null;
  const askSingleCost =
    household?.costsEnabled === true && household.askCostOnSingleBuy !== false;

  function fill(item: Purchase) {
    setName(item.name);
    setQuantity(String(item.quantity));
    setUnit(item.unit ?? "");
    setNotes(item.notes ?? "");
    setCategory(item.category);
    setUrgent(item.urgent);
    setPinned(false);
    setPinBaseline(false);
    setPinnedPinId(null);
    setQuantityError(undefined);
    setViewingPhoto(false);
    setPhotoDraft(undefined);
    setHistoryEditing(false);
    // The exact saved price (as the cost sheet does), not rounded to the
    // currency: a field that shows less than is saved would change the price
    // on Save without being touched.
    setCostText(item.cost !== null && item.cost !== undefined ? String(Math.round(item.cost * 1000) / 1000) : "");
    setCostInvalid(false);
    chooser.setError(null);
  }

  const pinLoadFor = useRef<string | null>(null);

  async function loadPin(item: Purchase) {
    pinLoadFor.current = item.id;
    if (!household || item.status !== "needed") return;
    const existing = await fetchPins(household.id);
    if (existing.error) return;
    // Another item was opened meanwhile: this answer is about the old one.
    if (pinLoadFor.current !== item.id) return;
    // Pins belong to a list now: only a pin for this item's list counts.
    const match = existing.pins.find(
      (pin) =>
        pin.name.trim().toLowerCase() === item.name.trim().toLowerCase() &&
        (!pin.listId || !item.listId || pin.listId === item.listId),
    );
    const isPinned = Boolean(match);
    setPinnedPinId(match?.id ?? null);
    setPinned(isPinned);
    setPinBaseline(isPinned);
  }

  function close() {
    if (isSubmitting || deleteBusy) return;
    setDeleteOpen(false);
    onClose();
  }

  async function confirmDelete() {
    if (!onDelete || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const result = await onDelete();
    setDeleteBusy(false);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setDeleteOpen(false);
    onClose();
  }

  async function onSubmit() {
    if (!purchase || !editable) return;
    const parsedQuantity = parseQuantity(quantity);
    if (!name.trim()) {
      setError(t("errorEnterItemName"));
      return;
    }
    if (parsedQuantity === null) {
      setQuantityError(t("errorQuantityMin"));
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setQuantityError(undefined);
    const result = await updateItem(purchase.id, {
      name,
      quantity: parsedQuantity,
      category,
      urgent,
      notes,
      unit,
    });
    if (result.error) {
      setIsSubmitting(false);
      setError(result.error);
      return;
    }

    if (household) {
      if (pinned && !pinnedPinId) {
        const pinResult = await createPin(household.id, {
          name: name.trim(),
          quantity: parsedQuantity,
          unit: unit || undefined,
          category,
          urgent,
          intervalDays: 7,
          addNow: false,
          listId: purchase.listId,
        });
        if (pinResult.error) {
          setIsSubmitting(false);
          setError(pinResult.error);
          return;
        }
      } else if (!pinned && pinnedPinId) {
        const pinResult = await deletePin(pinnedPinId);
        if (pinResult.error) {
          setIsSubmitting(false);
          setError(pinResult.error);
          return;
        }
      }
    }

    if (photoChanged && photoTarget) {
      // Upload in the background; the row shows a spinner until it lands.
      void setItemPhoto(photoTarget, photoDraft ?? null).then((upload) => {
        if (upload.error) showToast(localizeMessage(upload.error));
      });
    }
    setPhotoDraft(undefined);

    setIsSubmitting(false);
    onClose();
  }

  async function completeBought(cost: number | null) {
    if (!purchase) return;
    setIsSubmitting(true);
    setError(null);
    const result = await markBought(purchase.id, cost, { joinInvoice: true });
    setIsSubmitting(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setCostPromptOpen(false);
    onClose();
  }

  function onMarkBought() {
    if (!purchase) return;
    if (askSingleCost) {
      setError(null);
      setCostPromptOpen(true);
      return;
    }
    void completeBought(null);
  }

  function startHistoryEdit() {
    if (!purchase) return;
    fill(purchase);
    setError(null);
    setHistoryEditing(true);
  }

  function cancelHistoryEdit() {
    if (isSubmitting) return;
    if (purchase) fill(purchase);
    setError(null);
  }

  /** Saves a bought item's details; who bought it and when never change. */
  async function onSaveHistory() {
    if (!purchase || editable) return;
    const parsedQuantity = parseQuantity(quantity);
    if (!name.trim()) {
      setError(t("errorEnterItemName"));
      return;
    }
    if (parsedQuantity === null) {
      setQuantityError(t("errorQuantityMin"));
      return;
    }
    const costsOn = household?.costsEnabled === true;
    const cost = costsOn ? parseCostInput(costText) : null;
    if (cost !== null && Number.isNaN(cost)) {
      setCostInvalid(true);
      setError(t("errorInvalidCost"));
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setQuantityError(undefined);
    const details = await updateItem(purchase.id, {
      name,
      quantity: parsedQuantity,
      category,
      notes,
      unit,
    });
    if (details.error) {
      setIsSubmitting(false);
      setError(details.error);
      return;
    }
    if (costsOn && cost !== (purchase.cost ?? null)) {
      const priced = await updateCost(purchase.id, cost);
      if (priced.error) {
        setIsSubmitting(false);
        setError(priced.error);
        return;
      }
    }
    if (photoChanged && photoTarget) {
      void setItemPhoto(photoTarget, photoDraft ?? null).then((upload) => {
        if (upload.error) showToast(localizeMessage(upload.error));
      });
    }
    setPhotoDraft(undefined);
    setIsSubmitting(false);
    setHistoryEditing(false);
    onSaved?.({
      ...purchase,
      name: name.trim(),
      quantity: parsedQuantity,
      category,
      notes: notes.trim() ? notes.trim() : undefined,
      unit: unit.trim() ? unit.trim() : undefined,
      ...(costsOn ? { cost } : {}),
    });
  }

  function syncFromPurchase(item: Purchase) {
    fill(item);
    setError(null);
    setCostPromptOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
    void loadPin(item);
  }

  // Fold pane: re-fill the form when a different item opens (during render),
  // then look up its pin (network) in an effect.
  const paneItemId = presentation === "pane" && visible && purchase ? purchase.id : null;
  const [syncedPaneItemId, setSyncedPaneItemId] = useState<string | null>(null);
  if (paneItemId !== syncedPaneItemId) {
    setSyncedPaneItemId(paneItemId);
    if (purchase && paneItemId) {
      fill(purchase);
      setError(null);
      setCostPromptOpen(false);
      setDeleteOpen(false);
      setDeleteError(null);
    }
  }
  // Only when the open item changes; an effect event reads that render's item.
  const loadPanePin = useEffectEvent(() => {
    // Async lookup: state is only set after the request resolves.
    if (purchase) void loadPin(purchase);
  });
  useEffect(() => {
    if (!paneItemId) return;
    loadPanePin();
  }, [paneItemId]);

  const detailBody =
    purchase && !editable && historyEditing ? (
      <HistoryEditForm
        purchase={purchase}
        name={name}
        quantity={quantity}
        unit={unit}
        notes={notes}
        category={category}
        costText={costText}
        costInvalid={costInvalid}
        currency={currency}
        costsEnabled={household?.costsEnabled === true}
        photoChanged={photoChanged}
        quantityError={quantityError}
        error={error ?? chooser.error}
        photo={photoField}
        isSubmitting={isSubmitting}
        onCancel={cancelHistoryEdit}
        onChangeName={setName}
        onChangeQuantity={(value) => {
          setQuantity(value);
          setQuantityError(undefined);
        }}
        onChangeUnit={setUnit}
        onChangeNotes={setNotes}
        onChangeCategory={setCategory}
        onChangeCost={(value) => {
          setCostText(value);
          setCostInvalid(false);
        }}
        onSubmit={() => void onSaveHistory()}
      />
    ) : purchase && !editable ? (
      <HistoryItemCard
        purchase={purchase}
        currency={currency}
        costsEnabled={household?.costsEnabled === true}
        error={error ?? chooser.error}
        photo={photoField}
        showClose={presentation === "sheet"}
        onEdit={startHistoryEdit}
        onAskDelete={onDelete ? () => setDeleteOpen(true) : undefined}
        onClose={close}
      />
    ) : (
      <EditItemForm
        key={purchase?.id}
        purchase={purchase}
        name={name}
        quantity={quantity}
        unit={unit}
        notes={notes}
        category={category}
        urgent={urgent}
        pinned={pinned}
        pinBaseline={pinBaseline}
        photoChanged={photoChanged}
        quantityError={quantityError}
        error={error ?? chooser.error}
        photo={photoField}
        isSubmitting={isSubmitting}
        onClose={presentation === "sheet" ? close : undefined}
        onChangeUnit={setUnit}
        onChangeName={setName}
        onChangeQuantity={(value) => {
          setQuantity(value);
          setQuantityError(undefined);
        }}
        onChangeNotes={setNotes}
        onChangeCategory={setCategory}
        onChangeUrgent={setUrgent}
        onChangePinned={setPinned}
        onSubmit={() => void onSubmit()}
        onMarkBought={() => onMarkBought()}
      />
    );

  const costSheets = (
    <>
      {purchase ? (
        <CostEntrySheet
          presentation={presentation}
          visible={costPromptOpen}
          title={t("enterCost")}
          subtitle={purchase.name}
          currency={household?.currency ?? "JOD"}
          items={[{ id: purchase.id, name: purchase.name }]}
          loading={isSubmitting}
          errorMessage={costPromptOpen ? error : null}
          skipLabel={t("skipCost")}
          onConfirm={(entries) => void completeBought(entries[0]?.cost ?? null)}
          onSkip={() => void completeBought(null)}
          onClose={() => {
            if (!isSubmitting) {
              setCostPromptOpen(false);
              setError(null);
            }
          }}
        />
      ) : null}

    </>
  );

  const photoLayers = (
    <>
      <PhotoSourceSheet
        visible={chooser.sourceOpen}
        canRemove={Boolean(photoUri)}
        onChoose={chooser.choose}
        onRemove={chooser.remove}
        onClose={chooser.close}
      />
      <ItemPhotoViewer
        uri={viewingPhoto ? photoUri : null}
        title={purchase?.name}
        onClose={() => setViewingPhoto(false)}
      />
    </>
  );

  const deleteConfirm = (
    <ConfirmModal
      visible={deleteOpen && purchase !== null}
      title={t("deleteHistoryTitle")}
      message={t("deleteHistoryMessage")}
      confirmLabel={t("delete")}
      cancelLabel={t("cancel")}
      icon="trash-outline"
      error={deleteError}
      loading={deleteBusy}
      onConfirm={() => void confirmDelete()}
      onCancel={() => {
        if (deleteBusy) return;
        setDeleteOpen(false);
        setDeleteError(null);
      }}
    />
  );

  if (presentation === "pane") {
    if (!visible || !purchase) return null;
    const costOpen = costPromptOpen;
    return (
      // Shown in the page, not in a sheet: rows already follow the language.
      <InlinePane>
        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 pb-10 pt-2"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {costOpen ? (
            <View className="gap-3">
              <Pressable
                onPress={() => {
                  if (isSubmitting) return;
                  setCostPromptOpen(false);
                  setError(null);
                }}
                accessibilityRole="button"
                accessibilityLabel={t("back")}
                className="flex-row items-center gap-1 self-start active:opacity-80"
              >
                <Ionicons
                  name={isRTL ? "chevron-forward" : "chevron-back"}
                  size={18}
                  color={colors.accentText}
                />
                <AppText className="text-sm font-semibold text-cove-accent-text">
                  {t("back")}
                </AppText>
              </Pressable>
              {costSheets}
            </View>
          ) : (
            detailBody
          )}
        </ScrollView>
        {deleteConfirm}
        {photoLayers}
      </InlinePane>
    );
  }

  return (
    <>
      <FormSheetModal
        visible={visible && purchase !== null && !costPromptOpen && !deleteOpen}
        covered={chooser.covered}
        onClose={close}
        onShow={() => {
          if (!purchase) return;
          syncFromPurchase(purchase);
        }}
      >
        {detailBody}
      </FormSheetModal>
      {costSheets}
      {deleteConfirm}
      {photoLayers}
    </>
  );
}

function EditItemForm({
  purchase,
  name,
  quantity,
  unit,
  notes,
  category,
  urgent,
  pinned,
  pinBaseline,
  photoChanged,
  quantityError,
  error,
  photo,
  isSubmitting,
  onClose,
  onChangeName,
  onChangeQuantity,
  onChangeUnit,
  onChangeNotes,
  onChangeCategory,
  onChangeUrgent,
  onChangePinned,
  onSubmit,
  onMarkBought,
}: {
  purchase: Purchase | null;
  name: string;
  quantity: string;
  unit: string;
  notes: string;
  category: PurchaseCategory;
  urgent: boolean;
  pinned: boolean;
  pinBaseline: boolean;
  photoChanged: boolean;
  quantityError?: string;
  error: string | null;
  photo: ReactNode;
  isSubmitting: boolean;
  onClose?: () => void;
  onChangeName: (value: string) => void;
  onChangeQuantity: (value: string) => void;
  onChangeUnit: (value: string) => void;
  onChangeNotes: (value: string) => void;
  onChangeCategory: (value: PurchaseCategory) => void;
  onChangeUrgent: (value: boolean) => void;
  onChangePinned: (value: boolean) => void;
  onSubmit: () => void;
  onMarkBought: () => void;
}) {
  const { t, locale } = useI18n();
  const parsedQuantity = parseQuantity(quantity);
  const hasChanges = Boolean(
    purchase &&
      (name.trim() !== purchase.name.trim() ||
        (parsedQuantity === null
          ? quantity.trim() !== String(purchase.quantity)
          : parsedQuantity !== purchase.quantity) ||
        unit.trim() !== (purchase.unit ?? "").trim() ||
        notes.trim() !== (purchase.notes ?? "").trim() ||
        category !== purchase.category ||
        urgent !== purchase.urgent ||
        pinned !== pinBaseline ||
        photoChanged),
  );

  const dateLabel = purchase
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", {
        month: "short",
        day: "numeric",
      }).format(new Date(purchase.createdAt))
    : null;
  const subtitle = purchase
    ? [t("addedByName", { name: purchase.addedByName }), dateLabel].filter(Boolean).join(" · ")
    : undefined;

  return (
    <FloatedCard>
      <ItemSheetForm
        title={t("editItem")}
        subtitle={subtitle}
        onClose={onClose}
        name={name}
        onChangeName={onChangeName}
        quantity={quantity}
        onChangeQuantity={onChangeQuantity}
        quantityError={quantityError}
        unit={unit}
        onChangeUnit={onChangeUnit}
        urgent={urgent}
        onChangeUrgent={onChangeUrgent}
        category={category}
        onChangeCategory={onChangeCategory}
        notes={notes}
        onChangeNotes={onChangeNotes}
        photo={photo}
        extra={
          <ItemSheetToggle
            label={t("pinSelected")}
            icon="pin"
            value={pinned}
            onChange={onChangePinned}
          />
        }
        error={error}
        // One button: "Mark as bought" until something changes, then "Save changes".
        submitLabel={hasChanges ? t("saveChanges") : t("markBought")}
        canSubmit={hasChanges ? Boolean(name.trim()) : true}
        submitting={isSubmitting}
        onSubmit={hasChanges ? onSubmit : onMarkBought}
      />
    </FloatedCard>
  );
}

/** When it was bought, in the app's language. */
function purchaseDate(purchase: Purchase, locale: string) {
  const when = purchase.boughtAt ?? purchase.createdAt;
  return when
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(new Date(when))
    : null;
}

/**
 * A bought item being edited in History: the same form as a needed item, minus
 * urgent, plus its cost. Who added and bought it, and when, stay as they were.
 */
function HistoryEditForm({
  purchase,
  name,
  quantity,
  unit,
  notes,
  category,
  costText,
  costInvalid,
  currency,
  costsEnabled,
  photoChanged,
  quantityError,
  error,
  photo,
  isSubmitting,
  onCancel,
  onChangeName,
  onChangeQuantity,
  onChangeUnit,
  onChangeNotes,
  onChangeCategory,
  onChangeCost,
  onSubmit,
}: {
  purchase: Purchase;
  name: string;
  quantity: string;
  unit: string;
  notes: string;
  category: PurchaseCategory;
  costText: string;
  costInvalid: boolean;
  currency: string;
  costsEnabled: boolean;
  photoChanged: boolean;
  quantityError?: string;
  error: string | null;
  photo: ReactNode;
  isSubmitting: boolean;
  onCancel: () => void;
  onChangeName: (value: string) => void;
  onChangeQuantity: (value: string) => void;
  onChangeUnit: (value: string) => void;
  onChangeNotes: (value: string) => void;
  onChangeCategory: (value: PurchaseCategory) => void;
  onChangeCost: (value: string) => void;
  onSubmit: () => void;
}) {
  const { t, locale, isRTL } = useI18n();
  const { colors, scheme } = useTheme();
  const lens = useGlassThemeLiquid();
  const dark = scheme === "dark";
  const parsedQuantity = parseQuantity(quantity);
  const parsedCost = parseCostInput(costText);
  const savedCost = purchase.cost ?? null;
  const costChanged =
    costsEnabled &&
    (parsedCost === null || !Number.isNaN(parsedCost)
      ? parsedCost !== savedCost
      : costText.trim() !== "");
  const hasChanges =
    name.trim() !== purchase.name.trim() ||
    (parsedQuantity === null
      ? quantity.trim() !== String(purchase.quantity)
      : parsedQuantity !== purchase.quantity) ||
    unit.trim() !== (purchase.unit ?? "").trim() ||
    notes.trim() !== (purchase.notes ?? "").trim() ||
    category !== purchase.category ||
    costChanged ||
    photoChanged;

  const dateLabel = purchaseDate(purchase, locale);
  const locked = [
    { label: t("addedBy"), value: purchase.addedByName },
    purchase.boughtByName ? { label: t("boughtBy"), value: purchase.boughtByName } : null,
    dateLabel ? { label: t("bought"), value: dateLabel } : null,
  ].filter((fact): fact is { label: string; value: string } => fact !== null);
  const line = dark ? withAlpha(colors.white, 0.08) : withAlpha("#12141A", 0.08);
  const danger = dark ? "#F07178" : "#C2414A";

  return (
    <FloatedCard>
      <ItemSheetForm
        title={t("editPurchaseTitle")}
        onClose={onCancel}
        name={name}
        onChangeName={onChangeName}
        quantity={quantity}
        onChangeQuantity={onChangeQuantity}
        quantityError={quantityError}
        unit={unit}
        onChangeUnit={onChangeUnit}
        category={category}
        onChangeCategory={onChangeCategory}
        notes={notes}
        onChangeNotes={onChangeNotes}
        photo={photo}
        extra={
          <View className="gap-3">
            {costsEnabled ? (
              <View
                className="flex-row items-center gap-3 rounded-2xl px-4"
                style={{
                  height: 48,
                  backgroundColor: lens
                    ? "transparent"
                    : dark
                      ? withAlpha(colors.white, 0.05)
                      : withAlpha("#12141A", 0.04),
                  borderWidth: 1,
                  borderColor: costInvalid ? danger : "transparent",
                }}
              >
                <GlassLens radius={16} />
                <Ionicons name="cash-outline" size={18} color={colors.accentText} />
                <AppText className="min-w-0 flex-1 text-sm text-cove-ink" numberOfLines={1}>
                  {t("itemCost")}
                </AppText>
                <AppText className="text-xs font-semibold" style={{ color: colors.accentText }}>
                  {currencySymbol(currency)}
                </AppText>
                <TextInput
                  value={costText}
                  onChangeText={onChangeCost}
                  placeholder={caretGap(t("costPlaceholder"))}
                  {...caretColors(colors.accentText)}
                  placeholderTextColor={withAlpha(colors.muted, 0.55)}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  accessibilityLabel={t("itemCost")}
                  textAlign={isRTL ? "left" : "right"}
                  allowFontScaling={false}
                  style={[
                    singleLineInput,
                    { minWidth: 70, fontFamily: appFont.semibold, fontSize: 15, color: colors.ink },
                  ]}
                />
              </View>
            ) : null}
            <View>
              {locked.map((fact, index) => (
                <View
                  key={fact.label}
                  accessible
                  accessibilityLabel={`${t("lockedField", { label: fact.label })}: ${fact.value}`}
                  className="flex-row items-center gap-2 py-2.5"
                  style={index < locked.length - 1 ? { borderBottomWidth: 1, borderBottomColor: line } : undefined}
                >
                  <Ionicons name="lock-closed" size={13} color={withAlpha(colors.muted, 0.8)} />
                  <AppText className="text-sm text-cove-muted">{fact.label}</AppText>
                  <AppText
                    className="min-w-0 flex-1 text-sm text-cove-muted"
                    style={{ textAlign: isRTL ? "left" : "right" }}
                    numberOfLines={1}
                  >
                    {fact.value}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        }
        error={error}
        submitLabel={t("saveChanges")}
        canSubmit={hasChanges && Boolean(name.trim())}
        submitting={isSubmitting}
        onSubmit={onSubmit}
      />
    </FloatedCard>
  );
}

function HistoryItemCard({
  purchase,
  currency,
  costsEnabled,
  error,
  photo,
  showClose = true,
  onEdit,
  onAskDelete,
  onClose,
}: {
  purchase: Purchase;
  currency: string;
  costsEnabled: boolean;
  error: string | null;
  photo: ReactNode;
  showClose?: boolean;
  onEdit: () => void;
  onAskDelete?: () => void;
  onClose: () => void;
}) {
  const { t, locale, isRTL } = useI18n();
  const { colors, scheme } = useTheme();
  const lens = useGlassThemeLiquid();
  const categoryLabel = useCategoryLabel(purchase.category);
  const quantityLabel = purchase.unit
    ? `${purchase.quantity} ${purchase.unit}`
    : `${purchase.quantity}`;
  const dateLabel = purchaseDate(purchase, locale);
  const costLabel = costsEnabled
    ? formatMoney(purchase.cost, currency, t("noPrice"))
    : null;
  const facts = [
    { label: t("quantity"), value: quantityLabel },
    { label: t("category"), value: categoryLabel },
    costLabel ? { label: t("itemCost"), value: costLabel } : null,
    { label: t("addedBy"), value: purchase.addedByName },
    purchase.boughtByName ? { label: t("boughtBy"), value: purchase.boughtByName } : null,
    dateLabel
      ? {
          label: purchase.status === "bought" ? t("bought") : t("addedBy"),
          value: dateLabel,
        }
      : null,
  ].filter((fact): fact is { label: string; value: string } => fact !== null);

  return (
    <FloatedCard>
      <FloatedCardHeader
        title={purchase.name}
        trailing={
          <View className="flex-row items-center gap-2">
            {onAskDelete ? (
              <Pressable
                onPress={onAskDelete}
                accessibilityRole="button"
                accessibilityLabel={t("delete")}
                hitSlop={8}
                className="h-9 w-9 items-center justify-center rounded-full active:opacity-80"
                style={{
                  backgroundColor: lens
                    ? "transparent"
                    : scheme === "dark"
                      ? "rgba(240, 113, 120, 0.16)"
                      : "rgba(194, 65, 74, 0.1)",
                }}
              >
                <GlassLens tone="danger" />
                <Ionicons
                  name="trash-outline"
                  size={16}
                  color={scheme === "dark" ? "#F07178" : "#C2414A"}
                />
              </Pressable>
            ) : null}
            <StatusBadge status={purchase.status} />
          </View>
        }
      />

      <View className="gap-3">
        <FloatedCardSection title={t("formEssentials")}>
          {facts.map((fact, index) => (
            <View
              key={`${fact.label}-${fact.value}`}
              className="flex-row items-center justify-between gap-4 py-1"
              style={
                index < facts.length - 1
                  ? {
                      borderBottomWidth: 1,
                      borderBottomColor:
                        scheme === "dark"
                          ? withAlpha(colors.white, 0.08)
                          : withAlpha("#12141A", 0.08),
                      paddingBottom: 10,
                      marginBottom: 2,
                    }
                  : undefined
              }
            >
              <AppText className="text-sm text-cove-muted">{fact.label}</AppText>
              <AppText
                className="min-w-0 flex-1 text-base font-semibold text-cove-ink"
                style={{ textAlign: isRTL ? "left" : "right" }}
                numberOfLines={2}
              >
                {fact.value}
              </AppText>
            </View>
          ))}
        </FloatedCardSection>

        {purchase.notes ? (
          <FloatedCardSection title={t("notes")} divided>
            <AppText className="text-base font-medium text-cove-ink">{purchase.notes}</AppText>
          </FloatedCardSection>
        ) : null}

        {photo}

        <FormMessage message={error} />
      </View>

      <FloatedCardActions>
        <AppButton
          compact
          label={t("editPurchase")}
          variant="secondary"
          onPress={onEdit}
          style={{ flex: 1 }}
        />
        {showClose ? (
          <AppButton
            compact
            label={t("close")}
            variant="primary"
            onPress={onClose}
            style={{ flex: 1 }}
          />
        ) : null}
      </FloatedCardActions>
    </FloatedCard>
  );
}
