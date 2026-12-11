// Notebook pages: a sequence of sheets with paper (lined, grid, … –
// modules/shared/notebook-paper.ts) or a page of an imported PDF as background, and
// handwriting on each sheet (modules/notebooks/page-ink-store.ts, surface = sheet id).
//
//   notebooks(page_id, paper)              the notebook's default paper
//   notebook_sheets(id, page_id, position, paper, background)
//     paper: the sheet's own choices over the default ({} = as the notebook)
//     background: {file, page, width, height} – page `page` of the PDF file
//                 `file` (attached to the notebook page), its size as shown
//                 in points; the ink lies over it like on a PDF.
//     paper.image: an own paper template (modules/shared/notebook-paper.ts PaperImage),
//                 a copy attached to the page (modules/notebooks/notebook-library.ts).
//   notebooks.attachments: PDFs attached to the notebook page that stay
//                 whole (#392): a list of file ids; they open in the side
//                 panel beside the sheets.
import { z } from "zod";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { filesTable } from "@/modules/platform/db-schema/files";
import { notebooksTable } from "@/modules/platform/db-schema/notebooks";
import { notebookSheetsTable } from "@/modules/platform/db-schema/notebook-sheets";
import { HttpError } from "@/modules/platform/http-error";
import { cleanPaper, DEFAULT_PAPER, fullPaper, insertAfter, MAX_IMPORT_PAGES, MAX_SHEETS, sameSheets, SHEET_ID, type Paper, type PaperOverride } from "@/modules/shared/notebook-paper";
import { copyPageInk, deleteSurface, mayEditInk, pageInkDocs, writeSurface } from "./page-ink-store";
import { emptyInk, hasInk, inkText, mapInkFiles, parseInk, serializeInk, type InkDoc } from "@/modules/shared/ink/model";
import { resolvePaperImage } from "./notebook-library";
import { cleanRecognizedText } from "@/modules/shared/ink/recognized";
import { isPdfFile } from "@/modules/shared/file-url";
import type { Identity, Page } from "@/modules/shared/types";
import { forEachAsync } from "@/modules/shared/each-async";
import { copyRecordings, recordingsArchive, recordingsArchiveSchema, restoreRecordings } from "./notebook-audio";
import { cleanLinks, cleanOutline, cleanTapes, cleanTitle, mergePdfOutline, parseLinks, parseOutline, parseTapes, type NotebookLink, type NotebookTape, type OutlineEntry } from "./notebook-organize-model";
import { organizeCommand, ORGANIZE_ACTIONS, trashSheets } from "./notebook-organize";

export { MAX_SHEETS, MAX_IMPORT_PAGES };

export type NotebookBackground = { file: string; page: number; width: number; height: number };
// title, bookmark, links, tapes: only when the sheet has them
// (modules/notebooks/notebook-organize.ts; tapes #814).
export type NotebookSheet = {
  id: string;
  position: number;
  paper: PaperOverride;
  background: NotebookBackground | null;
  title?: string;
  bookmark?: boolean;
  links?: NotebookLink[];
  tapes?: NotebookTape[];
};
// recognized: the text recognised in the handwriting (search in the overview).
export type NotebookSheetData = NotebookSheet & { ink: InkDoc; version: number; recognized?: string };
export type NotebookAttachment = { id: string; name: string };
export type NotebookPayload = { paper: Paper; sheets: NotebookSheetData[]; canEdit: boolean; outline?: OutlineEntry[]; attachments?: NotebookAttachment[] };
export const MAX_ATTACHMENTS = 50;

