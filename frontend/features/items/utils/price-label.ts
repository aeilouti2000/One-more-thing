import type { TranslateVars, TranslationKey } from "@/constants/i18n";
import { formatMoney } from "@/features/items/utils/currency";
import type { RateUnit } from "@/features/items/utils/insights";

type Translate = (key: TranslationKey, vars?: TranslateVars) => string;

/**
 * How a remembered price reads: "JD 6.000 / kg" or "JD 2.000 / L" for weights
 * and volumes, "JD 0.890 each" for several pieces, else the amount itself.
 */
export function rememberedPriceLabel(
  price: { cost: number; each: number | null; per: RateUnit | null },
  currency: string,
  t: Translate,
) {
  if (price.each !== null && price.per === "kg") {
    return t("pricePerKg", { price: formatMoney(price.each, currency) });
  }
  if (price.each !== null && price.per === "L") {
    return t("pricePerL", { price: formatMoney(price.each, currency) });
  }
  if (price.each !== null && price.each !== price.cost) {
    return t("priceEach", { price: formatMoney(price.each, currency) });
  }
  return formatMoney(price.cost, currency);
}
