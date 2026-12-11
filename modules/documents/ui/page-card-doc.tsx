"use client";
// The whole document on a large page card of the board (#549), here in `documents` because
// the board (modules/whiteboards/ui/whiteboard.tsx) sits below it and gets this component as
// its `PageCardDocument` prop from every file that shows a board: the app's
// read-only renderer (modules/documents/ui/read-only-document.tsx – the one of the
// database feed, publications and templates) over the sanitized HTML of
// /api/pages/<id>/preview?full=1, kept and refreshed by card-preview.tsx.
// Loaded with the first large card (the board passes it to render.tsx as
// fullCard; modules/documents/ui/page-card-lazy.ts makes it lazy), not with every board.
// Pictures are the workspace's files (/api/files/<id>, with the session).
import { LockSimple } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { ReadOnlyDocument } from "./read-only-document";
import { PAGE_CARD_NOTE } from "@/modules/whiteboards/ui/page-card-styles";
import { useCardDocument } from "@/modules/whiteboards/ui/card-preview";

export default function PageCardDocument({ pageId }: { pageId: string }) {
  const t = useT();
  const doc = useCardDocument(pageId);
  if (doc.state === "loading") return <span className={PAGE_CARD_NOTE}>{t("Wird geladen …", "Loading …")}</span>;
  if (doc.state === "encrypted" || doc.state === "locked" || doc.state === "denied")
    return (
      <span className={PAGE_CARD_NOTE}>
        <LockSimple size={14} aria-hidden="true" />
        {doc.state === "encrypted"
          ? t("Verschlüsselt – öffne die Seite, um sie zu lesen.", "Encrypted – open the page to read it.")
          : doc.state === "locked"
            ? t("Gesperrt – öffne die Seite, um sie zu lesen.", "Locked – open the page to read it.")
            : t("Kein Zugriff auf den Inhalt.", "No access to the content.")}
      </span>
    );
  if (!doc.html) return <span className={PAGE_CARD_NOTE}>{t("Diese Seite ist noch leer.", "This page is still empty.")}</span>;
  return <ReadOnlyDocument html={doc.html} pageId={pageId} className="wb-pagecard-doc wb-page-palette min-h-0 text-md leading-[1.6] select-none" />;
}
