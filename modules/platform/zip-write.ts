// Writing a ZIP from buffers and files on disk, cut out of
// modules/import-export/archive.ts (which re-exports it) so the study export
// and the other lower writers need not import the archive.
import { ZipFile } from "yazl";
import type { Readable } from "node:stream";
import { HttpError } from "@/modules/platform/http-error";

export const ARCHIVE_LIMIT = 100 * 1024 * 1024;
// A file inside an archive: in memory, or on disk with its checksum.
export type Spooled = { path: string; size: number; sha256: string };
export type ArchiveEntry = Buffer | Spooled;
export function zipFile(entries: Map<string, ArchiveEntry>) {
  const zip = new ZipFile();
  for (const [name, entry] of entries)
    if (Buffer.isBuffer(entry)) zip.addBuffer(entry, name);
    else zip.addFile(entry.path, name);
  zip.end();
  return zip;
}
export async function writeZip(entries: Map<string, ArchiveEntry>) {
  const zip = zipFile(entries);
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    zip.outputStream.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > ARCHIVE_LIMIT) {
        (zip.outputStream as Readable).destroy(
          new HttpError(413, "ZIP überschreitet 100 MB."),
        );
        return;
      }
      chunks.push(chunk);
    });
    zip.outputStream.once("error", reject);
    zip.once("error", reject);
    zip.outputStream.once("end", () => resolve(Buffer.concat(chunks)));
  });
}
