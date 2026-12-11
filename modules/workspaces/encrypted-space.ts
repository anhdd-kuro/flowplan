// Whether a page lies in an end-to-end encrypted space, and what a payload
// may then say of it. Cut verbatim out of modules/auth/e2ee-server.ts so
// the workspaces' sharing and sub-spaces and the notification senders need
// not import the keys and commands of that file; it re-exports these names
// for its other callers.
import { one } from "@/modules/platform/db";
import { memoized } from "@/modules/platform/read-memo";
import type { Page, Space } from "@/modules/shared/types";

export type SpaceFlags = Space & { encrypted?: number; key_version?: number; encrypt_titles?: number; rotate_pending?: number };
export async function encryptedSpace(spaceId: string | null | undefined): Promise<SpaceFlags | null> {
  if (!spaceId) return null;
  // Remembered within a request until the next write (modules/platform/read-memo.ts):
  // the sidebar asks for every page it shows (#383).
  return await memoized(`encrypted-space:${spaceId}`, async () => {
    // Raw: a whole-row read of spaces (the SpaceFlags handed on).
    const space = await one<SpaceFlags>("SELECT * FROM spaces WHERE id=?", spaceId);
    return space?.encrypted ? space : null;
  });
}
export async function isEncryptedPage(page: Pick<Page, "space_id"> | null | undefined) {
  return !!page && !!(await encryptedSpace(page.space_id));
}
// Webhook payloads name an encrypted page, never its content.
export async function metadataOnly<T extends Record<string, unknown> & { pageId?: string }>(data: T): Promise<T | Record<string, unknown>> {
  if (!data.pageId) return data;
  // Raw: a whole-row read of pages (the Page handed on).
  const page = await one<Page>("SELECT * FROM pages WHERE id=?", data.pageId);
  if (!page || !(await isEncryptedPage(page))) return data;
  return {
    pageId: data.pageId,
    ...(typeof data.rowId === "string" ? { rowId: data.rowId } : {}),
    ...(typeof data.userId === "string" ? { userId: data.userId } : {}),
    encrypted: true,
  };
}
