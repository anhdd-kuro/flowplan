// Handwriting in read-only places on the server: published pages and the
// exports (PDF print view, EPUB, Word, Markdown). Drawing blocks and
// notebook sheets become SVG pictures (modules/notebooks/ink/svg.ts) with their typed and
// recognised text; callers have checked that the page may be read.
import { notebookSheets } from "./notebook-read";
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { ct } from "@/modules/platform/content-locale";
import { escaped } from "@/modules/document-model/document-server";
import type { Identity, Page } from "@/modules/shared/types";
import { visibleRows } from "@/modules/record-access/row-access";
import type { InkRecords } from "./ink-pictures";

export { inkPicture, withInkPictures, type InkPicture, type InkRecords } from "./ink-pictures";

// The records a person may read, for the exports (`rows` in ink-pictures.ts).
export function readableRecords(user: Identity, page: Page): InkRecords {
  return {
    rows: async (rowId) => {
      const [row] = await orm
        .select({ id: rowsTable.id, access: rowsTable.access, created_by: rowsTable.created_by })
        .from(rowsTable)
        .where(and(eq(rowsTable.id, rowId), eq(rowsTable.page_id, page.id)))
        .limit(1);
      return !!row && (await visibleRows(user, page, [row])).length > 0;
    },
  };
}

// A notebook as document HTML for the exports: per sheet a heading and a
// drawing block that the exporters turn into the sheet's picture.
export async function notebookExportHtml(page: Pick<Page, "id">) {
  return (await notebookSheets(page.id))
    .map((sheet, index) => {
      const label = sheet.background ? ct(`Blatt ${index + 1} (PDF-Seite ${sheet.background.page})`, `Sheet ${index + 1} (PDF page ${sheet.background.page})`) : ct(`Blatt ${index + 1}`, `Sheet ${index + 1}`);
      return `<h2>${escaped(label)}</h2><div data-ink-block="${sheet.id}" data-ink-height="0" data-ink-paper="blank"></div>`;
    })
    .join("");
}
