// Date chips (#983, modules/document-model/date-chip.ts) as the reader in the browser sees
// them: their language and clock (12 or 24 hours, #986 modules/ui/clock.ts), zone
// and today. Without the
// editor, for read-only and published pages too.
import { LOCALE_TAG } from "@/modules/i18n/locale-tag";
import { currentClockHours } from "@/modules/ui/clock";
import { localDate } from "@/modules/shared/journal-links";
import { chipFromElement, formatDateChip, type DateChipValue } from "./date-chip";

export const readerZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};
// The text and tooltip a reader sees.
export function shownDateChip(value: DateChipValue) {
  return formatDateChip(value, { tag: LOCALE_TAG, zone: readerZone(), today: localDate(), hours: currentClockHours() });
}
// The chips of stored HTML shown in the reader's format (read-only views,
// modules/documents/ui/read-only-document.tsx); the ISO value stays in `datetime`.
export function formatDateChips(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>("time[data-date-chip]")) {
    const value = chipFromElement(el);
    if (!value) continue;
    const shown = shownDateChip(value);
    el.textContent = shown.label;
    el.title = shown.title;
    el.classList.add("date-chip");
  }
}
