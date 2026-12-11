// Shared widget helpers – a page's access for a person, an encrypted
// space's info, and the text helpers built on them – moved verbatim
// out of modules/mobile/mobile-widgets.ts (which imports and
// re-exports them) so modules/mobile/widget-task-context.ts can use
// them without loading the whole widgets file it is loaded from.
import { eq, sql as dsql } from "drizzle-orm";
import { one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { ct } from "@/modules/platform/content-locale";
import { journalLocked } from "@/modules/page-locks/page-locks";
import { pageRole } from "@/modules/workspaces/permissions";
import type { Identity, Page } from "@/modules/shared/types";

const TITLE = 80;

export const clip = (text: string, max = TITLE) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};
export const untitled = () => ct("Ohne Titel", "Untitled");

type SpaceInfo = { encrypted: number; encrypt_titles: number; name: string };
export const spaceInfo = async (spaceId: string): Promise<SpaceInfo | undefined> => {
  const s = spacesTable;
  const [space] = await orm
    .select({ name: s.name, encrypted: dsql<number>`coalesce(${s.encrypted}, 0)`, encrypt_titles: dsql<number>`coalesce(${s.encrypt_titles}, 0)` })
    .from(s)
    .where(eq(s.id, spaceId))
    .limit(1);
  return space;
};

// What a page is for this person: readable, behind a PIN, encrypted.
export type Access = { page: Page; role: NonNullable<Awaited<ReturnType<typeof pageRole>>>; locked: boolean; encrypted: boolean };
export async function pageAccess(user: Identity, pageId: string | null | undefined): Promise<Access | null> {
  if (!pageId) return null;
  // Raw: the whole page row is read as a Page (pageRole, the widgets).
  const page = await one<Page>("SELECT * FROM pages WHERE id=? AND deleted_at IS NULL", pageId);
  if (!page) return null;
  const role = await pageRole(user, page);
  if (!role) return null;
  return { page, role, locked: await journalLocked(user, page), encrypted: !!(await spaceInfo(page.space_id))?.encrypted };
}
