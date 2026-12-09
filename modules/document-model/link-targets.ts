// The icons of pages and records that links point to (#96): a link in a
// document shows the target's own icon – emoji, uploaded picture or symbol –
// or the default of its kind. Pages in the sidebar tree are known to the
// client already; records and pages it does not know are asked for here
// (GET /api/link-targets?ids=<page>,<page>:<record>,…).
//
// Only what the person may read: the page (its space, role, not in the
// trash), and for records the record's own permissions. Anything else is
// left out of the answer – no icon, no kind, not even whether it exists.
// No titles: the link keeps its own text.
import { and, eq } from "drizzle-orm";
import { one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { pageRole } from "@/modules/workspaces/permissions";
import { rowRoleResolver } from "@/modules/record-access/row-access";
import { journalLocked } from "@/modules/page-locks/page-locks";
import type { Identity, Page } from "@/modules/shared/types";

export const LINK_TARGETS_LIMIT = 100;
export type LinkTargetInfo = { icon: string; kind: string };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "<page>" or "<page>:<record>"; null for anything else.
export function parseTargetKey(key: string): { pageId: string; rowId?: string } | null {
  const [pageId, rowId, more] = key.split(":");
  if (more !== undefined || !ID.test(pageId || "") || (rowId !== undefined && !ID.test(rowId))) return null;
  return rowId ? { pageId, rowId } : { pageId };
}

export async function linkTargets(user: Identity, keys: readonly string[]): Promise<Record<string, LinkTargetInfo>> {
  const out: Record<string, LinkTargetInfo> = {};
  const pages = new Map<string, Page | null>();
  const resolvers = new Map<string, Awaited<ReturnType<typeof rowRoleResolver>>>();
  const readable = async (pageId: string) => {
    if (!pages.has(pageId)) {
      // Raw: the whole page row (SELECT *) is read as a Page for pageRole().
      const page = await one<Page>("SELECT * FROM pages WHERE id=?", pageId) || null;
      pages.set(pageId, page && !page.deleted_at && !page.synced && await pageRole(user, page) && !(await journalLocked(user, page)) ? page : null);
    }
    return pages.get(pageId) || null;
  };
  for (const key of [...new Set(keys)].slice(0, LINK_TARGETS_LIMIT)) {
    const target = parseTargetKey(key);
    if (!target) continue;
    const page = await readable(target.pageId);
    if (!page) continue;
    if (!target.rowId) {
      out[key] = { icon: page.icon || "", kind: page.kind };
      continue;
    }
    if (page.kind !== "database") continue;
    const r = rowsTable;
    const [row] = await orm
      .select({ id: r.id, access: r.access, created_by: r.created_by, icon: r.icon })
      .from(r)
      .where(and(eq(r.id, target.rowId), eq(r.page_id, page.id)))
      .limit(1);
    if (!row) continue;
    if (!resolvers.has(page.id)) resolvers.set(page.id, await rowRoleResolver(user, page));
    if (!resolvers.get(page.id)!(row)) continue;
    out[key] = { icon: row.icon || "", kind: "record" };
  }
  return out;
}
