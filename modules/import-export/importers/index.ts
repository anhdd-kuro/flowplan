// Imports from other tools: AFFiNE (workspace file .affine or snapshot ZIP),
// Anytype (the space export "Any-Block" as JSON, modules/import-export/importers/anytype.ts),
// Anki (.apkg/.colpkg as flashcard databases, modules/import-export/importers/anki.ts),
// Confluence (space export), Evernote (.enex), Google Docs (Takeout with
// .html or .docx), GoodNotes (PDF exports, several in a ZIP, as notebooks –
// modules/import-export/importers/goodnotes.ts; PDFs only recognised as such become file
// pages unless notebooks are asked for, #936), Microsoft Word (.docx, several in a ZIP; also
// Apple Pages .pages, #799) and
// Obsidian vaults. Older Word files (.doc), OneNote and GoodNotes' own
// format (.goodnotes) are refused with what to do instead
// (modules/import-export/importers/word.ts, modules/import-export/importers/goodnotes.ts). The file is
// read with the ZIP reader's limits, recognised (or taken as the source the
// person chose), turned into an import tree and then previewed or written.
// The reading is parseImport in modules/import-export/importers/parse-import.ts,
// run in a worker thread through modules/import-export/importers/parse-transfer.ts;
// this file writes the tree (importFromSource below) and re-exports the reading
// names for its callers.
import { jobProgress } from "@/modules/platform/background-jobs";
import { previewImport, requireSpace, writeImport, type ImportMode, type ImportPreview, type ImportResult } from "./write";
import { importFileSize, type ImportSource, type ImportTree } from "./types";
import { parseImportOffThread } from "./parse-transfer";
import type { PdfImport } from "./parse-import";
export { parseImport, detectSource, zipEntries, zipFileEntries, MEMORY_IMPORT_LIMIT, type PdfImport, type ParseOptions } from "./parse-import";
import { maxUploadMbFor } from "@/modules/admin/user-limits";
import type { Identity } from "@/modules/shared/types";
import type { PoolJobOptions } from "@/modules/platform/worker-pool";

// File pages (#936) take the largest file the person may upload, as a PDF
// dropped on the sidebar (modules/databases/upload-request.ts): a larger PDF is skipped
// and named in the warnings.
export const pdfTooLarge = (name: string, mb: number) => `${name}: größer als die ${mb} MB, die du hochladen kannst – übersprungen.`;
async function withinUploadLimit(user: Identity, tree: ImportTree) {
  const mb = await maxUploadMbFor(user);
  const tooLarge = new Set([...tree.files.values()].filter((file) => importFileSize(file) > mb * 1024 * 1024).map((file) => file.key));
  if (!tooLarge.size) return;
  for (const key of tooLarge) {
    tree.warnings.push(pdfTooLarge(tree.files.get(key)!.name, mb));
    tree.files.delete(key);
  }
  const dropped = new Set(tree.pages.filter((p) => p.key.startsWith("file:") && tooLarge.has(p.key.slice(5))).map((p) => p.key));
  tree.pages = tree.pages.filter((p) => !dropped.has(p.key));
  // Folders left empty go as well.
  for (let changed = true; changed; ) {
    const parents = new Set(tree.pages.map((p) => p.parent));
    const before = tree.pages.length;
    tree.pages = tree.pages.filter((p) => !p.folder || parents.has(p.key));
    changed = tree.pages.length < before;
  }
}

type ImportOptions = {
  source?: ImportSource | "auto";
  mode?: ImportMode;
  dryRun?: boolean;
  // AFFiNE (#167): documents with exactly one document linking to them go
  // below it; on unless false (pages only – a database has no page tree).
  nestLinked?: boolean;
  // Obsidian: daily notes into the journal and the templates folder as
  // templates (#668; on unless false), embedded notes as content (#672; off
  // unless true).
  dailyNotes?: boolean;
  templates?: boolean;
  embeds?: boolean;
  // PDFs only recognised as GoodNotes exports (#936): file pages unless
  // "notebook".
  pdfAs?: PdfImport;
  // Anki (modules/import-export/importers/anki.ts): the mapping as JSON (modules/study/anki-mapping.ts)
  // and the time zone of the person for the learning state.
  anki?: unknown;
  zone?: string;
  // The worker queue (modules/platform/worker-pool.ts, #504): whose job, and the
  // request's abort signal while it waits.
  job?: PoolJobOptions;
};
// The upload: its bytes, or (large files) its path on disk.
type ImportFile = { name: string; bytes: Buffer } | { name: string; path: string };
export async function importFromSource(user: Identity, workspaceId: string, spaceId: string, file: ImportFile, options: ImportOptions & { dryRun: true }): Promise<ImportPreview>;
export async function importFromSource(user: Identity, workspaceId: string, spaceId: string, file: ImportFile, options?: ImportOptions & { dryRun?: false }): Promise<ImportResult>;
export async function importFromSource(user: Identity, workspaceId: string, spaceId: string, file: ImportFile, options?: ImportOptions): Promise<ImportPreview | ImportResult>;
export async function importFromSource(
  user: Identity,
  workspaceId: string,
  spaceId: string,
  file: ImportFile,
  options: ImportOptions = {},
): Promise<ImportPreview | ImportResult> {
  // Rights first: reading a large archive costs time.
  await requireSpace(user, workspaceId, spaceId);
  // Anki packages: flashcard databases with a mapping of their own.
  if (options.source === "anki" || ((!options.source || options.source === "auto") && /\.(apkg|colpkg)$/i.test(file.name))) {
    const { importAnki } = await import("./anki");
    return await importAnki(user, workspaceId, spaceId, file, { dryRun: options.dryRun, anki: options.anki, zone: options.zone });
  }
  // Read in a worker thread (modules/import-export/importers/parse-transfer.ts).
  const tree = await parseImportOffThread(file.name, "bytes" in file ? file.bytes : { path: file.path }, options.source, {
    nestLinked: options.nestLinked !== false && options.mode !== "database",
    dailyNotes: options.dailyNotes !== false && options.mode !== "database",
    templates: options.templates !== false,
    embeds: options.embeds === true,
    pdfAs: options.pdfAs === "notebook" ? "notebook" : "file",
  }, options.job);
  try {
    if (tree.pdfAs === "file") await withinUploadLimit(user, tree);
    // Reading is about half of the work (Live Activity, modules/platform/background-jobs.ts).
    await jobProgress(0.5);
    // A turn of the event loop between reading and writing (#163): the page
    // that waits for a background import sees the progress, and what the
    // reading held only for its own task can go.
    await new Promise((resolve) => setImmediate(resolve));
    return options.dryRun
      ? (await previewImport(user, workspaceId, spaceId, tree, options.mode))
      : (await writeImport(user, workspaceId, spaceId, tree, options.mode));
  } finally {
    tree.close?.();
  }
}
