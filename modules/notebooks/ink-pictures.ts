// Handwriting in read-only places on the server: drawing blocks become SVG
// pictures (modules/notebooks/ink/svg.ts) with their typed and recognised
// text; callers have checked that the page may be read. Cut out of
// ink-export.ts verbatim so study cards (modules/study/study-session.ts)
// need no published-page exports.
import { exportSheetPaper } from "./sheet-paper";
import { drawBlockHeight, drawBlockId, drawBlockPaper, DRAW_BLOCK_WIDTH } from "../document-model/draw-block-node";
import { blockPaperLayout, paperLayout, paperSvg } from "@/modules/shared/notebook-paper";
import { imageDataUrls, pageFileIds } from "./notebook-images";
import { notebookPaper, notebookSheets } from "./notebook-read";
import { pageInkDocs } from "./page-ink-store";
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pageInkTable } from "@/modules/platform/db-schema/page-ink";
import { inkSvg } from "./ink/svg";
import { emptyInk, inkFiles, inkText, type InkItem } from "@/modules/shared/ink/model";
import { ct } from "@/modules/platform/content-locale";
import { escaped } from "@/modules/document-model/document-server";
import type { Page } from "@/modules/shared/types";
import { replaceAsync } from "@/modules/shared/each-async";

export type InkPicture = { svg: string | null; text: string; width: number; height: number };

async function pictureUrls(pageId: string, items: InkItem[], paperFile?: string) {
  const files = inkFiles(items);
  if (paperFile) files.push(paperFile);
  return files.length ? await imageDataUrls(files, await pageFileIds(pageId)) : new Map<string, string>();
}

// Which record's drawing blocks a database page shows (#812): one record's
// (`row`), or any record the caller lets through (`rows`, the exports: the
// records the person may read). Pages have their own surfaces only.
export type InkRecords = { row?: string; rows?: (rowId: string) => boolean | Promise<boolean> };
async function surfaceInk(page: Pick<Page, "id" | "kind">, surface: string, records: InkRecords) {
  if (page.kind !== "database") return (await pageInkDocs(page.id)).get(surface);
  if (records.row) return (await pageInkDocs(page.id, records.row)).get(surface);
  const owner = (
    await orm
      .select({ row_id: pageInkTable.row_id })
      .from(pageInkTable)
      .where(and(eq(pageInkTable.page_id, page.id), eq(pageInkTable.surface, surface)))
      .limit(1)
  )[0]?.row_id;
  if (!owner || !records.rows || !(await records.rows(owner))) return undefined;
  return (await pageInkDocs(page.id, owner)).get(surface);
}

// A drawing block of a document (attributes as stored in its HTML) or a
// sheet of a notebook; null when the page has no such surface.
export async function inkPicture(
  page: Pick<Page, "id" | "kind" | "title">,
  attrs: { id?: unknown; height?: unknown; paper?: unknown },
  records: InkRecords = {},
): Promise<InkPicture | null> {
  const surface = drawBlockId(attrs.id);
  if (!surface) return null;
  const ink = await surfaceInk(page, surface, records);
  const items = ink?.doc.pages[surface] || [];
  const text = [inkText(ink?.doc || emptyInk()), ink?.recognized || ""].filter(Boolean).join("\n");
  if (page.kind === "notebook") {
    const sheet = (await notebookSheets(page.id)).find((s) => s.id === surface);
    if (!sheet) return null;
    const { paper, size } = exportSheetPaper(await notebookPaper(page.id), sheet);
    // A PDF page as background cannot be drawn here: plain paper of its size.
    const layout = paperLayout(paper, size);
    // Pictures go into the picture itself (the export leaves Flowplan).
    const urls = await pictureUrls(page.id, items, layout.image?.file);
    const imageHref = (file: string) => urls.get(file) ?? null;
    return { svg: inkSvg(items, size, { paper: paperSvg(layout, { imageHref }), title: page.title, dark: paper.color === "dark", imageHref }), text, ...size };
  }
  const size = { width: DRAW_BLOCK_WIDTH, height: drawBlockHeight(attrs.height) };
  if (!items.length) return { svg: null, text, ...size };
  const layout = blockPaperLayout(drawBlockPaper(attrs.paper), size);
  return { svg: inkSvg(items, size, { paper: `<rect width="${size.width}" height="${size.height}" fill="#ffffff"/>` + paperSvg(layout), title: ct("Handschrift", "Handwriting") }), text, ...size };
}

// Published pages: the placeholders of drawing blocks get their picture
// (generated here from parsed ink: numbers, checked colours, escaped text).
// `row`: a record's document (its own drawing blocks). `strict`: without
// a style attribute (pages under the app's strict CSP, e.g. flashcards; the
// SVG keeps its proportions through its viewBox).
export function withInkPictures(html: string, page: Pick<Page, "id" | "kind" | "title">, { row, strict = false }: { row?: string; strict?: boolean } = {}) {
  if (!html.includes("data-ink-block")) return html;
  return replaceAsync(html, /<div([^>]*\bdata-ink-block="([\w-]{1,40})"[^>]*)>([\s\S]*?)<\/div>/g, async (match, attrs: string, blockId: string) => {
    const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
    const picture = await inkPicture(page, { id: blockId, height: attr("data-ink-height"), paper: attr("data-ink-paper") }, { row });
    if (!picture) return match;
    const body = picture.svg
      ? picture.svg.replace("<svg ", strict ? `<svg class="ink-block-picture" preserveAspectRatio="xMidYMid meet" ` : `<svg class="ink-block-picture" preserveAspectRatio="xMidYMid meet" style="aspect-ratio:${picture.width}/${picture.height}" `)
      : `<p class="ink-block-empty">${escaped(ct("Leere Zeichnung", "Empty drawing"))}</p>`;
    return `<div${attrs.replace(/\bclass="[^"]*"/, "")} class="ink-block-static">${body}</div>`;
  });
}
