// The language for content the server creates on behalf of a request: the
// first workspace, new databases, journal day titles, copies. Set at the
// entry points (API routes, the start page); the default language (DEFAULT_LOCALE) outside of a request.
import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_LOCALE, LOCALE_COOKIE, pickLocale, translate, type Locale } from "@/modules/i18n/i18n";
import { withReadMemo } from "@/modules/platform/read-memo";
import { ensureCatalog } from "@/modules/i18n/i18n-catalogs-server";

const store = new AsyncLocalStorage<Locale>();
export const contentLocale = (): Locale => store.getStore() ?? DEFAULT_LOCALE;
export const withContentLocale = <T>(locale: Locale, fn: () => T): T => store.run(locale, fn);
// The content language for the rest of the current asynchronous context:
// scripts and tests that work outside of a request and expect a language
// other than the default one.
export const enterContentLocale = (locale: Locale) => store.enterWith(locale);
// ct("Ohne Titel", "Untitled")
export const ct = (de: string, en: string) => translate(contentLocale())(de, en);

export function localeOfRequest(req: Request): Locale {
  const cookie = req.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim().split("="))
    .find(([name]) => name === LOCALE_COOKIE)?.[1];
  return pickLocale(cookie, req.headers.get("accept-language"));
}
// Wraps a route handler so everything it creates follows the reader's
// language (its catalogue loaded first). Permission lookups are remembered
// for the request (modules/platform/read-memo.ts).
export function withRequestLocale<A extends unknown[], R>(
  handler: (req: Request, ...rest: A) => Promise<R>,
) {
  return async (req: Request, ...rest: A) => {
    const locale = localeOfRequest(req);
    await ensureCatalog(locale);
    return await withContentLocale(locale, async () => await withReadMemo(() => handler(req, ...rest)));
  };
}
