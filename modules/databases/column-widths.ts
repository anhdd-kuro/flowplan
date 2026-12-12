import type { Field } from "@/modules/shared/types";
import { showsLinkIcon } from "@/modules/database-model/cell-links";

// Default widths of a table view's columns (px) when the view has none saved
// (view.columnWidths). Dragging or typing a width in "Configure view" stays
// between COLUMN_MIN and COLUMN_MAX.
export const COLUMN_MIN = 80;
export const COLUMN_MAX = 800;
export const TITLE_COLUMN = 280;
export const OTHER_COLUMN = 180;
// Addresses shown as icons ("Als Symbol", #1079): room for the header's
// name and a few icons, not for the address.
export const ICON_COLUMN = 100;

export function clampColumnWidth(width: number): number {
  return Math.max(COLUMN_MIN, Math.min(COLUMN_MAX, width));
}

export function draggedColumnWidth(start: { startWidth: number; startX: number }, clientX: number): number {
  return clampColumnWidth(Math.round(start.startWidth + clientX - start.startX));
}

// Legacy field format preferences are retained in storage. Every date now
// uses YYYY-MM-DD, with room for HH:mm and the UTC offset whenever the field allows a time.
const DATE_COLUMN = 130;
const TIMED_COLUMN = 220;

export function defaultColumnWidth(
  field: Pick<Field, "type" | "format" | "timeFormat" | "noTime" | "linkDisplay">,
  title: boolean,
): number {
  if (title) return TITLE_COLUMN;
  if (showsLinkIcon(field)) return ICON_COLUMN;
  const timestamp = field.type === "created_at" || field.type === "updated_at";
  if (field.type !== "date" && !timestamp) return OTHER_COLUMN;
  // A date property may have a time unless "Mit Uhrzeit" is off (#327);
  // created and edited time always have one.
  const timed = timestamp || !field.noTime;
  return timed ? TIMED_COLUMN : DATE_COLUMN;
}
