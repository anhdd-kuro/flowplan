// What the previews of HTML, spreadsheet and Office files share on the
// server: the largest file each reads (an environment variable in MB, at
// most 100 MB, as the whole file is read into memory), the stored file
// refused before it is read when it is larger, and the headers of their
// answers. Who may see the file is decided by the caller with the
// download's own checks (modules/files/file-access.ts,
// modules/publishing/publication.ts).
import { open, type FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";
import { HttpError } from "@/modules/platform/http-error";
import { localUpload, uploadPath } from "@/modules/platform/storage";
import { ct } from "@/modules/platform/content-locale";

const PREVIEW_MAX_MB = 100;
export const PREVIEW_HEADERS = { "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } as const;

export function previewLimit(raw: string | undefined, fallback: number) {
  const mb = Number(raw);
  if (!raw || !Number.isFinite(mb) || mb <= 0) return fallback;
  return Math.round(Math.min(mb, PREVIEW_MAX_MB) * 1024 * 1024);
}

// The stored bytes' path on this server (fetched first in cache mode).
export const storedPath = async (fileId: string) => (await localUpload(fileId)) ?? uploadPath(fileId);

export async function readStored<T>(fileId: string, limit: number, read: (handle: FileHandle, stat: Stats) => Promise<T>): Promise<T> {
  let handle;
  try {
    handle = await open(await storedPath(fileId), "r");
  } catch {
    throw new HttpError(404, "Datei fehlt.");
  }
  try {
    const stat = await handle.stat();
    if (stat.size > limit) {
      const mb = Math.round((limit / 1024 / 1024) * 10) / 10;
      throw new HttpError(413, ct(`Die Datei ist zu groß für die Vorschau (höchstens ${mb} MB).`, `The file is too large for the preview (at most ${mb} MB).`));
    }
    return await read(handle, stat);
  } finally {
    await handle.close();
  }
}
