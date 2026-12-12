"use client";
// "14 Wertungen warten auf Verbindung" (docs/specs/flashcards.md §10.4):
// flashcard ratings made offline that wait on this device
// (modules/study/ui/offline.ts), in the style of the record queue's note.
import { cn } from "@/modules/ui/cn";
import { CloudSlash } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";

export function StudyPendingNote({ count, className = "" }: { count: number; className?: string }) {
  const t = useT();
  if (count <= 0) return null;
  return (
    <p className={`offline-pending study-pending ${cn("flex items-center gap-1.5 w-fit", className)}`} role="status">
      <CloudSlash aria-hidden />{" "}
      {count === 1 ? t("1 Wertung wartet auf Verbindung", "1 rating is waiting for the connection") : t(`${count} Wertungen warten auf Verbindung`, `${count} ratings are waiting for the connection`)}
    </p>
  );
}
