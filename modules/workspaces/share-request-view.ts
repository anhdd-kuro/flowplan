// The Share dialog only shows other people’s requests to page managers.
import { and, asc, eq, gt } from "drizzle-orm";
import { accessRequestsTable } from "@/modules/platform/db-schema/access-requests";
import { orm } from "@/modules/platform/orm";
import { usersTable } from "@/modules/platform/db-schema/users";
import { isGuest, pageRole } from "./permissions";
import { canSharePage } from "./share-rights";
import { encryptedSpace } from "./encrypted-space";
import { journalLocked } from "./page-lock-check";
import type { Identity, Page } from "@/modules/shared/types";

const ar = accessRequestsTable;

export type RequestRow = { id: string; workspace_id: string; page_id: string; email: string; message: string; requested_by: string; created_at: number; expires_at: number };

// The columns of RequestRow.
export const REQUEST = { id: ar.id, workspace_id: ar.workspace_id, page_id: ar.page_id, email: ar.email, message: ar.message, requested_by: ar.requested_by, created_at: ar.created_at, expires_at: ar.expires_at };

// Who may ask: a member (not a guest, not through a token or a share link)
// who can read the page but not add people to it – outside encrypted
// spaces and behind a journal PIN only once it is entered.
export async function mayRequestShare(user: Identity, page: Page) {
  if (user.apiScope || user.demo) return false;
  if (!(await pageRole(user, page))) return false;
  if (await isGuest(user, page.workspace_id)) return false;
  if (await canSharePage(user, page)) return false;
  if (await encryptedSpace(page.space_id)) return false;
  return !(await journalLocked(user, page));
}

// What the Share dialog shows about requests (modules/workspaces/page-share.ts pageShares):
// to those who decide every open request of the page, grouped by address;
// to someone who may ask only their own.
export async function shareRequestsFor(user: Identity, page: Page, manage: boolean, now = Date.now()) {
  if (manage) {
    const rows: (RequestRow & { name: string })[] = await orm
      .select({ ...REQUEST, name: usersTable.name })
      .from(ar)
      .innerJoin(usersTable, eq(usersTable.id, ar.requested_by))
      .where(and(eq(ar.page_id, page.id), gt(ar.expires_at, now)))
      .orderBy(asc(ar.created_at));
    const byEmail = new Map<string, { email: string; requestedBy: string[]; messages: string[]; createdAt: number; expiresAt: number }>();
    for (const r of rows) {
      const entry = byEmail.get(r.email) ?? { email: r.email, requestedBy: [], messages: [], createdAt: r.created_at, expiresAt: r.expires_at };
      if (!entry.requestedBy.includes(r.name)) entry.requestedBy.push(r.name);
      if (r.message) entry.messages.push(r.message);
      entry.expiresAt = Math.max(entry.expiresAt, r.expires_at);
      byEmail.set(r.email, entry);
    }
    return { requests: [...byEmail.values()], mayRequest: false, mine: [] };
  }
  if (!(await mayRequestShare(user, page))) return { requests: [], mayRequest: false, mine: [] };
  const mine = await orm
    .select({ id: ar.id, email: ar.email, created_at: ar.created_at, expires_at: ar.expires_at })
    .from(ar)
    .where(and(eq(ar.page_id, page.id), eq(ar.requested_by, user.id), gt(ar.expires_at, now)))
    .orderBy(asc(ar.created_at));
  return { requests: [], mayRequest: true, mine: mine.map((r) => ({ id: r.id, email: r.email, createdAt: r.created_at, expiresAt: r.expires_at })) };
}
