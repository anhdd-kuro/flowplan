import "@/modules/ui/ui/tailwind.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./scrollbars.css";
import "./expand-viewer.css";
import "./mobile-ux.css";
import "./whiteboard-diagrams.css";
import "./whiteboard-board.css";
import "./whiteboard-facilitation.css";
import "./whiteboard-racks.css";
import "./whiteboard-draw.css";
import "./whiteboard-title-card.css";
import "./contacts.css";
import "./issue-links.css";
import "./page-properties.css";
import "./record-sections.css";
import "./option-colors.css";
import "./timeline.css";
import "./collections.css";
import "./library.css";
import "./subspaces.css";
import "./document-list.css";
import "./instance-move.css";
import "./backup-restore.css";
import "./admin-monitoring.css";
import "./admin-users.css";
import "./new-page-dialog.css";
import "./move-target-picker.css";
import "./inbox-sort.css";
import "katex/dist/katex.min.css";
import "./share-dialog.css";
import "./notebook-panels.css";
import "./notebook-text-style.css";
import "./notebook-tape.css";
import "./workspace-look.css";
import "./link-rules.css";
import "./print-options.css";
import "./page-icon-inline.css";
import "./tabs-block.css";
import "./columns-block.css";
import "./query-block.css";
import "./page-blocks.css";
import "./page-embed.css";
import "./emergency-access.css";
import "./dead-man-switch.css";
import "./protected-pages.css";
import "./brand-mark.css";
import "./onboarding-migrate.css";
import "./study.css";
import "./ai-quota.css";
import "./settings-usage.css";
import "./settings-screen.css";
import "./feature-cards.css";
import "./feature-assistant.css";
import "./step-dialog.css";
import "./workspace-wizard.css";
import "./setup-wizards.css";
import "./import-wizard.css";
import "./comment-margin.css";
import "./comment-content.css";
import "./side-panel.css";
import "./confirm-dialog.css";
import "./content-reports.css";
import "./content-manager.css";
import "./group-access.css";
import "./settings-dialog.css";
import "./database-phone.css";
import "./block-display.css";
import "./home-tasks-widget.css";
import "./postpone-options.css";
import "./checklist-view.css";
import { requestLocale } from "@/modules/auth/i18n-server";
import { localeTag, translate } from "@/modules/i18n/i18n";
import { siteUrl } from "@/modules/publishing/seo";
import { LocaleProvider } from "@/modules/i18n/ui/i18n";
import { catalogHead } from "@/modules/i18n/catalog-parts-server";
import { PATH_HEADER } from "@/modules/i18n/catalog-parts-client";
import { PdfViewerHost } from "@/modules/pdf/ui/pdf-viewer";
import { FileImageHost } from "@/modules/databases/ui/file-image-viewer";
import { ExpandHost } from "@/modules/editor-kit/ui/expand-host";
import { ModelViewerHost } from "@/modules/viewers/ui/model-viewer";
import { HtmlViewerHost } from "@/modules/viewers/ui/html-viewer";
import { SheetViewerHost } from "@/modules/viewers/ui/sheet-viewer";
import { OfficeViewerHost } from "@/modules/viewers/ui/office-viewer";
import { ClipboardFallback } from "@/modules/ui/ui/clipboard-fallback";
import { ConfirmHost } from "@/modules/ui/ui/confirm-dialog";
import { headers } from "next/headers";
import { THEME_SCRIPT } from "@/modules/appearance/theme";
import { HeadScripts } from "@/modules/app-shell/ui/head-scripts";
import { ROUTE_PENDING_SCRIPT } from "@/modules/app-shell/route-pending";
import { UUID_POLYFILL_SCRIPT } from "@/modules/shared/uuid-polyfill";
import { NativeAppZoomLock } from "@/modules/mobile/ui/native-app-zoom-lock";
import { TouchFeedback } from "@/modules/ui/ui/touch-feedback";
import { APP_BARS_SCRIPT } from "@/modules/mobile/app-safe-areas";
import { runningBuild } from "@/modules/offline/offline-assets-server";
import { BUILD_META, selfHealScript } from "@/modules/platform/stale-copy";
import { contentLabelsCss } from "@/modules/documents/content-labels";
import { PUBLIC_PAGES_META, publicPagesOrigin } from "@/modules/publishing/public-pages";
// Pages reach the files module without api.ts: how it asks chat and databases (modules/files/file-containers.ts).
import "@/modules/api/file-containers-registration";
export async function generateMetadata(): Promise<Metadata> {
  const locale = await requestLocale();
  const say = translate(locale);
  const title = say("K-Note — Dein Raum für Ideen", "K-Note — Room for your ideas");
  const description = say("K-Note: Dokumente, Datenbanken, Whiteboards und Journal in einem Arbeitsbereich. Open Source, ohne Tracking.", "K-Note: documents, databases, whiteboards and a journal in one workspace. Open source, without tracking.");
  return {
  metadataBase: new URL(siteUrl()),
  title,
  description,
  applicationName: "K-Note",
  // Workspaces are private; the public pages switch indexing on.
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: "K-Note",
    title,
    description,
    // Open Graph wants language_REGION: "zh-Hant-TW" → "zh_TW".
    locale: localeTag(locale).replace(/-(?:[A-Za-z]{4}-)?/, "_"),
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "K-Note" }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "K-Note", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};
}
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Edge to edge on phones: the page keeps clear of the system bars itself
  // (safe areas in globals.css), the iOS app shows it full screen.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#202020" },
  ],
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await requestLocale();
  // The page's own scripts carry the nonce of the Content Security Policy (proxy.ts).
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") || undefined;
  // The catalogue parts of this page's route (proxy.ts names the address).
  const catalog = await catalogHead(locale, requestHeaders.get(PATH_HEADER));
  const build = runningBuild();
  // The address for public pages (PUBLIC_PAGES_URL, #819): share dialogs
  // build their links with it (modules/publishing/public-pages.ts clientPublicBase).
  const publicPages = publicPagesOrigin();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* The build this page belongs to, and what the page does when its
            files are gone – an outdated stored copy (modules/platform/stale-copy.ts, #61). */}
        <meta name={BUILD_META} content={build} />
        {publicPages && <meta name={PUBLIC_PAGES_META} content={publicPages} />}
        <HeadScripts>
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: selfHealScript(build) }} />
          {/* Light or dark before the first paint (modules/appearance/theme.ts). */}
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
          {/* A reload on another place than the start page (#page=…,
              #settings/…): a placeholder instead of the server's start page
              until the app shows that place (modules/app-shell/route-pending.ts). */}
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: ROUTE_PENDING_SCRIPT }} />
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: UUID_POLYFILL_SCRIPT }} />
          {/* The Android app's own bars instead of the page's safe areas
              (modules/mobile/app-safe-areas.ts, #61). */}
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: APP_BARS_SCRIPT }} />
          {/* The catalogue of a language beyond German and English, before the
              app (modules/i18n/i18n-catalogs.ts) – only on such pages: the parts
              of this route, and where the code finds the parts it loads later
              (modules/i18n/catalog-parts-server.ts). */}
          {catalog && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: catalog.config }} />}
          {catalog?.scripts.map((src) => <script key={src} nonce={nonce} src={src} />)}
          {/* Keep the stylesheet after the scripts so it cannot block their execution. */}
          <link rel="stylesheet" href="/fonts.css" />
        </HeadScripts>
        <link
          rel="preload"
          href="/fonts/instrument-sans-latin-standard-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin=""
        />
        {/* The labels the style sheets draw (page break, callouts) in the
            page's language, from the translations (modules/documents/content-labels.ts). */}
        <style data-content-labels="" dangerouslySetInnerHTML={{ __html: contentLabelsCss(translate(locale)) }} />
      </head>
      <body>
        <LocaleProvider locale={locale}>
          <NativeAppZoomLock />
          {/* Press feedback under a finger and ticks in the app (#777). */}
          <TouchFeedback />
          {children}
          <PdfViewerHost />
          {/* Images of a Files property (#928). */}
          <FileImageHost />
          {/* Images and diagrams of documents, enlarged (#1046). */}
          <ExpandHost />
          <ModelViewerHost />
          <HtmlViewerHost />
          <SheetViewerHost />
          <OfficeViewerHost />
          {/* Copy buttons on a plain-http instance (#62). */}
          <ClipboardFallback />
          <ConfirmHost />
        </LocaleProvider>
      </body>
    </html>
  );
}
