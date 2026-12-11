// Reading a ZIP from memory with the zip-bomb checks (entry count, encrypted and
// duplicate entries, names, sizes, ratio, budget), cut out of
// modules/import-export/archive.ts (which re-exports readZip) so the files
// of `files` that read Office documents need not import the archive. It
// lives in `instance`, not `platform`: the per-entry limit follows the
// instance's upload limit (archiveFileLimit).
import { fromBuffer, type Entry } from "yauzl";
import { zipEntryName } from "@/modules/platform/zip-names";
import { HttpError } from "@/modules/platform/http-error";
import { ARCHIVE_LIMIT, EXPANDED_LIMIT, MANIFEST_LIMIT, MANIFEST_TOO_LARGE } from "@/modules/platform/zip-write";
import { IN_MEMORY_FILE_MB } from "./upload-limit";
import { instanceSettings } from "./instance-settings";

// Per file inside an archive: at least 10 MB, otherwise the upload limit –
// at most 1 GB, the entries are read into memory (IN_MEMORY_FILE_MB).
export async function archiveFileLimit() {
  return Math.max(10, Math.min(IN_MEMORY_FILE_MB, (await instanceSettings()).maxUploadMb)) * 1024 * 1024;
}
// Foreign exports (Notion, AppFlowy, Markdown) use arbitrary names; they only
// skip folders and macOS metadata instead of rejecting unknown entries.
// Foreign ZIPs (imports, Git) are unpacked in memory: they get a smaller
// budget than Flowplan's own archives, shared across nested ZIPs through
// `budget`, and entries that unpack hundreds of times larger than they are
// (zip bombs) are refused.
// A foreign entry may be as large as an upload (archiveFileLimit, at least
// 10 MB); nested ZIPs (Notion's "Export-…-Part-1.zip") and entries matching
// `largeEntries` (PDFs of an import) as large as a ZIP itself – the budget
// bounds them all together.
// `own` (foreign only): a ZIP Flowplan just wrote itself (the Markdown export
// the Git syncs unpack): entries up to `own.entryBytes`, no zip-bomb check.
export type ZipOptions = {
  foreign?: boolean;
  maxEntries?: number;
  budget?: { left: number };
  largeEntries?: RegExp;
  own?: { entryBytes: number };
};
const FOREIGN_LIMIT = 512 * 1024 * 1024;
// A ZIP entry that unpacks to more than 1 MB and more than this times its stored size is a zip bomb (also readZipFile in modules/import-export/archive.ts).
export const MAX_RATIO = 200;
export async function readZip(
  bytes: Buffer,
  options: ZipOptions = {},
): Promise<Map<string, Buffer>> {
  if (bytes.length > ARCHIVE_LIMIT)
    throw new HttpError(413, "ZIP darf maximal 100 MB groß sein.");
  const perFile = options.foreign ? options.own?.entryBytes ?? (await archiveFileLimit()) : 10 * 1024 * 1024;
  return new Promise((resolve, reject) =>
    fromBuffer(
      bytes,
      { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (error, zip) => {
        if (error) {
          reject(new HttpError(400, "Ungültige ZIP-Datei."));
          return;
        }
        let total = 0,
          count = 0,
          failed = false;
        const budget = options.budget ?? { left: options.foreign ? FOREIGN_LIMIT : EXPANDED_LIMIT };
        const result = new Map<string, Buffer>();
        const fail = (e: unknown) => {
          if (failed) return;
          failed = true;
          zip.close();
          reject(
            e instanceof HttpError
              ? e
              : new HttpError(400, "Beschädigtes ZIP-Archiv."),
          );
        };
        zip.on("error", fail);
        zip.on("end", () => {
          if (!failed) resolve(result);
        });
        zip.on("entry", (entry: Entry) => {
          if (failed) return;
          // UTF-8 without bit 11 (macOS) and NFC, checked again (#556).
          let name: string;
          try {
            name = zipEntryName(entry);
          } catch {
            fail(new HttpError(400, "Beschädigtes ZIP-Archiv."));
            return;
          }
          if (
            options.foreign &&
            (name.endsWith("/") ||
              /(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(name))
          ) {
            zip.readEntry();
            return;
          }
          count++;
          if (
            count > (options.maxEntries ?? 2001) ||
            entry.isEncrypted() ||
            result.has(name) ||
            (!options.foreign &&
              !/^flowplan\.json$|^(?:files|template-files|fonts|chat-files)\/[a-f0-9-]{36}$/.test(
                name,
              ))
          ) {
            fail(
              new HttpError(
                400,
                "ZIP enthält unbekannte, doppelte oder verschlüsselte Einträge.",
              ),
            );
            return;
          }
          const max =
            name === "flowplan.json"
              ? MANIFEST_LIMIT
              : options.foreign && !options.own && (/\.zip$/i.test(name) || options.largeEntries?.test(name))
                ? Math.max(ARCHIVE_LIMIT, perFile)
                : perFile;
          if (!options.foreign && name === "flowplan.json" && entry.uncompressedSize > MANIFEST_LIMIT) {
            fail(new HttpError(413, MANIFEST_TOO_LARGE));
            return;
          }
          if (
            entry.uncompressedSize > max ||
            total + entry.uncompressedSize > EXPANDED_LIMIT ||
            entry.uncompressedSize > budget.left ||
            (options.foreign && !options.own && entry.uncompressedSize > 1024 * 1024 && entry.uncompressedSize > entry.compressedSize * MAX_RATIO)
          ) {
            fail(
              new HttpError(
                413,
                "Entpacktes Archiv überschreitet das Größenlimit.",
              ),
            );
            return;
          }
          zip.openReadStream(entry, (err, stream) => {
            if (err) {
              fail(err);
              return;
            }
            let size = 0;
            const chunks: Buffer[] = [];
            stream.on("error", fail);
            stream.on("data", (chunk: Buffer) => {
              size += chunk.length;
              total += chunk.length;
              budget.left -= chunk.length;
              if (size > max || total > EXPANDED_LIMIT || budget.left < 0) {
                stream.destroy();
                fail(
                  new HttpError(
                    413,
                    "Entpacktes Archiv überschreitet das Größenlimit.",
                  ),
                );
                return;
              }
              chunks.push(chunk);
            });
            stream.once("end", () => {
              if (failed) return;
              result.set(name, Buffer.concat(chunks));
              zip.readEntry();
            });
          });
        });
        zip.readEntry();
      },
    ),
  );
}
