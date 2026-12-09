"use client";
// Replaces the root layout when it fails itself (#47): its own document,
// without the app's styles and language provider, so the text follows the
// browser's language and the look stays plain.
import { useEffect } from "react";
import { DEFAULT_LOCALE, LOCALES, translate, type Locale } from "@/modules/i18n/i18n";
import { CHECK_EVENT, STALE_CHUNK_EVENT } from "@/modules/platform/stale-copy";

function browserLocale(): Locale {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  const tag = (navigator.language || "").slice(0, 2).toLowerCase();
  return (LOCALES as string[]).includes(tag) ? (tag as Locale) : DEFAULT_LOCALE;
}

// This page cannot wait for a catalogue: the default language's texts
// (locales/ja.json) are here, so a page in lang="ja" does not read English.
const JAPANESE: Record<string, string> = {
  "Not available offline – try again when you're online.": "オフラインでは利用できません – オンラインになってからもう一度お試しください。",
  "Something went wrong.": "問題が発生しました。",
  "Try again": "再試行",
};
const texts = (locale: Locale) => (locale === "ja" ? (_de: string, en: string) => JAPANESE[en] ?? en : translate(locale));

export default function GlobalError({ error, retry, reset }: { error: unknown; retry: () => void; reset: () => void }) {
  const t = texts(browserLocale());
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  useEffect(() => {
    console.error(error);
    // Perhaps a page of an older build (modules/platform/stale-copy.ts, #61, #182): it
    // loads the live one once when the server runs a newer build.
    const chunk = (error as { name?: unknown } | null)?.name === "ChunkLoadError";
    window.dispatchEvent(new Event(chunk ? STALE_CHUNK_EVENT : CHECK_EVENT));
  }, [error]);
  return (
    <html lang={browserLocale()}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "Canvas", color: "CanvasText", colorScheme: "light dark" }}>
        <title>Flowplan</title>
        <main role="alert" style={{ maxWidth: 420, margin: "18vh auto 0", padding: "0 20px", textAlign: "center", lineHeight: 1.5 }}>
          <h1 style={{ fontSize: 20, fontWeight: 600 }}>
            {offline
              ? t("Nicht offline verfügbar – versuche es wieder, wenn du online bist.", "Not available offline – try again when you're online.")
              : t("Etwas ist schiefgelaufen.", "Something went wrong.")}
          </h1>
          <button type="button" style={{ font: "inherit", padding: "8px 16px", borderRadius: 8, cursor: "pointer" }} onClick={() => (navigator.onLine ? retry() : reset())}>
            {t("Erneut versuchen", "Try again")}
          </button>
        </main>
      </body>
    </html>
  );
}
