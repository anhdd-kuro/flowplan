// The record a page goes below. Cut verbatim out of
// modules/databases/record-pages.ts, which re-exports it, so that
// modules/import-export/sheet-database-place.ts can check a record parent
// without loading record-pages (one definition of the check).
import { HttpError } from "@/modules/platform/http-error";
import { requireRow } from "@/modules/record-access/require-row";
import type { Identity, Page } from "@/modules/shared/types";

// The record a page goes below: the person may edit it (and its database).
export async function requireRecordParent(user: Identity, database: Page, rowId: string) {
  if (database.kind !== "database") throw new HttpError(400, "Unterseiten gibt es nur unter Einträgen einer Datenbank.");
  const { row } = await requireRow(user, database.id, rowId, true);
  return row;
}
