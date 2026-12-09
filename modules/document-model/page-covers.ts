import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { filesTable } from "@/modules/platform/db-schema/files";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { fileCreditsTable } from "@/modules/files/db-schema/file-credits";
import { fileLinksTable } from "@/modules/files/db-schema/file-links";
import { HttpError } from "@/modules/platform/http-error";
import { creditOf } from "@/modules/ui/cover-credit";
import {
  imageFileId,
  imageMimes,
  appearanceSchema,
  type PageAppearance,
  type PageImage,
} from "@/modules/ui/page-appearance";
// The files of other pages used here (#947, modules/files/file-links.ts) whose page
// lies behind a lock this page does not (a protected page, a PIN journal –
// linked before it was marked): not listed, their names included (#950).
// They are not served here either (modules/files/file-links.ts readableThroughLink).
async function withoutShielded<T extends { id: string; page_id: string }>(pageId: string, files: T[]) {
  const others = new Set(files.filter((f) => f.page_id !== pageId).map((f) => f.page_id));
  if (!others.size) return files;
  // Loaded when needed: modules/page-locks/page-locks.ts reaches auth and with it much of modules/.
  const { shieldsCover } = await import("@/modules/page-locks/page-locks");
  const shut = new Set<string>();
  for (const owner of others) if (!(await shieldsCover(owner, pageId))) shut.add(owner);
  return shut.size ? files.filter((f) => !shut.has(f.page_id)) : files;
}
const f = filesTable,
  c = fileCreditsTable,
  l = fileLinksTable;
// The page's own files and those used here from the media library. The
// subquery names file_links in full: it refers to no column of files.
const pageFilesOf = (pageId: string) => or(eq(f.page_id, pageId), inArray(f.id, orm.select({ file_id: l.file_id }).from(l).where(eq(l.page_id, pageId))));
// The columns as the raw read typed them (files.name and .mime are never NULL for uploads).
type PageFileRow<T> = { id: string; page_id: string; name: string; mime: string } & T;
export async function pageImages(pageId: string): Promise<PageImage[]> {
  return (
    await withoutShielded(
      pageId,
      // With the files used here from the media library (#947, modules/files/file-links.ts).
      (await orm
        .select({ id: f.id, page_id: f.page_id, name: f.name, mime: f.mime, provider: c.provider, author: c.author, author_url: c.author_url, source_url: c.source_url })
        .from(f)
        .leftJoin(c, eq(c.file_id, f.id))
        .where(and(pageFilesOf(pageId), isNull(f.deleted_at)))
        .orderBy(desc(f.created_at), desc(f.seq))) as PageFileRow<{ provider: string | null; author: string | null; author_url: string | null; source_url: string | null }>[],
    )
  )
    .filter((file) =>
      imageMimes.includes(file.mime as (typeof imageMimes)[number]),
    )
    .map((file) => {
      // A picture from the image library (#831) carries its attribution.
      const credit = creditOf(file);
      return {
        id: file.id,
        name: file.name,
        url: `/api/files/${file.id}`,
        ...(credit ? { credit } : {}),
      };
    });
}
export type PageFile = PageImage & { mime: string; size: number };
// All attachments of a page, e.g. for names and previews in files cells.
export async function pageFiles(pageId: string, hidden: Set<string> = new Set()): Promise<PageFile[]> {
  return (
    await withoutShielded(
      pageId,
      (await orm
        .select({ id: f.id, page_id: f.page_id, name: f.name, mime: f.mime, size: f.size })
        .from(f)
        .where(and(pageFilesOf(pageId), isNull(f.deleted_at)))
        .orderBy(desc(f.created_at), desc(f.seq))
        .limit(5000)) as PageFileRow<{ size: number }>[],
    )
  )
    .filter((file) => !hidden.has(file.id))
    .map(({ page_id: _owner, ...file }) => ({ ...file, url: `/api/files/${file.id}` }));
}
export async function validateCover(
  pageId: string,
  value: string,
  message = "Bitte ein Bild dieser Seite als Cover verwenden.",
) {
  const fid = imageFileId(value);
  if (!fid) return;
  const [file] = (await orm
    .select({ page_id: f.page_id, mime: f.mime })
    .from(f)
    .where(and(eq(f.id, fid), isNull(f.deleted_at)))
    .limit(1)) as { page_id: string; mime: string }[];
  // An image of the page, or one of another page used here from the media
  // library (#947, modules/files/file-links.ts).
  if (
    !file ||
    (file.page_id !== pageId && !(await orm.select({ one: sql`1` }).from(l).where(and(eq(l.file_id, fid), eq(l.page_id, pageId))).limit(1)).length) ||
    !imageMimes.includes(file.mime as (typeof imageMimes)[number])
  )
    throw new HttpError(400, message);
}
export const validateIcon = async (pageId: string, value: string) =>
  await validateCover(
    pageId,
    value,
    "Bitte ein Bild dieser Seite als Seitensymbol verwenden.",
  );
export async function applyAppearance(pageId: string, input: unknown) {
  const value = appearanceSchema.parse(input);
  await validateCover(pageId, value.cover);
  await orm.update(pagesTable).set({ cover: value.cover, cover_position: value.coverPosition }).where(eq(pagesTable.id, pageId));
}
export async function snapshotAppearance(
  pageId: string,
  json: string | null | undefined,
): Promise<PageAppearance | undefined> {
  if (!json) return;
  const value = appearanceSchema.parse(JSON.parse(json));
  // A cover deleted meanwhile (trash, #164) is dropped, not restored.
  try {
    await validateCover(pageId, value.cover);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    value.cover = "";
  }
  return value;
}
