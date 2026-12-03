/**
 * Texts the website shares with the app, read from the app's own files so the two never disagree:
 * the privacy policy and terms (also served by the API) and the current release notes.
 */
import { LEGAL_TEXT } from "../../backend/src/legal/legal-text";
import { messages } from "../../frontend/constants/i18n";
import type { Locale } from "./i18n";

export const legal = (locale: Locale) => LEGAL_TEXT[locale];

/** The notes shown in the app on About & help, What's new (whatsNew1, whatsNew2, ...). */
export function whatsNew(locale: Locale): string[] {
  const texts: Record<string, string> = messages[locale];
  const number = (key: string) => Number(key.replace("whatsNew", ""));
  return Object.keys(messages.en)
    .filter((key) => /^whatsNew\d+$/.test(key))
    .sort((a, b) => number(a) - number(b))
    .map((key) => texts[key])
    .filter((text): text is string => !!text);
}

/** What the app tells you before it deletes your account. */
export const deleteAccountMessage = (locale: Locale): string => messages[locale].deleteAccountMessage;
