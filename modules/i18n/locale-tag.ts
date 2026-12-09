import { DEFAULT_LOCALE, isLocale, localeTag, translate, weekStart, type Locale } from "./i18n";

// The language tag for dates and numbers in the browser: the page's language
// (switching it reloads the page), the default language (DEFAULT_LOCALE)
// when the page names none. German – the source language, which needs no
// catalogue – on the server: modules compute texts with tr() when they load,
// before any catalogue could be there. Server components that render for
// readers pass their language explicitly.
export const PAGE_LOCALE: Locale =
  typeof document === "undefined" ? "de" : isLocale(document.documentElement.lang) ? document.documentElement.lang : DEFAULT_LOCALE;
export const LOCALE_TAG = localeTag(PAGE_LOCALE);
// The first column of calendars in the browser.
export const WEEK_START = weekStart(PAGE_LOCALE);
// For texts outside of components (tables, helpers) in the browser.
export const tr = (de: string, en: string) => translate(PAGE_LOCALE)(de, en);
