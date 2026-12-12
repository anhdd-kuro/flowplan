// Reading an import upload into an import tree (parseImport below): the file
// is read with the ZIP reader's limits, recognised (or taken as the source the
// person chose), turned into an import tree and then previewed or written
// (modules/import-export/importers/index.ts importFromSource, which reads it
// through the worker thread, modules/import-export/importers/parse-transfer.ts).
// A large upload arrives as a file on disk (modules/import-export/importers/upload.ts): an
// AFFiNE workspace file is opened there in place, Obsidian and Confluence
// ZIPs are read there with their attachments left in the file until they
// are written (#673); everything else is read into memory and therefore
// stays within the ZIP limit.
// The reading half of importers/index.ts, cut out so the worker half
// (parse-transfer.ts) need not import the writing half: index.ts re-exports
// these names for its callers.
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { posix } from "node:path";
import { ARCHIVE_LIMIT, readZip, readZipFile } from "../archive";
import { HttpError } from "@/modules/platform/http-error";
import { parseConfluence, isConfluence } from "./confluence";
import { parseAffine, type AffineOptions } from "./affine";
import { isSnapshotZip, isSqlite, readAffineFile, readSnapshotZip } from "./affine-read";
import { parseEnex } from "./evernote";
import { isGoogleTakeout, parseGoogleDocs, resolveDocx } from "./google-docs";
import { isGoodNotesPackage, isPdf, isPdfArchive, parseGoodNotesUpload, refuseGoodNotes } from "./goodnotes";
import { isObsidianVault, parseObsidian, type ObsidianOptions } from "./obsidian";
import { isAnkiPackage } from "./anki-read";
import { isAnytypeExport, parseAnytype } from "./anytype";
import { isPagesPackage, isWordArchive, parseWord, refuseLegacyOffice } from "./word";
import { maxImportEntries, type ImportSource, type ImportTree } from "./types";

const importTitle = (name: string) => posix.basename(name.replaceAll("\\", "/")).replace(/\.(zip|enex|html?|docx|pages|affine|pdf)$/i, "") || "Import";
const isZip = (bytes: Buffer) => bytes[0] === 0x50 && bytes[1] === 0x4b;

// A single folder around everything is dropped.
function withoutTopFolder<T>(entries: Map<string, T>) {
  const names = [...entries.keys()];
  const tops = new Set(names.map((n) => n.split("/")[0]));
  if (tops.size === 1 && names.every((n) => n.includes("/"))) {
    const [top] = [...tops];
    // A small Anytype export can consist solely of objects/<id>.pb.json.
    // Its importer needs that directory to identify the snapshots.
    if (top === "objects" && isAnytypeExport(entries)) return entries;
    return new Map([...entries].map(([n, d]) => [n.slice(top.length + 1), d]));
  }
  return entries;
}
// PDFs (GoodNotes, attachments) may be as large as the ZIP.
const LARGE_ENTRIES = /\.(pdf|goodnotes)$/i;
// The entries of a ZIP.
export async function zipEntries(bytes: Buffer, budget = { left: 512 * 1024 * 1024 }) {
  return withoutTopFolder(await readZip(bytes, { foreign: true, maxEntries: maxImportEntries(), budget, largeEntries: LARGE_ENTRIES }));
}
// A ZIP on disk (#673): text (notes, pages, settings) is read at once,
// within LAZY_ZIP_TEXT; pictures, PDFs and other attachments stay in the
// file until they are written (modules/import-export/archive.ts readZipFile). Obsidian and
// Confluence read their files so; the other sources need the bytes of
// their documents (Word, PDFs, ENEX) and read the upload into memory.
const TEXT_ENTRY = /\.(md|markdown|txt|json|canvas|base|html?|xml|enex|csv|css|ya?ml)$/i;
const DISK_SOURCES: ImportSource[] = ["obsidian", "confluence", "anytype"];
export async function zipFileEntries(path: string) {
  return withoutTopFolder(await readZipFile(path, { maxEntries: maxImportEntries(), eager: (name) => TEXT_ENTRY.test(name), largeEntries: LARGE_ENTRIES }));
}

