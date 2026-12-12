import type { Metadata } from "next";
import { BrandMark } from "@/modules/ui/ui/brand-mark";
import { serverT } from "@/modules/auth/i18n-server";
import { currentUser } from "@/modules/auth/auth";
import { HistoryBackLink } from "@/modules/app-shell/ui/history-back-link";

// Shown for unknown addresses and whenever a page calls notFound(), e.g. a
// published page that is no longer public.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await serverT())("Seite nicht gefunden · K-Note", "Page not found · K-Note"),
    robots: { index: false, follow: false },
  };
}

// Whether a session is open – never an error for visitors (a broken or
// expired cookie, a blocked address are just "signed out" here).
async function signedIn() {
  try {
    return !!(await currentUser());
  } catch {
    return false;
  }
}

export default async function NotFound() {
  const t = await serverT();
  const user = await signedIn();
  return (
    <main className="not-found">
      <a className="not-found-brand inline-flex items-center gap-fixed-8 self-start [font-weight:650] [text-decoration:none]" href="/">
        <BrandMark size={22} /> K-Note
      </a>
      <section className="not-found-body w-[min(theme(--spacing-fixed-560),_100%)] m-auto pt-fixed-40" aria-labelledby="not-found-title">
        <p className="not-found-code m-[0_0_theme(--spacing-fixed-6)] [font-family:var(--font-display)] text-[clamp(theme(--spacing-fixed-88),_22vw,_theme(--spacing-fixed-148))] [line-height:0.9] [letter-spacing:-0.02em] text-foreground" aria-hidden="true">
          404<span>.</span>
        </p>
        <h1 id="not-found-title">{t("Diese Seite gibt es hier nicht.", "This page doesn't exist here.")}</h1>
        <p className="not-found-lead m-[0_0_theme(--spacing-fixed-14)] text-secondary-text">
          {t("Der Link führt ins Leere. Meist hat einer dieser Gründe:", "The link leads nowhere. Usually for one of these reasons:")}
        </p>
        <ul className="not-found-reasons [display:grid] gap-fixed-10 m-[0_0_theme(--spacing-fixed-20)] p-[0] [list-style:none]">
          <li>
            <strong>{t("Nicht mehr öffentlich.", "No longer public.")}</strong>{" "}
            {t("Die Seite wurde nicht mehr geteilt oder der Link zurückgezogen.", "The page is no longer shared or the link was withdrawn.")}
          </li>
          <li>
            <strong>{t("Gelöscht oder verschoben.", "Deleted or moved.")}</strong>{" "}
            {t("Die Seite liegt im Papierkorb oder hat eine neue Adresse.", "The page is in the trash or has a new address.")}
          </li>
          <li>
            <strong>{t("Tippfehler.", "Typo.")}</strong>{" "}
            {t("Die Adresse ist unvollständig oder falsch kopiert.", "The address is incomplete or copied wrongly.")}
          </li>
        </ul>
        {user ? (
          <>
            <p className="not-found-hint m-[0_0_theme(--spacing-fixed-22)] [font-size:var(--text-base)] text-muted-foreground">
              {t(
                "Gehört die Seite zu deinem Arbeitsbereich? Über die Suche findest du sie – sofern du sie sehen darfst.",
                "Does the page belong to your workspace? Find it with the search – if you may see it.",
              )}
            </p>
            <div className="not-found-actions flex flex-wrap gap-fixed-10">
              <a className="button primary" href="/">
                {t("Zur Startseite", "Go to the start page")}
              </a>
              <HistoryBackLink className="button">{t("Zurück", "Back")}</HistoryBackLink>
              {/* The app opens its search for #search (modules/app-shell/ui/workspace-app.tsx). */}
              <a className="button" href="/#search">
                {t("Suchen", "Search")}
              </a>
            </div>
          </>
        ) : (
          <>
            <p className="not-found-hint m-[0_0_theme(--spacing-fixed-22)] [font-size:var(--text-base)] text-muted-foreground">
              {t(
                "Gehört die Seite zu deinem Arbeitsbereich? Nach der Anmeldung findest du sie über die Suche – sofern du sie sehen darfst.",
                "Does the page belong to your workspace? After signing in, find it with the search – if you may see it.",
              )}
            </p>
            <div className="not-found-actions flex flex-wrap gap-fixed-10">
              <a className="button primary" href="/">
                {t("Zur Startseite", "Go to the start page")}
              </a>
              <a className="button" href="/login">
                {t("Anmelden", "Sign in")}
              </a>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
