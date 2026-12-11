// Whether a person may add to a page through the capture: a database or a
// document they may edit, not locked, not behind a journal PIN. Cut verbatim
// out of modules/capture/capture.ts, which re-exports it, so the AI's inbox
// sorting asks it without loading the capture.
import { pageRole } from "@/modules/workspaces/permissions";
import { journalLocked } from "@/modules/page-locks/page-locks";
import type { Identity, Page } from "@/modules/shared/types";

export async function writableCapturePage(user: Identity, page: Page) {
  if (page.deleted_at || page.locked || (page.kind !== "document" && page.kind !== "database")) return false;
  const role = await pageRole(user, page);
  return (role === "editor" || role === "owner") && !(await journalLocked(user, page));
}

export const writable = async (user: Identity, page: Page) => page.kind === "database" && await writableCapturePage(user, page);
