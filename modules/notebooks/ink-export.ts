// Handwriting in read-only places on the server: published pages and the
// exports (PDF print view, EPUB, Word, Markdown). Drawing blocks and
// notebook sheets become SVG pictures (modules/notebooks/ink/svg.ts) with their typed and
// recognised text; callers have checked that the page may be read.
import { exportSheetPaper } from "./sheet-paper";
import { paperImageOf, paperLayout, paperSvg } from "@/modules/shared/notebook-paper";
import { notebookPaper, notebookSheets } from "./notebook-read";
import { pageInkDocs } from "./page-ink-store";
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { inkSvg } from "./ink/svg";
import { inkFiles } from "@/modules/shared/ink/model";
import { ct } from "@/modules/platform/content-locale";
import { escaped } from "@/modules/document-model/document-server";
import { publicFile } from "@/modules/publishing/publication";
import type { Identity, Page } from "@/modules/shared/types";
import { visibleRows } from "@/modules/record-access/row-access";
import { mapAsync } from "@/modules/shared/each-async";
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

// The sheets of a published notebook: pictures, or the published PDF page
// with the ink over it.
export async function publicNotebookSheets(page: Pick<Page, "id" | "title">, token: string) {
  const defaults = await notebookPaper(page.id);
  const inks = await pageInkDocs(page.id);
  return await mapAsync(await notebookSheets(page.id), async (sheet, index) => {
    const items = inks.get(sheet.id)?.doc.pages[sheet.id] || [];
    const { paper, size } = exportSheetPaper(defaults, sheet);
    const label = ct(`Blatt ${index + 1}`, `Sheet ${index + 1}`);
    // Files of the published page only (pictures, own paper, PDF pages).
    const shared = new Map<string, string | null>();
    const shareUrl = async (file: string) => {
      if (!shared.has(file))
        shared.set(
          file,
          await publicFile(token, file)
            .then(() => `/api/share/${token}/files/${file}`)
            .catch(() => null),
        );
      return shared.get(file)!;
    };
    for (const file of inkFiles(items)) await shareUrl(file);
    const imageHref = (file: string) => shared.get(file) ?? null;
    let src: string | null = null;
    if (sheet.background) src = await shareUrl(sheet.background.file);
    if (sheet.background && src)
      return { id: sheet.id, label, ...size, background: { src, page: sheet.background.page }, ink: inkSvg(items, size, { title: label, imageHref }) };
    // An own template that is a PDF page: drawn like a PDF background.
    const own = !sheet.background ? paperImageOf(paper) : null;
    if (own) await shareUrl(own.file);
    const ownSrc = own ? shared.get(own.file) : null;
    if (own?.kind === "pdf" && ownSrc)
      return { id: sheet.id, label, ...size, background: { src: ownSrc, page: 1 }, ink: inkSvg(items, size, { title: label, imageHref }) };
    const layout = paperLayout(paper, size);
    return { id: sheet.id, label, ...size, svg: inkSvg(items, size, { paper: paperSvg(layout, { imageHref }), title: label, dark: paper.color === "dark", imageHref }) };
  });
}
