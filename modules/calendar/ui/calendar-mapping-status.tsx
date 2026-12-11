"use client";
import { clockOptions } from "@/modules/ui/clock";
import { LOCALE_TAG } from "@/modules/i18n/locale-tag";
import { serverMessage } from "@/modules/i18n/server-message";
import { useT } from "@/modules/i18n/ui/i18n";
import { mappingState, unsyncedCount, type CalendarSyncMapping } from "../calendar-sync-view";

export const syncedAt = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString(LOCALE_TAG, clockOptions({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : "–";

// Where a sync stands (#964): paused while its database is in the trash or
// its view is gone, the error of the last run with the next try, or fine.
export function MappingStatus({ mapping: m }: { mapping: CalendarSyncMapping }) {
  const t = useT();
  const state = mappingState(m);
  if (state === "paused")
    return (
      <span className="error mx-0 mt-1 mb-0 block wrap-anywhere px-2.5 py-2">
        {m.pageDeleted
          ? t("Pausiert: Die Datenbank liegt im Papierkorb.", "Paused: the database is in the trash.")
          : t("Pausiert: Die Ansicht gibt es nicht mehr oder sie hat kein Datum.", "Paused: the view is gone or has no date.")}
      </span>
    );
  // Records left out are said, never skipped silently (#965).
  const left = unsyncedCount(m);
  const unsynced = left > 0 && (
    <span className="muted block text-[0.8125rem]">
      {left === 1 ? t("1 Eintrag übersprungen", "1 record skipped") : t(`${left} Einträge übersprungen`, `${left} records skipped`)}:{" "}
      {[
        m.unsynced["no-start"] && t("Ende ohne Beginn", "an end without a start"),
        m.unsynced["invalid-date"] && t("ungültiges Datum", "an invalid date"),
      ]
        .filter(Boolean)
        .join(", ")}
    </span>
  );
  if (state === "error")
    return (
      <>
        <span className="error mx-0 mt-1 mb-0 block wrap-anywhere px-2.5 py-2">
          {serverMessage(m.lastError!)}
          {m.nextAt > Date.now() && ` · ${t("nächster Versuch", "next try")} ${syncedAt(m.nextAt)}`}
        </span>
        {unsynced}
      </>
    );
  return unsynced || null;
}