// The stored list: file ids, each once, at most MAX_ATTACHMENTS.
export function parseAttachmentIds(value: unknown): string[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw || "[]");
    } catch {
      raw = [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const ids = raw.filter((x): x is string => typeof x === "string" && z.uuid().safeParse(x).success).map((x) => x.toLowerCase());
  return [...new Set(ids)].slice(0, MAX_ATTACHMENTS);
}
// The attachments as shown: files of the page that are still there (not in
// the trash), in the stored order.
export async function notebookAttachments(pageId: string): Promise<NotebookAttachment[]> {
  const [notebook] = await orm.select({ attachments: notebooksTable.attachments }).from(notebooksTable).where(eq(notebooksTable.page_id, pageId)).limit(1);
  const ids = parseAttachmentIds(notebook?.attachments);
  if (!ids.length) return [];
  const files = await orm
    .select({ id: filesTable.id, name: filesTable.name })
    .from(filesTable)
    .where(and(eq(filesTable.page_id, pageId), isNull(filesTable.deleted_at), inArray(filesTable.id, ids)));
  const names = new Map(files.map((f) => [f.id.toLowerCase(), f.name || "PDF"]));
  return ids.flatMap((fid) => (names.has(fid) ? [{ id: fid, name: names.get(fid)! }] : []));
}
async function writeAttachments(pageId: string, ids: string[]) {
  await orm.update(notebooksTable).set({ attachments: JSON.stringify(parseAttachmentIds(ids)) }).where(eq(notebooksTable.page_id, pageId));
}
// Attachments of a copy: the copies' files; those not copied go.
export const remapAttachments = (ids: string[], files: Map<string, string>) =>
  ids.flatMap((fid) => {
    const copy = files.get(fid) ?? files.get(fid.toLowerCase());
    return copy ? [copy.toLowerCase()] : [];
  });

const backgroundSchema = z.object({
  file: z.uuid(),
  page: z.number().int().min(1).max(100000),
  width: z.number().finite().min(10).max(14400),
  height: z.number().finite().min(10).max(14400),
});
export function parseBackground(value: string | null | undefined): NotebookBackground | null {
  if (!value) return null;
  try {
    const parsed = backgroundSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
const parsePaper = (value: string | null | undefined): PaperOverride => {
  try {
    return cleanPaper(JSON.parse(value || "{}"));
  } catch {
    return {};
  }
};

export async function notebookPaper(pageId: string): Promise<Paper> {
  const [notebook] = await orm.select({ paper: notebooksTable.paper }).from(notebooksTable).where(eq(notebooksTable.page_id, pageId)).limit(1);
  return fullPaper(JSON.parse(notebook?.paper || "{}"));
}
// The columns of a sheet as stored.
const SHEET_COLUMNS = {
  id: notebookSheetsTable.id,
  position: notebookSheetsTable.position,
  paper: notebookSheetsTable.paper,
  background: notebookSheetsTable.background,
  title: notebookSheetsTable.title,
  bookmark: notebookSheetsTable.bookmark,
  links: notebookSheetsTable.links,
  tapes: notebookSheetsTable.tapes,
};
export async function notebookSheets(pageId: string): Promise<NotebookSheet[]> {
  const rows = await orm
    .select(SHEET_COLUMNS)
    .from(notebookSheetsTable)
    .where(eq(notebookSheetsTable.page_id, pageId))
    .orderBy(notebookSheetsTable.position, notebookSheetsTable.created_at);
  const ids = new Set(rows.map((s) => s.id));
  return rows.map((s) => {
    const links = parseLinks(s.links, ids);
    const tapes = parseTapes(s.tapes);
    return {
      id: s.id,
      position: s.position,
      paper: parsePaper(s.paper),
      background: parseBackground(s.background),
      ...(s.title ? { title: s.title } : {}),
      ...(s.bookmark ? { bookmark: true } : {}),
      ...(links.length ? { links } : {}),
      ...(tapes.length ? { tapes } : {}),
    };
  });
}
// The table of contents, without entries of sheets that are gone.
export async function notebookOutline(pageId: string, sheets?: NotebookSheet[]): Promise<OutlineEntry[]> {
  const [notebook] = await orm.select({ outline: notebooksTable.outline }).from(notebooksTable).where(eq(notebooksTable.page_id, pageId)).limit(1);
  const stored = notebook?.outline;
  return parseOutline(stored, new Set((sheets ?? (await notebookSheets(pageId))).map((s) => s.id)));
}
// A sheet's title, bookmark, links and tapes as stored (copies, restores).
export async function writeSheetMeta(sheetId: string, meta: { title?: unknown; bookmark?: unknown; links?: unknown; tapes?: unknown }) {
  await orm
    .update(notebookSheetsTable)
    .set({ title: cleanTitle(meta.title), bookmark: meta.bookmark ? 1 : 0, links: JSON.stringify(cleanLinks(meta.links)), tapes: JSON.stringify(cleanTapes(meta.tapes)) })
    .where(eq(notebookSheetsTable.id, sheetId));
}

export async function insertSheet(pageId: string, paper: PaperOverride = {}, background: NotebookBackground | null = null, sheetId: string = id()) {
  await orm.insert(notebookSheetsTable).values({
    id: sheetId,
    page_id: pageId,
    position: 0,
    paper: JSON.stringify(cleanPaper(paper)),
    background: background ? JSON.stringify(background) : null,
    created_at: Date.now(),
  });
  return sheetId;
}
export async function writeOrder(pageId: string, ids: string[]) {
  await forEachAsync(
    ids,
    async (sheetId, index) =>
      await orm
        .update(notebookSheetsTable)
        .set({ position: index })
        .where(and(eq(notebookSheetsTable.id, sheetId), eq(notebookSheetsTable.page_id, pageId))),
  );
}
export const order = async (pageId: string) => (await notebookSheets(pageId)).map((s) => s.id);

// A new notebook with its first sheet (modules/workspaces/seed.ts createPage).
export async function createNotebook(pageId: string, paper: Partial<Paper> = {}) {
  await orm
    .insert(notebooksTable)
    .values({ page_id: pageId, paper: JSON.stringify({ ...DEFAULT_PAPER, ...cleanPaper(paper) }), updated_at: Date.now() })
    .onConflictDoNothing();
  const [sheet] = await orm.select({ one: sql`1` }).from(notebookSheetsTable).where(eq(notebookSheetsTable.page_id, pageId)).limit(1);
  if (!sheet) await insertSheet(pageId);
}

export async function notebookData(user: Identity, page: Page): Promise<NotebookPayload> {
  const inks = await pageInkDocs(page.id);
  const sheets = await notebookSheets(page.id);
  return {
    paper: await notebookPaper(page.id),
    sheets: sheets.map((sheet) => {
      const ink = inks.get(sheet.id);
      return { ...sheet, ink: ink?.doc ?? emptyInk(), version: ink?.version ?? 0, ...(ink?.recognized ? { recognized: ink.recognized } : {}) };
    }),
    canEdit: await mayEditInk(user, page),
    outline: await notebookOutline(page.id, sheets),
    attachments: await notebookAttachments(page.id),
  };
}

// Each PDF page becomes a sheet with that page as background: page numbers
// from 1, the sizes as shown (rotation and crop box applied, points).
export function pdfImportSheets(fileId: string, sizes: { width: number; height: number }[]): NotebookBackground[] {
  return sizes.map((size, index) =>
    backgroundSchema.parse({ file: fileId, page: index + 1, width: Math.round(size.width * 100) / 100, height: Math.round(size.height * 100) / 100 }),
  );
}

const sheetId = z.string().regex(SHEET_ID);
const after = sheetId.nullable().optional();

// Where new sheets go: after a sheet, before the first one, or at the end.
export type SheetPlace = { after: string } | "start" | "end";
export function sheetPlace(b: Record<string, unknown>): SheetPlace {
  if (b.at === "start") return "start";
  const previous = after.parse(b.after ?? null) ?? null;
  return previous ? { after: previous } : "end";
}
// `ids` with the new sheets `created` (in their order) at `place`; an
// unknown sheet to follow puts them at the end.
export function placeSheets(ids: string[], created: string[], place: SheetPlace): string[] {
  const fresh = new Set(created);
  const list = ids.filter((x) => !fresh.has(x));
  const index = place === "start" ? 0 : place === "end" ? list.length : list.indexOf(place.after) + 1 || list.length;
  return [...list.slice(0, index), ...created, ...list.slice(index)];
}

// A sheet of the notebook, if it is there.
const sheetOf = async (pageId: string, sid: string) =>
  (
    await orm
      .select({ one: sql`1` })
      .from(notebookSheetsTable)
      .where(and(eq(notebookSheetsTable.id, sid), eq(notebookSheetsTable.page_id, pageId)))
      .limit(1)
  ).length > 0;
// The number of sheets of a notebook.
const sheetCount = async (pageId: string) =>
  (await orm.select({ n: count() }).from(notebookSheetsTable).where(eq(notebookSheetsTable.page_id, pageId)))[0]?.n ?? 0;
// The notebook's default paper, made if the notebook has no row yet.
const upsertPaper = async (pageId: string, paper: string) =>
  await orm
    .insert(notebooksTable)
    .values({ page_id: pageId, paper, updated_at: Date.now() })
    .onConflictDoUpdate({ target: notebooksTable.page_id, set: { paper: sql`excluded.paper` } });

// The notebook commands (modules/api/api.ts); `page` is checked for editing.
export async function notebookCommand(user: Identity, page: Page, action: string, b: Record<string, unknown>) {
  if (page.kind !== "notebook") throw new HttpError(400, "Kein Notizbuch.");
  await createNotebook(page.id);
  const touch = async () => await orm.update(notebooksTable).set({ updated_at: Date.now() }).where(eq(notebooksTable.page_id, page.id));
  const known = async (sid: string) => {
    if (!(await sheetOf(page.id, sid))) throw new HttpError(404, "Blatt nicht gefunden.");
    return sid;
  };
  const room = async (count: number) => {
    const n = await sheetCount(page.id);
    if (n + count > MAX_SHEETS) throw new HttpError(413, `Ein Notizbuch hat höchstens ${MAX_SHEETS} Blätter.`);
  };
  const result: Record<string, unknown> = {};
  // An own template chosen in the dialog becomes a copy on the page.
  const withImage = async (raw: unknown): Promise<PaperOverride> => {
    const paper = cleanPaper(raw);
    const image = raw && typeof raw === "object" ? await resolvePaperImage(user, page, (raw as { image?: unknown }).image) : undefined;
    if (image !== undefined) paper.image = image;
    else delete paper.image;
    return paper;
  };
  switch (action) {
    case "notebook.paper": {
      const paper = { ...(await notebookPaper(page.id)), ...(await withImage(b.paper)) };
      await orm.update(notebooksTable).set({ paper: JSON.stringify(paper) }).where(eq(notebooksTable.page_id, page.id));
      // "For all sheets": their own choices go.
      if (b.all === true)
        await orm
          .update(notebookSheetsTable)
          .set({ paper: "{}" })
          .where(and(eq(notebookSheetsTable.page_id, page.id), isNull(notebookSheetsTable.background)));
      break;
    }
    case "notebook.sheet.add": {
      const count = z.number().int().min(1).max(50).default(1).parse(b.count ?? undefined);
      await room(count);
      const place = sheetPlace(b);
      if (typeof place === "object") await known(place.after);
      const created: string[] = [];
      const own = await withImage(b.paper);
      for (let i = 0; i < count; i++) created.push(await insertSheet(page.id, own));
      await writeOrder(page.id, placeSheets(await order(page.id), created, place));
      result.created = created;
      break;
    }
    case "notebook.sheet.duplicate": {
      const source = await known(sheetId.parse(b.sheetId));
      await room(1);
      const row = (await orm.select(SHEET_COLUMNS).from(notebookSheetsTable).where(eq(notebookSheetsTable.id, source)).limit(1))[0]!;
      const sid = await insertSheet(page.id, parsePaper(row.paper), parseBackground(row.background));
      await writeSheetMeta(sid, { title: row.title, bookmark: row.bookmark, links: parseLinks(row.links), tapes: parseTapes(row.tapes) });
      await copyPageInk(page.id, page.id, new Map([[source, sid]]), user.id);
      await writeOrder(page.id, insertAfter(await order(page.id), sid, source));
      result.created = [sid];
      const ink = (await pageInkDocs(page.id)).get(sid);
      result.ink = { [sid]: { doc: ink?.doc ?? emptyInk(), version: ink?.version ?? 0 } };
      break;
    }
    case "notebook.sheet.delete": {
      // Into the notebook's trash (modules/notebooks/notebook-organize.ts): undo, restore.
      result.trashed = await trashSheets(user, page, [await known(sheetId.parse(b.sheetId))]);
      break;
    }
    case "notebook.sheet.move": {
      const next = z.array(sheetId).max(MAX_SHEETS).parse(b.order);
      if (!sameSheets(await order(page.id), next)) throw new HttpError(409, "Die Blätter haben sich inzwischen geändert.");
      await writeOrder(page.id, next);
      break;
    }
    case "notebook.sheet.paper": {
      const ids = z.array(sheetId).min(1).max(MAX_SHEETS).parse(b.sheetIds);
      const paper = b.paper === null ? {} : await withImage(b.paper);
      for (const sid of ids)
        await orm
          .update(notebookSheetsTable)
          .set({ paper: JSON.stringify(paper) })
          .where(and(eq(notebookSheetsTable.id, await known(sid)), eq(notebookSheetsTable.page_id, page.id)));
      break;
    }
    case "notebook.import": {
      const fileId = z.uuid().parse(b.fileId);
      const [file] = await orm
        .select({ id: filesTable.id, name: filesTable.name, mime: filesTable.mime })
        .from(filesTable)
        .where(and(eq(filesTable.id, fileId), eq(filesTable.page_id, page.id)))
        .limit(1);
      if (!file) throw new HttpError(404, "Datei fehlt.");
      if (!isPdfFile({ name: file.name ?? "", mime: file.mime ?? "" })) throw new HttpError(400, "Nur PDFs lassen sich als Notizbuch öffnen.");
      const sizes = z
        .array(z.object({ width: z.number().finite(), height: z.number().finite() }))
        .min(1)
        .max(MAX_IMPORT_PAGES)
        .parse(b.pages);
      await room(sizes.length);
      const backgrounds = pdfImportSheets(file.id, sizes);
      // Before the first sheet, after any sheet or at the end.
      const place = sheetPlace(b);
      if (typeof place === "object") await known(place.after);
      // A fresh notebook (one empty sheet) becomes the PDF.
      const sheets = await notebookSheets(page.id);
      const replace = b.replaceEmpty === true && sheets.length === 1 && !sheets[0].background && !hasInk((await pageInkDocs(page.id)).get(sheets[0].id)?.doc);
      const created: string[] = [];
      for (const background of backgrounds) created.push(await insertSheet(page.id, {}, background));
      let ids = placeSheets(await order(page.id), created, place);
      if (replace) {
        await orm.delete(notebookSheetsTable).where(eq(notebookSheetsTable.id, sheets[0].id));
        await deleteSurface(page.id, sheets[0].id);
        ids = ids.filter((x) => x !== sheets[0].id);
      }
      await writeOrder(page.id, ids);
      // The PDF's outline (#813, read in the browser: modules/shared/pdf-links.ts
      // pdfOutline – [{title, level, page, y?}]) joins the contents, each
      // item on the sheet made from its page; a broken list is left out.
      if (Array.isArray(b.outline) && b.outline.length) {
        const current = await notebookOutline(page.id);
        const merged = mergePdfOutline(current, b.outline, created, ids, id);
        if (merged.length !== current.length) await writeOutline(page.id, merged);
      }
      result.created = created;
      break;
    }
    // A PDF of the page kept whole beside the sheets (#392).
    case "notebook.attach": {
      const fileId = z.uuid().parse(b.fileId).toLowerCase();
      const [file] = await orm
        .select({ id: filesTable.id, name: filesTable.name, mime: filesTable.mime })
        .from(filesTable)
        .where(and(eq(filesTable.id, fileId), eq(filesTable.page_id, page.id), isNull(filesTable.deleted_at)))
        .limit(1);
      if (!file) throw new HttpError(404, "Datei fehlt.");
      if (!isPdfFile({ name: file.name ?? "", mime: file.mime ?? "" })) throw new HttpError(400, "Nur PDFs lassen sich anhängen.");
      const ids = (await notebookAttachments(page.id)).map((a) => a.id);
      if (!ids.includes(fileId) && ids.length >= MAX_ATTACHMENTS) throw new HttpError(413, `Ein Notizbuch hat höchstens ${MAX_ATTACHMENTS} Anhänge.`);
      await writeAttachments(page.id, [...ids.filter((x) => x !== fileId), fileId]);
      break;
    }
    case "notebook.detach": {
      const fileId = z.uuid().parse(b.fileId).toLowerCase();
      await writeAttachments(page.id, (await notebookAttachments(page.id)).map((a) => a.id).filter((x) => x !== fileId));
      break;
    }
    default:
      if (!ORGANIZE_ACTIONS.has(action)) throw new HttpError(400, "Unbekannte Aktion.");
      Object.assign(result, await organizeCommand(user, page, action, b));
  }
  await touch();
  const sheets = await notebookSheets(page.id);
  return { ...result, paper: await notebookPaper(page.id), sheets, outline: await notebookOutline(page.id, sheets), attachments: await notebookAttachments(page.id) };
}

// ---- Copies, archives, exports ----

// Copies a notebook onto a new page (duplicate). `files` maps the source's
// attachments to the copies (PDF backgrounds).
export async function copyNotebook(fromPage: string, toPage: string, files: Map<string, string> = new Map(), by: string | null = null) {
  await orm.delete(notebookSheetsTable).where(eq(notebookSheetsTable.page_id, toPage));
  await upsertPaper(toPage, JSON.stringify(withPaperFiles(await notebookPaper(fromPage), files)));
  const surfaces = new Map<string, string>();
  for (const sheet of await notebookSheets(fromPage)) {
    const background = sheet.background ? (files.get(sheet.background.file) ? { ...sheet.background, file: files.get(sheet.background.file)! } : null) : null;
    // A background the copy cannot have becomes plain paper of its size.
    const sid = await insertSheet(toPage, sheet.background && !background ? { template: "blank" } : withPaperFiles(sheet.paper, files), background);
    await orm.update(notebookSheetsTable).set({ position: sheet.position }).where(eq(notebookSheetsTable.id, sid));
    surfaces.set(sheet.id, sid);
  }
  if (!surfaces.size) await insertSheet(toPage);
  await copyPageInk(fromPage, toPage, surfaces, by, files);
  // Audio recordings whose files were copied (modules/notebooks/notebook-audio.ts).
  await copyRecordings(fromPage, toPage, files, by);
  // Titles, bookmarks, links and the contents point to the copies.
  const sheets = await notebookSheets(fromPage);
  for (const sheet of sheets) await writeSheetMeta(surfaces.get(sheet.id)!, { ...sheet, links: remapLinks(sheet.links, surfaces) });
  await writeOutline(toPage, remapOutline(await notebookOutline(fromPage, sheets), surfaces));
  await writeAttachments(toPage, remapAttachments((await notebookAttachments(fromPage)).map((a) => a.id), files));
}
// Links and contents entries of copied sheets: to the copies; links to
// sheets that were not copied go.
export const remapLinks = (links: NotebookLink[] | undefined, sheets: Map<string, string>) =>
  (links || []).flatMap((link) => ("sheet" in link.target ? (sheets.has(link.target.sheet) ? [{ ...link, target: { sheet: sheets.get(link.target.sheet)! } }] : []) : [link]));
export const remapOutline = (outline: OutlineEntry[], sheets: Map<string, string>) =>
  cleanOutline(outline.flatMap((entry) => (sheets.has(entry.sheet) ? [{ ...entry, sheet: sheets.get(entry.sheet)! }] : [])));
export async function writeOutline(pageId: string, outline: OutlineEntry[]) {
  await orm.update(notebooksTable).set({ outline: JSON.stringify(cleanOutline(outline)) }).where(eq(notebooksTable.page_id, pageId));
}
// Paper with its own template's file swapped for the copy's (none: the
// template's picture is left out, the lines underneath show).
export function withPaperFiles<T extends PaperOverride>(paper: T, files: Map<string, string>): T {
  if (!paper.image?.file) return paper;
  const file = files.get(paper.image.file) ?? files.get(paper.image.file.toLowerCase());
  const next = { ...paper };
  if (file) next.image = { ...paper.image, file };
  else delete next.image;
  return next;
}

export const notebookArchiveSchema = z.object({
  paper: z.unknown(),
  sheets: z
    .array(
      z.object({
        paper: z.unknown().optional(),
        background: z.unknown().optional(),
        // The stored ink (modules/notebooks/ink/README.md), checked again on import.
        ink: z.string().max(6_500_000).optional(),
        recognized: z.string().max(10000).optional(),
        // Since the page overview (modules/notebooks/notebook-organize.ts); links point to
        // sheets by their index in the archive ("_3").
        title: z.string().max(1000).optional(),
        bookmark: z.boolean().optional(),
        links: z.unknown().optional(),
        // Tape (#814); archives from before have none.
        tapes: z.unknown().optional(),
      }),
    )
    .max(MAX_SHEETS),
  // Audio recordings (modules/notebooks/notebook-audio.ts): the file ids refer to the
  // archive's files. Older archives have none. Lazy: notebook-audio imports
  // this module indirectly (e2ee-server → … → page-tree), so where it loads
  // first its schema does not exist yet while this one is built.
  recordings: z.lazy(() => recordingsArchiveSchema).optional(),
  // The table of contents, sheets by their index ("_0").
  outline: z.unknown().optional(),
  // PDFs kept beside the sheets (#392), the archive's file ids.
  attachments: z.array(z.string().max(64)).max(MAX_ATTACHMENTS).optional(),
});
export type NotebookArchive = z.infer<typeof notebookArchiveSchema>;
export async function notebookArchive(pageId: string): Promise<NotebookArchive> {
  const inks = await pageInkDocs(pageId);
  const recordings = await recordingsArchive(pageId);
  const sheets = await notebookSheets(pageId);
  // Sheets are referred to by their place in the archive.
  const index = new Map(sheets.map((s, i) => [s.id, `_${i}`]));
  const outline = remapOutline(await notebookOutline(pageId, sheets), index);
  const attachments = (await notebookAttachments(pageId)).map((a) => a.id);
  return {
    ...(attachments.length ? { attachments } : {}),
    ...(recordings.length ? { recordings } : {}),
    paper: await notebookPaper(pageId),
    sheets: sheets.map((sheet) => {
      const ink = inks.get(sheet.id);
      const links = remapLinks(sheet.links, index);
      return {
        paper: sheet.paper,
        ...(sheet.background ? { background: sheet.background } : {}),
        ...(ink && hasInk(ink.doc) ? { ink: serializeInk(ink.doc), ...(ink.recognized ? { recognized: ink.recognized } : {}) } : {}),
        ...(sheet.title ? { title: sheet.title } : {}),
        ...(sheet.bookmark ? { bookmark: true } : {}),
        ...(links.length ? { links } : {}),
        ...(sheet.tapes?.length ? { tapes: sheet.tapes } : {}),
      };
    }),
    ...(outline.length ? { outline } : {}),
  };
}
// Restores a notebook from an archive onto a new page; `files` maps the
// archive's file ids to the imported ones.
export async function importNotebook(pageId: string, data: NotebookArchive, files: Map<string, string>, by: string | null) {
  await orm.delete(notebookSheetsTable).where(eq(notebookSheetsTable.page_id, pageId));
  await upsertPaper(pageId, JSON.stringify(withPaperFiles(fullPaper(data.paper), files)));
  const created = new Map<string, string>();
  await forEachAsync(data.sheets, async (sheet, index) => {
    const raw = sheet.background ? backgroundSchema.safeParse(sheet.background) : null;
    const file = raw?.success ? files.get(raw.data.file) : undefined;
    const background = raw?.success && file ? { ...raw.data, file } : null;
    const sid = await insertSheet(pageId, raw?.success && !background ? { template: "blank" } : withPaperFiles(cleanPaper(sheet.paper), files), background);
    await orm.update(notebookSheetsTable).set({ position: index }).where(eq(notebookSheetsTable.id, sid));
    if (sheet.ink) {
      // The archive's page key was the old sheet id: the only page is this sheet.
      // Pictures point to the imported files (others are left out).
      const doc = mapInkFiles(parseInk(sheet.ink), (file) => files.get(file) ?? files.get(file.toLowerCase()) ?? null);
      const items = Object.values(doc.pages)[0] || [];
      if (items.length) await writeSurface(pageId, sid, { ...emptyInk(), pages: { [sid]: items } }, cleanRecognizedText(sheet.recognized), by);
    }
    created.set(`_${index}`, sid);
  });
  if (!data.sheets.length) await insertSheet(pageId);
  await restoreRecordings(pageId, data.recordings, files, by);
  // Titles, bookmarks, links and contents (archives from before have none).
  await forEachAsync(data.sheets, async (sheet, index) => {
    if (!sheet.title && !sheet.bookmark && !sheet.links && !sheet.tapes) return;
    await writeSheetMeta(created.get(`_${index}`)!, { title: sheet.title, bookmark: sheet.bookmark, links: remapLinks(cleanLinks(sheet.links), created), tapes: sheet.tapes });
  });
  if (data.outline) await writeOutline(pageId, remapOutline(cleanOutline(data.outline), created));
  if (data.attachments?.length) await writeAttachments(pageId, remapAttachments(parseAttachmentIds(data.attachments), files));
}

// Typed and recognised text of all sheets, in order (exports, summaries).
export async function notebookText(pageId: string) {
  const inks = await pageInkDocs(pageId);
  return (await notebookSheets(pageId))
    .map((sheet) => {
      const ink = inks.get(sheet.id);
      return [ink ? inkText(ink.doc) : "", ink?.recognized || ""].filter(Boolean).join("\n");
    })
    .filter(Boolean);
}
