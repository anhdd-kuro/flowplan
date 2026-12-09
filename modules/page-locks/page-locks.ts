// Whether a page is behind a lock the person has not opened: a journal's
// PIN or a protected page (#950). Every feature that reads pages asks here;
// setting and entering a journal's PIN stays with the journal
// (modules/journal/journal-extras.ts), the protection password with
// ./protected-pages.ts.
import { and, eq, gt, inArray, isNotNull, notExists, sql } from "drizzle-orm";
import { all, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { journalSettingsTable } from "@/modules/platform/db-schema/journal-settings";
import { journalUnlocksTable } from "@/modules/platform/db-schema/journal-unlocks";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { HttpError } from "@/modules/platform/http-error";
import { encryptedPageIds } from "@/modules/auth/e2ee-server";
import type { Identity, Page } from "@/modules/shared/types";
import { someAsync } from "@/modules/shared/each-async";
import { keepUntil } from "@/modules/platform/read-memo";
import { anyProtected, lockedProtectedRoots, PROTECTED_LOCKED, PROTECTED_TOKEN, protectedRoots, spaceUnlocked, withDescendants } from "./protected-pages";

type SettingsRow = {
  page_id: string;
  template: string;
  trackers: string;
  lock_hash: string | null;
  ics_url: string | null;
  options: string;
};
export async function settingsRow(journalId: string) {
  const [row]: (SettingsRow | undefined)[] = await orm.select().from(journalSettingsTable).where(eq(journalSettingsTable.page_id, journalId)).limit(1);
  return row;
}
// The journal, its days and every page below it – trashed ones too, which
// could be restored with their links.
export const JOURNAL_TREE = `WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT p.id FROM pages p JOIN tree t ON p.parent_id=t.id)`;
// Whether the page is a journal with a PIN, one of its days or a page
// below it – or a protected page (#950) or one below it. Such pages are not
// shared or published (modules/publishing/share-links.ts, modules/publishing/publication.ts) – whether or
// not the person has entered the PIN or unlocked the space.
export async function inPinJournal(page: Pick<Page, "id">) {
  return await someAsync(await enclosingLocks(page as Page), async (lock) => !!lock.protected_at || !!(await settingsRow(lock.id))?.lock_hash);
}
// Ids of every page in a journal with a PIN in the workspace, and of every
// protected page and the pages below it (#950).
export async function pinJournalPageIds(workspaceId: string) {
  const journals = await orm
    .select({ id: pagesTable.id })
    .from(pagesTable)
    .innerJoin(journalSettingsTable, eq(journalSettingsTable.page_id, pagesTable.id))
    .where(and(eq(pagesTable.workspace_id, workspaceId), isNotNull(journalSettingsTable.lock_hash)));
  const ids = new Set<string>();
  for (const journal of journals)
    // Raw: WITH RECURSIVE (the query builder has none).
    for (const page of await all<{ id: string }>(`${JOURNAL_TREE} SELECT id FROM tree`, journal.id)) ids.add(page.id);
  const roots = (await protectedRoots(workspaceId)).map((r) => r.id);
  if (roots.length) for (const page of await withDescendants(roots)) ids.add(page);
  return ids;
}
export const PIN_JOURNAL_NOT_SHARED = "Ein Journal mit PIN oder eine geschützte Seite lässt sich nicht freigeben oder veröffentlichen.";
// The journals a page lies in – the journal itself, its days and any page
// below, nested journals included – and the protected pages above it or
// the page itself (#950), nearest first.
type EnclosingLock = { id: string; kind: string; protected_at: string | null; space_id: string };
async function enclosingLocks(page: Pick<Page, "id">) {
  // Raw: WITH RECURSIVE (the query builder has none).
  return await all<EnclosingLock>(
    `WITH RECURSIVE up(id,parent_id,kind,protected_at,space_id,depth) AS (
       SELECT id,parent_id,kind,protected_at,space_id,0 FROM pages WHERE id=?
       UNION ALL SELECT p.id,p.parent_id,p.kind,p.protected_at,p.space_id,up.depth+1 FROM pages p JOIN up ON p.id=up.parent_id WHERE up.depth<64)
     SELECT id,kind,protected_at,space_id FROM up WHERE kind='journal' OR protected_at IS NOT NULL ORDER BY depth`,
    page.id,
  );
}
// What keeps the page closed for the person: a journal whose PIN they have
// not entered (the page itself, a day or any page below a journal), or a
// protected page whose space this session has not unlocked (#950; API
// tokens never unlock) – or null.
// The person's unlock of a journal's PIN that still lasts.
async function journalUnlockRow(userId: string, journalId: string) {
  const [unlock] = await orm
    .select({ until: journalUnlocksTable.until })
    .from(journalUnlocksTable)
    .where(and(eq(journalUnlocksTable.user_id, userId), eq(journalUnlocksTable.page_id, journalId), gt(journalUnlocksTable.until, Date.now())))
    .limit(1);
  return unlock;
}
export type PageLock = { id: string; protectedSpace: string | null };
export async function pageLock(user: Identity, page: Pick<Page, "id">): Promise<PageLock | null> {
  for (const lock of await enclosingLocks(page)) {
    if (lock.protected_at) {
      if (!(await spaceUnlocked(user, lock.space_id))) return { id: lock.id, protectedSpace: lock.space_id };
    }
    if (lock.kind !== "journal" || !(await settingsRow(lock.id))?.lock_hash) continue;
    const unlock = await journalUnlockRow(user.id, lock.id);
    // An answer kept for its unchanged refresh ends with the unlock (modules/platform/kept-answers.ts).
    if (unlock) keepUntil(Number(unlock.until));
    else return { id: lock.id, protectedSpace: null };
  }
  return null;
}
// An open page inside a journal with a PIN (the journal, a day, a page
// below): the journal and until when the person's unlock lasts – the
// earliest of nested ones. The client shows the lock screen then, without
// a reload. null: no PIN journal above, or not unlocked.
export async function journalUnlock(user: Identity, page: Pick<Page, "id">) {
  let out: { journalId: string; until: number } | null = null;
  for (const lock of await enclosingLocks(page)) {
    if (lock.kind !== "journal" || !(await settingsRow(lock.id))?.lock_hash) continue;
    const unlock = await journalUnlockRow(user.id, lock.id);
    if (!unlock) return null;
    if (!out || Number(unlock.until) < out.until) out = { journalId: lock.id, until: Number(unlock.until) };
  }
  return out;
}
// The journal (or protected page) that keeps the page closed for the
// person, or null.
export async function lockingJournal(user: Identity, page: Page) {
  return (await pageLock(user, page))?.id || null;
}
// Whether the page is behind a journal PIN the person has not entered, or
// a protected page of a space this session has not unlocked.
export async function journalLocked(user: Identity, page: Page) {
  return !!(await pageLock(user, page));
}
export async function requireUnlocked(user: Identity, page: Page) {
  const lock = await pageLock(user, page);
  if (lock)
    throw new HttpError(423, lock.protectedSpace ? (user.apiScope ? PROTECTED_TOKEN : PROTECTED_LOCKED) : "Dieses Journal ist gesperrt.");
}
// The locks a page lies behind, whoever asks: journals with a PIN
// ("journal:<id>") and protected pages (#950) by their space
// ("protected:<space>" – one unlock opens all of a space's).
async function pageShields(pageId: string) {
  const out = new Set<string>();
  for (const lock of await enclosingLocks({ id: pageId })) {
    if (lock.protected_at) out.add(`protected:${lock.space_id}`);
    if (lock.kind === "journal" && (await settingsRow(lock.id))?.lock_hash) out.add(`journal:${lock.id}`);
  }
  return out;
}
// Whether a file of page `ownerId` may be shown on page `shownOnId` (a
// media library link, a reused upload, a merge – modules/files/file-links.ts): every
// lock the owner lies behind keeps the other page shut too. Otherwise its
// readers, API tokens and share links would get the file of a PIN journal
// or a protected page without its PIN or password.
export async function shieldsCover(ownerId: string, shownOnId: string) {
  if (ownerId === shownOnId) return true;
  const own = await pageShields(ownerId);
  if (!own.size) return true;
  const there = await pageShields(shownOnId);
  return [...own].every((shield) => there.has(shield));
}
// Whether a page lies behind a protection password or a journal PIN at all:
// its files are not shown outside such a lock (chat attachments, #951).
export async function pageShielded(pageId: string) {
  return (await pageShields(pageId)).size > 0;
}
export const SHIELDED_FILE ="Diese Datei liegt auf einer geschützten Seite oder in einem Journal mit PIN und lässt sich nur dort verwenden.";
// A notification about a page behind a PIN its recipient has not entered
// shows only this instead of its text (inbox, desktop feed, push, e-mail,
// chat apps): its text may quote a record or a task from there. Security
// notices (wrong PINs, a reset PIN) keep their text.
export const LOCKED_NOTICE = "Dieses Journal ist gesperrt.";
export async function lockedNotification() {
  // Without any PIN or protected page on the instance nothing is checked.
  // A notification never comes with a session: those about protected
  // pages (#950) always show only this notice.
  const [pin] = await orm.select({ one: sql<number>`1` }).from(journalSettingsTable).where(isNotNull(journalSettingsTable.lock_hash)).limit(1);
  if (!pin && !(await anyProtected())) return async () => false;
  const known = new Map<string, boolean>();
  return async (n: { user_id?: string; page_id: string | null; kind: string | null }, userId = n.user_id || "") => {
    if (!n.page_id || n.kind === "security" || n.kind === "incident") return false;
    const key = `${userId}:${n.page_id}`;
    if (!known.has(key)) {
      // Raw: read as a Page.
      const page = await one<Page>("SELECT * FROM pages WHERE id=?", n.page_id);
      known.set(key, !!page && await journalLocked({ id: userId } as Identity, page));
    }
    return known.get(key)!;
  };
}
// Ids of all pages behind a PIN the person has not entered, or below a
// protected page of a space this session has not unlocked (#950).
// `titles`: protected pages stay in (search, whose index holds only their
// titles – modules/search/search-index.ts).
export async function lockedPageIds(user: Identity, workspaceId: string, options: { titles?: boolean } = {}) {
  const unlocked = orm
    .select({ one: sql`1` })
    .from(journalUnlocksTable)
    .where(and(eq(journalUnlocksTable.page_id, pagesTable.id), eq(journalUnlocksTable.user_id, user.id), gt(journalUnlocksTable.until, Date.now())));
  const pinned = (await orm
    .select({ id: pagesTable.id })
    .from(pagesTable)
    .innerJoin(journalSettingsTable, eq(journalSettingsTable.page_id, pagesTable.id))
    .where(and(eq(pagesTable.workspace_id, workspaceId), isNotNull(journalSettingsTable.lock_hash), notExists(unlocked)))).map((r) => r.id);
  const locked = options.titles ? pinned : [...pinned, ...(await lockedProtectedRoots(user, workspaceId))];
  // Pages of end-to-end encrypted spaces count as locked too: the server
  // holds no plaintext of them for search, exports, previews or the AI
  // (modules/auth/e2ee-server.ts). Their sub-pages are in the same space.
  const encrypted = await encryptedPageIds(workspaceId);
  if (!locked.length) return encrypted;
  // The journals, their days and every page below them.
  const ids = new Set([...locked, ...encrypted]);
  let level = locked;
  for (let depth = 0; level.length && depth < 64; depth++) {
    level = (await orm.select({ id: pagesTable.id }).from(pagesTable).where(inArray(pagesTable.parent_id, level)))
      .map((r) => r.id)
      .filter((id) => !ids.has(id));
    for (const id of level) ids.add(id);
  }
  return ids;
}
