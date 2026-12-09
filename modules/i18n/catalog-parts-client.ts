// The parts of the catalogue that code loaded later (import()) needs, in
// the browser. The page's head registers the parts of its route and says
// where the others are (modules/i18n/catalog-parts-server.ts, catalogHead);
// each file of later-loaded code that has texts starts with
//   await loadCatalogParts(["settings", "shared"]);
// (added by scripts/i18n-parts-loader.cjs in the build), so it runs only once
// its texts are registered – the screen waits for them like for its code,
// and never shows them in English first. German and English pages, the
// server and the development server have nothing to load.
import { registerCatalog, registeredCatalog, type Catalog } from "./i18n-catalogs";

export const PARTS_GLOBAL = "flowplanCatalogParts";
// The page's address as proxy.ts saw it (after a custom domain's rewrite),
// for the head parts of its route.
export const PATH_HEADER = "x-flowplan-path";
// lazy: part → address; all: every part's address (the offline copy).
export type PartsConfig = { locale: string; lazy: Record<string, string>; all: string[] };
const config = (): PartsConfig | undefined => (globalThis as Record<string, unknown>)[PARTS_GLOBAL] as PartsConfig | undefined;

const loading = new Map<string, Promise<void>>();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPart(url: string): Promise<Catalog> {
  let failure: unknown;
  // A short hiccup is tried again; the offline copy's service worker answers
  // from its cache (public/sw.js).
  for (const delay of [0, 500, 2000]) {
    if (delay) await wait(delay);
    try {
      const response = await fetch(url, { credentials: "same-origin" });
      if (response.ok) return (await response.json()) as Catalog;
      failure = new Error(`HTTP ${response.status}`);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}
function loadPart(locale: string, name: string, url: string): Promise<void> {
  let pending = loading.get(name);
  if (!pending) {
    pending = fetchPart(url).then(
      (part) => registerCatalog(locale, Object.assign(registeredCatalog(locale) ?? {}, part)),
      (error: unknown) => {
        // Never stuck: the texts show in English, the next screen tries again.
        loading.delete(name);
        console.error(`[i18n] Could not load the catalogue part "${name}":`, error);
      },
    );
    loading.set(name, pending);
  }
  return pending;
}
export function loadCatalogParts(names: readonly string[]): Promise<void> | undefined {
  const parts = typeof window === "undefined" ? undefined : config();
  if (!parts) return undefined;
  const pending = names.filter((name) => Object.hasOwn(parts.lazy, name)).map((name) => loadPart(parts.locale, name, parts.lazy[name]));
  return pending.length ? Promise.all(pending).then(() => undefined) : undefined;
}
// Every part's address, for the offline copy; [] without parts.
export const catalogPartAddresses = (): string[] => (typeof window === "undefined" ? [] : (config()?.all ?? []));
