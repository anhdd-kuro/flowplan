"use client";
// The language in the browser: provided by the root layout, switchable.
// Switching stores the choice in a cookie for a year and reloads, so server
// and client render the same language.
import { createContext, useContext, useMemo } from "react";
import { LOCALE_COOKIE, translate, type Locale } from "@/modules/i18n/i18n";
import { PAGE_LOCALE } from "@/modules/i18n/locale-tag";
import { translateLabel } from "@/modules/i18n/i18n-labels";
import { saveStatusLabel, saveStatusOf, type SaveStatus } from "@/modules/document-model/save-status";

// Without a provider (a React root of its own in the editor): the page's
// language in the browser (DEFAULT_LOCALE when it names none), German on
// the server (modules/i18n/locale-tag.ts).
const LocaleContext = createContext<Locale>(PAGE_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}
export function useLocale() {
  return useContext(LocaleContext);
}
// t("Anmelden", "Sign in"); t(label) alone translates a label from the
// German tables in lib (operators, rollups, formats …).
// The same function for as long as the language stays: effects that list
// `t` as a dependency must not run again on every render (the sign-in
// methods reloaded themselves in a loop – about 200,000 requests a day while
// the account settings were open).
export function useT() {
  const locale = useContext(LocaleContext);
  return useMemo(() => {
    const pick = translate(locale);
    return (de: string, en?: string) => (en === undefined ? translateLabel(de, locale) : pick(de, en));
  }, [locale]);
}
// Stores the language for this address. Copies of the cookie for parent
// domains (flowplan.org shares one with the website and the docs) are
// removed, so the server never reads an older one.
export function writeLocaleCookie(locale: Locale | null) {
  const parts = location.hostname.split(".");
  for (let i = 0; i < parts.length - 1; i++)
    document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0; samesite=lax; domain=${parts.slice(i).join(".")}`;
  document.cookie = `${LOCALE_COOKIE}=${locale ?? ""}; path=/; max-age=${locale ? 31536000 : 0}; samesite=lax`;
}
export function setLocale(locale: Locale) {
  writeLocaleCookie(locale);
  location.reload();
}
// Back to the browser's language.
export function clearLocale() {
  writeLocaleCookie(null);
  location.reload();
}
// Saving states travel through the app as keys (modules/document-model/save-status.ts) and are
// put into words only where they are shown. Callers that still report the
// German words get the same labels; anything else is shown as it is.
export function useStatusLabel() {
  const locale = useLocale();
  const pick = translate(locale);
  return (status: SaveStatus | string) => {
    const known = saveStatusOf(status);
    return known ? saveStatusLabel(known, pick) : status;
  };
}

