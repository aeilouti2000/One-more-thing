export type Locale = "en" | "ar";

/** Every page exists twice: /page/ in English and /ar/page/ in Arabic. Used as getStaticPaths. */
export const localePaths = () => [{ params: { locale: undefined } }, { params: { locale: "ar" } }];

export const toLocale = (param: string | undefined): Locale => (param === "ar" ? "ar" : "en");

/** The texts live next to the markup they belong to: t("English", "العربية"). */
export const makeT = (locale: Locale) => (en: string, ar: string) => (locale === "ar" ? ar : en);

/** Address of a page in a language: href("ar", "plans") is /ar/plans/. */
export const href = (locale: Locale, page = "") => `${locale === "ar" ? "/ar" : ""}/${page ? `${page}/` : ""}`;
