// Who a workflow runs as (docs/specs/workflows.md §8.10, §9.1): the person
// who activated it, loaded fresh, never with admin rights, an API scope or
// a demo; checked before every step. And what that person may observe: an
// event only starts a run when the page (and record) is visible to them.
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { journalSettingsTable } from "@/modules/platform/db-schema/journal-settings";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { isGuest, memberRole, pageRole } from "@/modules/workspaces/permissions";
import { rowRoleResolver } from "@/modules/record-access/row-access";
import { isEncryptedPage } from "@/modules/auth/e2ee-server";
import type { Identity, Page, User } from "@/modules/shared/types";

// The person, as the background sees them: no session, no admin rights.
export async function runnerIdentity(userId: string | null | undefined): Promise<Identity | null> {
  if (!userId) return null;
  // raw: the whole user row becomes the Identity other modules read.
  const user = await one<User>("SELECT * FROM users WHERE id=? AND disabled=0", userId);
  if (!user || (user as { demo_until?: number | null }).demo_until) return null;
  return { ...user, groups: [], isAdmin: false, workflowRun: true } as Identity;
}

// Below a journal with a PIN: closed to workflows even while unlocked (§9.1,
// the same rule as for the AI) – a background run has no unlocked session.
// Protected pages (#950) and all below them likewise.
export async function behindJournalPin(page: Pick<Page, "id" | "parent_id">): Promise<boolean> {
  const j = journalSettingsTable;
  const p = pagesTable;
  const exists = async (q: PromiseLike<unknown[]>) => (await q).length > 0;
  if (
    !(await exists(orm.select({ one: sql`1` }).from(j).where(isNotNull(j.lock_hash)).limit(1))) &&
    !(await exists(orm.select({ one: sql`1` }).from(p).where(isNotNull(p.protected_at)).limit(1)))
  )
    return false;
  const seen = new Set<string>();
  let current: Pick<Page, "id" | "parent_id"> | undefined = page;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (await exists(orm.select({ one: sql`1` }).from(j).where(and(eq(j.page_id, current.id), isNotNull(j.lock_hash))).limit(1))) return true;
    if (await exists(orm.select({ one: sql`1` }).from(p).where(and(eq(p.id, current.id), isNotNull(p.protected_at))).limit(1))) return true;
    current = current.parent_id ? (await orm.select({ id: p.id, parent_id: p.parent_id }).from(p).where(eq(p.id, current.parent_id)).limit(1))[0] : undefined;
  }
  return false;
}

// Whether the person may see the page (and record) an event is about – the
// check of the webhooks (readerMaySee in modules/notifications/webhooks.ts) plus the PIN rule.
export async function mayObserve(who: Identity | null, pageId: string | null | undefined, rowId?: string | null) {
  if (!who) return false;
  if (!pageId) return true;
  // raw: the whole page row goes to pageRole and the encryption check.
  const page = await one<Page>("SELECT * FROM pages WHERE id=?", pageId);
  if (!page || page.deleted_at) return false;
  const role = await pageRole(who, page);
  if (!role || (await behindJournalPin(page)) || (await isEncryptedPage(page))) return false;
  if (!rowId) return true;
  const r = rowsTable;
  const [row] = await orm.select({ id: r.id, access: r.access, created_by: r.created_by }).from(r).where(and(eq(r.id, rowId), eq(r.page_id, page.id))).limit(1);
  return !!row && !!(await rowRoleResolver(who, page, role))(row);
}

// The checks before every step of a live run (§8.10): the person exists and
// is active, a full member (no guest) and editor or owner of the workflow
// page. The reason when not (shown on the page and in the message).
export async function runnerProblem(workflowPage: Page, runner: Identity | null): Promise<string | null> {
  if (!runner) return "Die ausführende Person gibt es nicht mehr oder ihr Konto ist deaktiviert.";
  if (!(await memberRole(runner, workflowPage.workspace_id)) || (await isGuest(runner, workflowPage.workspace_id)))
    return `Läuft als ${runner.name}, die kein Mitglied des Arbeitsbereichs mehr ist.`;
  const role = await pageRole(runner, workflowPage);
  if (role !== "editor" && role !== "owner") return `Läuft als ${runner.name}, die keine Bearbeitungsrechte mehr hat.`;
  return null;
}