export function detectSource(name: string, bytes: Buffer, entries?: Map<string, Buffer>): ImportSource | null {
  if (isSqlite(bytes)) return /\.(affine|db)$/i.test(name) || !entries ? "affine" : null;
  if (/\.enex$/i.test(name) || (!isZip(bytes) && /<en-export[\s>]/.test(bytes.subarray(0, 4096).toString("utf8")))) return "evernote";
  if (!entries) return /\.(docx|pages)$/i.test(name) ? "word" : /\.html?$/i.test(name) ? "gdocs" : isPdf(bytes) ? "goodnotes" : null;
  const names = [...entries.keys()];
  if (names.length && names.every((n) => /\.enex$/i.test(n))) return "evernote";
  if (names.includes("word/document.xml") || isPagesPackage(entries) || /\.pages$/i.test(name)) return "word";
  if (isAnkiPackage(entries)) return "anki";
  if (isSnapshotZip(entries)) return "affine";
  if (isAnytypeExport(entries)) return "anytype";
  if (isConfluence(entries)) return "confluence";
  if (isObsidianVault(entries)) return "obsidian";
  if (isWordArchive(entries)) return "word";
  if (isGoogleTakeout(entries)) return "gdocs";
  if (isPdfArchive(entries)) return "goodnotes";
  return null;
}

// The first bytes of a file on disk (enough to recognise SQLite).
function fileHead(path: string) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(100);
    return head.subarray(0, readSync(fd, head, 0, 100, 0));
  } finally {
    closeSync(fd);
  }
}
// Other files (and ZIPs of other sources) are read into memory.
export const MEMORY_IMPORT_LIMIT = ARCHIVE_LIMIT;

// How PDFs that were only recognised (not GoodNotes chosen) are imported
// (#936): as file pages (the default) or as notebooks.
export type PdfImport = "file" | "notebook";
// What the import preview switches, by source.
export type ParseOptions = AffineOptions & ObsidianOptions & { pdfAs?: PdfImport };

