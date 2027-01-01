import { createInstance } from "i18next";
import en from "./locales/en";
import fr from "./locales/fr";

export type Locale = "fr" | "en";
export type Message = keyof typeof fr | "result";
const resources = {
  fr: { translation: fr },
  en: { translation: en satisfies Record<keyof typeof fr, string> },
};
const localeKey = "arrpilot.preview.locale";
const i18n = createInstance();
void i18n.init({
  resources,
  lng: "fr",
  fallbackLng: "fr",
  supportedLngs: ["fr", "en"],
  initAsync: false,
  interpolation: { escapeValue: false }, // React escapes values rendered as text.
});

export type Copy = (
  key: Message,
  options?: {
    count?: number;
    compatible?: number;
    rejected?: number;
    accepted?: number;
    broader?: number;
    unconfirmed?: number;
    value?: number;
    title?: string;
    status?: string;
    year?: number;
    source?: string;
    number?: number;
    present?: number;
    total?: number;
    upcoming?: number;
    unknown?: number;
    episodes?: string;
    episode?: string;
    change?: number;
    unchanged?: number;
    conflict?: number;
    observed?: number;
    configured?: number;
    effectiveBefore?: number;
    historyFrom?: string;
    historyBefore?: string;
  },
) => string;

export function copyFor(locale: Locale): Copy {
  return (key, options) => i18n.t(key, { ...options, lng: locale });
}

export function readLocale(): Locale {
  try {
    return localStorage.getItem(localeKey) === "en" ? "en" : "fr";
  } catch {
    return "fr";
  }
}

export function saveLocale(locale: Locale) {
  try {
    localStorage.setItem(localeKey, locale);
  } catch {
    // Switching languages still works when storage is disabled.
  }
}
