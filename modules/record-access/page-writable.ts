// Whether the person may put a record or a file into a page: a document or a
// database they may edit, not deleted, not locked and not behind a journal PIN.
// Cut out of modules/capture/capture.ts, which re-exports it: the files module
// asks it too (modules/databases/file-records.ts).
import { pageRole } from "@/modules/workspaces/permissions";
import { journalLocked } from "@/modules/page-locks/page-lock-check";
import type { Identity, Page } from "@/modules/shared/types";

export async function writableCapturePage(user: Identity, page: Page) {
  if (page.deleted_at || page.locked || (page.kind !== "document" && page.kind !== "database")) return false;
  const role = await pageRole(user, page);
  return (role === "editor" || role === "owner") && !(await journalLocked(user, page));
}

export const writable = async (user: Identity, page: Page) => page.kind === "database" && await writableCapturePage(user, page);