export async function parseImport(name: string, input: Buffer | { path: string }, chosen?: ImportSource | "auto", affine: ParseOptions = {}): Promise<ImportTree> {
  if (!Buffer.isBuffer(input)) {
    const head = fileHead(input.path);
    refuseLegacyOffice(name, head);
    refuseGoodNotes(name, head);
    // The workspace file stays on disk, however large it is.
    if (isSqlite(head) && (!chosen || chosen === "auto" || chosen === "affine")) {
      const ws = readAffineFile(input.path, importTitle(name));
      try {
        return parseAffine(ws, importTitle(name), affine);
      } catch (error) {
        ws.close?.();
        throw error;
      }
    }
    // Obsidian and Confluence ZIPs are read where they lie (#673).
    if (isZip(head) && (!chosen || chosen === "auto" || DISK_SOURCES.includes(chosen))) {
      const disk = await zipFileEntries(input.path);
      // Up to Obsidian the sources are told by names and text; what an
      // attachment holds only matters for later ones (Word), which are
      // recognised again in memory.
      const source =
        chosen && chosen !== "auto" ? chosen : detectSource(name, head, new Map([...disk].map(([n, d]) => [n, Buffer.isBuffer(d) ? d : Buffer.alloc(0)])));
      // The options as for a vault in memory (an upload on disk is the
      // usual case: the import assistant sends the raw body).
      if (source === "obsidian") return parseObsidian(disk, importTitle(name), { dailyNotes: affine.dailyNotes, templates: affine.templates, embeds: affine.embeds });
      if (source === "confluence") return parseConfluence(disk);
      if (source === "anytype") return parseAnytype(disk, importTitle(name), { nestLinked: affine.nestLinked });
    }
    if (statSync(input.path).size > MEMORY_IMPORT_LIMIT)
      throw new HttpError(
        413,
        "Exporte dürfen höchstens 100 MB groß sein; größer dürfen die AFFiNE-Arbeitsbereichsdatei (.affine) und ZIPs von Obsidian, Confluence und Anytype sein.",
      );
    input = readFileSync(input.path);
  }
  const bytes = input;
  refuseLegacyOffice(name, bytes);
  refuseGoodNotes(name, bytes);
  const budget = { left: 512 * 1024 * 1024 };
  const zipped = isZip(bytes);
  const entries = zipped ? await zipEntries(bytes, budget) : undefined;
  const source = chosen && chosen !== "auto" ? chosen : detectSource(name, bytes, entries);
  if (!source) throw new HttpError(400, "Das Format der Datei wurde nicht erkannt.");
  const title = importTitle(name);
  switch (source) {
    case "affine":
      // The workspace file (SQLite) or a snapshot ZIP ("Export → Snapshot").
      if (isSqlite(bytes)) return parseAffine(readAffineFile(bytes, title), title, affine);
      if (!entries || !isSnapshotZip(entries)) throw new HttpError(400, "Bitte die AFFiNE-Arbeitsbereichsdatei (.affine) oder einen Snapshot-Export (ZIP) hochladen.");
      return parseAffine(readSnapshotZip(entries, title), title, affine);
    case "evernote": {
      const files = entries
        ? [...entries].filter(([n]) => /\.enex$/i.test(n)).map(([n, data]) => ({ name: n, xml: data.toString("utf8") }))
        : [{ name, xml: bytes.toString("utf8") }];
      if (!files.length) throw new HttpError(400, "Keine Evernote-Datei (.enex) gefunden.");
      return parseEnex(files);
    }
    case "confluence":
      if (!entries) throw new HttpError(400, "Bitte den Confluence-Export als ZIP hochladen.");
      return parseConfluence(entries);
    case "anytype":
      if (!entries) throw new HttpError(400, "Bitte den Anytype-Export (Any-Block, JSON) als ZIP hochladen.");
      return parseAnytype(entries, title, { nestLinked: affine.nestLinked });
    case "obsidian":
      if (!entries) throw new HttpError(400, "Bitte den Obsidian-Tresor als ZIP hochladen.");
      return parseObsidian(entries, title, { dailyNotes: affine.dailyNotes, templates: affine.templates, embeds: affine.embeds });
    case "gdocs": {
      // A single document (Word file or HTML) or a Takeout archive.
      const docEntries =
        entries && !entries.has("word/document.xml") ? entries : new Map([[posix.basename(name) || "dokument.docx", bytes]]);
      return resolveDocx(parseGoogleDocs(docEntries, title), docEntries, budget);
    }
    case "goodnotes": {
      // A PDF, or a ZIP of PDFs: one notebook each when GoodNotes was
      // chosen. Only recognised (#936), the preview asks: file pages (the
      // default) or notebooks; GoodNotes' own package stays refused.
      if (chosen === "goodnotes" || (entries && isGoodNotesPackage(entries))) return parseGoodNotesUpload(name, bytes, entries, title);
      const as = affine.pdfAs === "notebook" ? "notebook" : "file";
      const tree = await parseGoodNotesUpload(name, bytes, entries, title, as);
      return { ...tree, pdfAs: as };
    }
    case "anki":
      // Anki packages have their own path (importFromSource → modules/import-export/importers/anki.ts).
      throw new HttpError(400, "Anki-Pakete bitte als .apkg- oder .colpkg-Datei importieren.");
    case "notion":
      // Notion comes through its API (modules/import-export/importers/notion-api.ts); its
      // export ZIP through the Markdown/Notion ZIP import (modules/import-export/zip-import.ts).
      throw new HttpError(400, "Notion-Exporte bitte über „Notion, AppFlowy oder Markdown-Export (ZIP)“ importieren oder Notion direkt über ein Integrations-Token verbinden.");
    case "bookstack":
      // BookStack comes through its API (modules/import-export/importers/bookstack-api.ts).
      throw new HttpError(400, "BookStack bitte direkt über die Adresse und ein API-Token importieren (Quelle „BookStack (API)“).");
    case "word": {
      // A single document or a ZIP of them (folders become parent pages);
      // a .docx is a ZIP itself.
      if (!entries) throw new HttpError(400, "Bitte eine Word-Datei (.docx) oder ein ZIP mit Word-Dateien hochladen.");
      const single = posix.basename(name.replaceAll("\\", "/")).replace(/\.zip$/i, "").replace(/\.(docx|pages)$/i, "") || "dokument";
      // A Pages document (#799) is a ZIP as well, also a package folder
      // the browser zipped (modules/files/pages-reader.ts finds it inside).
      const docEntries = entries.has("word/document.xml")
        ? new Map([[`${single}.docx`, bytes]])
        : isPagesPackage(entries) || /\.pages(?:\.zip)?$/i.test(name)
          ? new Map([[`${single}.pages`, bytes]])
          : entries;
      return resolveDocx(parseWord(docEntries, title), docEntries, budget);
    }
  }
}
