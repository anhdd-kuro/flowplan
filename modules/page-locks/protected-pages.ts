// Protected pages (#950): a lock on the server, like the PIN of a journal
// (modules/journal/journal-extras.ts) – not encryption. Who manages a space gives it a
// protection password ("Schutzpasswort"); who may edit a page of the space
// marks it "Geschützt". Until a session unlocks the space – with the
// password or with a passkey of the person (Face ID, Touch ID, Windows
// Hello, Android) – the server delivers nothing of the page and of what lies
// below it (sub-pages, records and their documents): the lock checks of the
// journal PIN (lockingJournal, requireUnlocked, lockedPageIds, inPinJournal
// …) cover protected pages as well. API tokens, MCP, workflows and
// background work never unlock: they have no session.
//
// The password is stored as a scrypt hash. Wrong passwords count like wrong
// journal PINs: 5 per 5 minutes and 20 per day for each person and space,
// in login_failures (key "pin:<user>:<space>", so a restart hands out no
// fresh attempts); after the fifth in a row the space's managers hear of it.
// An unlock lasts 15 minutes and is renewed while the person opens the
// space's protected pages (15 minutes of inactivity); "Sperren" ends it.
//
// Search never holds the content of a protected page, its records, comments
// or files (modules/search/search-index.ts) – only its title.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { and, asc, count, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { all, audit, id, lockFor, nowText, one, refuseKeeping, run } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { loginFailuresTable } from "@/modules/platform/db-schema/login-failures";
import { notificationsTable } from "@/modules/platform/db-schema/notifications";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { passkeysTable } from "@/modules/platform/db-schema/passkeys";
import { spaceProtectionTable } from "@/modules/platform/db-schema/space-protection";
import { spaceUnlocksTable } from "@/modules/platform/db-schema/space-unlocks";
import { usersTable } from "@/modules/platform/db-schema/users";
import { protectedPages } from "./page-locks-indexes";
import { HttpError } from "@/modules/platform/http-error";
import { ct } from "@/modules/platform/content-locale";
import { failuresSince } from "@/modules/auth/local-auth";
import { isGuest, memberRole, pageRole, spaceRole } from "@/modules/workspaces/permissions";
import { keepUntil } from "@/modules/platform/read-memo";
import type { Identity, Page, Space } from "@/modules/shared/types";
import { PROTECTABLE_KINDS } from "./protected-kinds";
import { closeUnlockedStreams } from "./unlock-streams";
import { pagesChanged } from "@/modules/workspaces/workspace-live";

export const PROTECT_UNLOCK_MS = 15 * 60_000;
// Renewed at most once a minute while the person keeps opening the pages.
const RENEW_AFTER_MS = 60_000;
const BURST = 5,
  BURST_MS = 5 * 60_000,
  PER_DAY = 20,
  DAY_MS = 86_400_000;

export const PROTECTED_LOCKED = "Diese Seite ist geschützt. Entsperre sie mit dem Schutzpasswort des Bereichs.";
export const PROTECTED_TOKEN = "Diese Seite ist geschützt. API-Tokens und MCP können geschützte Seiten nicht lesen.";
export const PROTECTION_RESET_STEP_UP = "Bitte bestätige das Zurücksetzen des Schutzpassworts zur Sicherheit noch einmal.";
export const PROTECTION_SESSION_ONLY = "Entsperren geht nur im Browser oder in der App, nicht mit einem API-Token.";
export const NO_PROTECTION_PASSWORD = "Dieser Bereich hat kein Schutzpasswort.";
export const PROTECTED_NO_TEMPLATE = "Eine geschützte Seite lässt sich nicht als Vorlage speichern.";

export const protectionPasswordSchema = z
  .string()
  .min(8, "Das Schutzpasswort hat mindestens 8 Zeichen.")
  .max(200, "Das Schutzpasswort hat höchstens 200 Zeichen.");

type ProtectionRow = { space_id: string; hash: string; set_by: string | null; set_at: number };
export async function spaceProtection(spaceId: string | null | undefined) {
  if (!spaceId) return undefined;
  const [row]: (ProtectionRow | undefined)[] = await orm.select().from(spaceProtectionTable).where(eq(spaceProtectionTable.space_id, spaceId)).limit(1);
  return row;
}
// Whether any page of the instance is protected: without one nothing is
// looked up.
export async function anyProtected() {
  return (await orm.select({ one: sql`1` }).from(pagesTable).where(protectedPages()).limit(1)).length > 0;
}

function passwordHash(password: string, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${scryptSync(password.normalize("NFC"), salt, 32).toString("hex")}`;
}
function checkPassword(stored: string, password: string) {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = scryptSync(password.normalize("NFC"), salt, 32);
  const wanted = Buffer.from(expected, "hex");
  return wanted.length === actual.length && timingSafeEqual(actual, wanted);
}

// ---- Who may do what ----

const workspaceOwner = async (user: Identity, workspaceId: string) =>
  (await memberRole(user, workspaceId)) === "owner" && !(await isGuest(user, workspaceId));
// Sets, changes and removes the password: who manages the space (its owner,
// owners of spaces above it, workspace owners – modules/workspaces/workspace-lifecycle.ts).
export async function mayManageProtection(user: Identity, space: Space) {
  if (user.apiScope) return false;
  // Loaded when needed: modules/workspaces/workspace-lifecycle.ts reaches this module
  // again through its imports.
  const { canManageSpace } = await import("@/modules/workspaces/workspace-lifecycle");
  return await canManageSpace(user, space);
}
// Removes a password nobody knows any more (a reset): workspace owners,
// confirmed once more (modules/auth/step-up.ts).
export async function mayResetProtection(user: Identity, space: Pick<Space, "workspace_id">) {
  return !user.apiScope && (await workspaceOwner(user, space.workspace_id));
}
async function spaceRow(spaceId: string) {
  // Raw: read as a Space.
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", spaceId);
  if (!space) throw new HttpError(404, "Bereich nicht gefunden.");
  return space;
}

// ---- Unlocking ----

// Whether this session unlocked the space (API tokens and identities
// without a session never have).
// The session's unlock of the space that still lasts.
async function unlockRow(sessionKey: string, spaceId: string, userId: string, now: number) {
  const [row] = await orm
    .select({ until: spaceUnlocksTable.until })
    .from(spaceUnlocksTable)
    .where(and(eq(spaceUnlocksTable.session_key, sessionKey), eq(spaceUnlocksTable.space_id, spaceId), eq(spaceUnlocksTable.user_id, userId), gt(spaceUnlocksTable.until, now)))
    .limit(1);
  return row;
}
export async function spaceUnlocked(user: Identity, spaceId: string, now = Date.now()) {
  if (user.apiScope || !user.unlockKey) return false;
  const row = await unlockRow(user.unlockKey, spaceId, user.id, now);
  // An answer kept for its unchanged refresh ends with the unlock (modules/platform/kept-answers.ts).
  if (row) keepUntil(Number(row.until));
  return !!row;
}
export async function unlockedUntil(user: Identity, spaceId: string, now = Date.now()) {
  if (user.apiScope || !user.unlockKey) return null;
  const row = await unlockRow(user.unlockKey, spaceId, user.id, now);
  return row ? Number(row.until) : null;
}
async function unlockFor(user: Identity, spaceId: string, now = Date.now()) {
  if (!user.unlockKey || user.apiScope) throw new HttpError(403, PROTECTION_SESSION_ONLY);
  await orm.delete(spaceUnlocksTable).where(lt(spaceUnlocksTable.until, now));
  await orm
    .insert(spaceUnlocksTable)
    .values({ session_key: user.unlockKey, space_id: spaceId, user_id: user.id, until: now + PROTECT_UNLOCK_MS })
    .onConflictDoUpdate({
      target: [spaceUnlocksTable.session_key, spaceUnlocksTable.space_id],
      set: { until: sql`excluded.until`, user_id: sql`excluded.user_id` },
    });
  return now + PROTECT_UNLOCK_MS;
}
// Opening a protected page keeps the space unlocked: the 15 minutes count
// from the last time (at most one write a minute). Best effort – a refusal
// to write (a read-only instance) leaves the unlock as it is.
export async function renewUnlock(user: Identity, spaceId: string, now = Date.now()) {
  if (user.apiScope || !user.unlockKey) return;
  try {
    await orm
      .update(spaceUnlocksTable)
      .set({ until: now + PROTECT_UNLOCK_MS })
      .where(
        and(
          eq(spaceUnlocksTable.session_key, user.unlockKey),
          eq(spaceUnlocksTable.space_id, spaceId),
          eq(spaceUnlocksTable.user_id, user.id),
          gt(spaceUnlocksTable.until, now),
          lt(spaceUnlocksTable.until, now + PROTECT_UNLOCK_MS - RENEW_AFTER_MS),
        ),
      );
  } catch {}
}
// Writing on a protected page (a command checked with write() in
// modules/api/api.ts) counts as activity too – not the timed refreshes and live
// streams, so an open tab alone does not keep the space open.
export async function renewWhileEditing(user: Identity, page: Pick<Page, "id">) {
  if (user.apiScope || !user.unlockKey || !(await anyProtected())) return;
  const root = await protectingRoot(page.id);
  if (root) await renewUnlock(user, root.space_id);
}
// Unlocking opens nothing by itself – each page still needs its role – but
// only who may read the space, or at least one of its protected pages (one
// shared with them from a space they cannot see), may try its password.
// Anyone else hears the same as for a space that does not exist, so
// neither the space nor its password can be probed.
async function requireReader(user: Identity, space: Space) {
  const missing = new HttpError(404, "Bereich nicht gefunden.");
  if (space.deleted_at || !(await memberRole(user, space.workspace_id))) throw missing;
  if (await spaceRole(user, space)) return;
  // Raw: read as a Page.
  for (const page of await all<Page>("SELECT * FROM pages WHERE space_id=? AND protected_at IS NOT NULL AND deleted_at IS NULL", space.id))
    if (await pageRole(user, page)) return;
  throw missing;
}
// The counter of a person's attempts at a space's password; also the lock
// the command takes for them (modules/api/api.ts KEEPS_REFUSALS). The same form as
// the journal PIN's (modules/journal/journal-extras.ts pinAttemptKey), so the day's
// count survives the pruning of sign-in failures (modules/auth/local-auth.ts).
export const protectionAttemptKey = (user: Pick<Identity, "id">, spaceId: string) => `pin:${user.id}:${spaceId}`;
// A password entered for a space, under the limits. Runs inside the
// command's transaction: parallel attempts take turns (lockFor), a wrong
// one is refused with refuseKeeping so its failure row and the alert stay.
async function checkAttempt(user: Identity, space: Space, stored: string, password: string, wrong: string, now = Date.now()) {
  const key = protectionAttemptKey(user, space.id);
  await lockFor(key);
  await orm.delete(loginFailuresTable).where(and(eq(loginFailuresTable.key, key), lt(loginFailuresTable.at, now - DAY_MS)));
  if ((await failuresSince(key, DAY_MS, now)) >= PER_DAY)
    throw new HttpError(429, "Zu viele Versuche für heute. Bitte morgen erneut versuchen.");
  const burst = await failuresSince(key, BURST_MS, now);
  if (burst >= BURST) throw new HttpError(429, "Zu viele Versuche. Warte ein paar Minuten.");
  if (checkPassword(stored, password)) {
    await orm.delete(loginFailuresTable).where(eq(loginFailuresTable.key, key));
    return;
  }
  // Raw: refuseKeeping takes the statements as text.
  await refuseKeeping(
    new HttpError(403, wrong),
    ["INSERT INTO login_failures(key,at) VALUES(?,?)", key, now],
    ...(burst + 1 === BURST ? await attemptsAlert(user, space) : []),
  );
}
// Who manages the space hears when someone keeps entering a wrong password
// (once per burst; their own typos stay quiet): the space's owner and who
// set the password.
async function managersToTell(space: Space, except: string) {
  const protection = await spaceProtection(space.id);
  const ids = [...new Set([space.owner_id, protection?.set_by].filter((v): v is string => !!v && v !== except))];
  const out: string[] = [];
  for (const userId of ids)
    if ((await orm.select({ one: sql`1` }).from(usersTable).where(and(eq(usersTable.id, userId), eq(usersTable.disabled, 0))).limit(1)).length) out.push(userId);
  return out;
}
async function firstProtectedPage(spaceId: string) {
  const [page] = await orm
    .select({ id: pagesTable.id })
    .from(pagesTable)
    .where(and(eq(pagesTable.space_id, spaceId), protectedPages()))
    .orderBy(asc(pagesTable.id))
    .limit(1);
  return page?.id ?? null;
}
// Raw: refuseKeeping (checkAttempt) takes the statements as text.
async function attemptsAlert(user: Identity, space: Space): Promise<[string, ...(string | null)[]][]> {
  const pageId = await firstProtectedPage(space.id);
  return (await managersToTell(space, user.id)).map((to) => [
    "INSERT INTO notifications(id,user_id,body,page_id,kind) VALUES(?,?,?,?,'security')",
    id(),
    to,
    ct(
      `${user.name} hat mehrmals ein falsches Schutzpasswort für den Bereich „${space.name}“ eingegeben`,
      `${user.name} entered a wrong protection password for the space “${space.name}” several times`,
    ),
    pageId,
  ]);
}
export async function unlockSpace(user: Identity, spaceId: string, password: string, now = Date.now()) {
  if (!user.unlockKey || user.apiScope) throw new HttpError(403, PROTECTION_SESSION_ONLY);
  const space = await spaceRow(spaceId);
  await requireReader(user, space);
  const protection = await spaceProtection(space.id);
  if (!protection) throw new HttpError(409, NO_PROTECTION_PASSWORD);
  await checkAttempt(user, space, protection.hash, password, "Das Schutzpasswort stimmt nicht.", now);
  return { until: await unlockFor(user, space.id, now) };
}
// After the person confirmed with one of their passkeys (with user
// verification: Face ID, Touch ID, Windows Hello, the device PIN; checked
// in modules/auth/local-auth.ts passkeyUnlock).
export async function unlockSpaceWithPasskey(user: Identity, spaceId: string, now = Date.now()) {
  if (!user.unlockKey || user.apiScope) throw new HttpError(403, PROTECTION_SESSION_ONLY);
  const space = await spaceRow(spaceId);
  await requireReader(user, space);
  if (!(await spaceProtection(space.id))) throw new HttpError(409, NO_PROTECTION_PASSWORD);
  return { until: await unlockFor(user, space.id, now) };
}
// "Sperren": this session's unlock of the space (or of all spaces) ends.
export async function lockSpaceNow(user: Identity, spaceId: string | null) {
  if (!user.unlockKey) return;
  const spaces = spaceId
    ? [spaceId]
    : (await orm.select({ space_id: spaceUnlocksTable.space_id }).from(spaceUnlocksTable).where(eq(spaceUnlocksTable.session_key, user.unlockKey))).map((r) => r.space_id);
  if (spaceId) await orm.delete(spaceUnlocksTable).where(and(eq(spaceUnlocksTable.session_key, user.unlockKey), eq(spaceUnlocksTable.space_id, spaceId)));
  else await orm.delete(spaceUnlocksTable).where(eq(spaceUnlocksTable.session_key, user.unlockKey));
  // Its live streams of the space's pages close at once (modules/page-locks/unlock-streams.ts).
  closeUnlockedStreams(user.unlockKey, spaceId);
  await signalLocked(spaces);
}
// Pages without a live stream of their own – a database, a record's page
// – learn of a lock through the workspace's live signal: the tabs that
// have one of the spaces' protected pages open fetch it again and get the
// lock screen (modules/workspaces/workspace-live.ts, modules/ui/ui/use-workspace-signals.ts).
// Locked in another tab with BroadcastChannel, on another device or through
// the API alike.
async function signalLocked(spaceIds: string[]) {
  if (!spaceIds.length) return;
  const roots = (await orm.select({ id: pagesTable.id }).from(pagesTable).where(and(inArray(pagesTable.space_id, spaceIds), protectedPages()))).map((r) => r.id);
  if (roots.length) pagesChanged(await withDescendants(roots));
}

// ---- The space's password ----

export async function protectionStatus(user: Identity, spaceId: string) {
  const space = await spaceRow(spaceId);
  if (!(await spaceRole(user, space))) throw new HttpError(403, "Keine Berechtigung für diesen Bereich.");
  const protection = await spaceProtection(space.id);
  const setBy = protection?.set_by
    ? (await orm.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, protection.set_by)).limit(1))[0]
    : undefined;
  return {
    set: !!protection,
    setBy: setBy?.name ?? null,
    setAt: protection ? Number(protection.set_at) : null,
    pages: Number(
      (await orm.select({ n: count() }).from(pagesTable).where(and(eq(pagesTable.space_id, space.id), protectedPages(), isNull(pagesTable.deleted_at))))[0]?.n || 0,
    ),
    manage: await mayManageProtection(user, space),
    reset: !!protection && (await mayResetProtection(user, space)),
    unlockedUntil: await unlockedUntil(user, space.id),
  };
}
// Sets (`next`), changes (`next` and `current`) or removes (`next` null
// and `current`) the space's password; a workspace owner removes one
// nobody knows without `current` (a reset, confirmed with stepUp). Removing
// it opens every protected page of the space again (their mark goes).
export async function setSpaceProtection(user: Identity, spaceId: string, next: string | null, current?: string) {
  const space = await spaceRow(spaceId);
  if (!(await mayManageProtection(user, space)))
    throw new HttpError(403, "Das Schutzpasswort setzen nur, wer den Bereich verwaltet.");
  if (space.deleted_at) throw new HttpError(409, "Der Bereich liegt im Papierkorb.");
  const protection = await spaceProtection(space.id);
  if (next !== null) next = protectionPasswordSchema.parse(next);
  const reset = !!protection && next === null && !current && (await mayResetProtection(user, space));
  if (protection && !reset) await checkAttempt(user, space, protection.hash, current || "", "Das bisherige Schutzpasswort stimmt nicht.");
  if (reset && !user.stepUp) throw new HttpError(403, PROTECTION_RESET_STEP_UP);
  if (!protection && next === null) return { set: false, unprotected: 0 };
  let unprotected = 0;
  if (next === null) {
    if (reset) {
      await audit(user.id, "protection.reset", space.id, space.name.slice(0, 200));
      const pageId = await firstProtectedPage(space.id);
      for (const to of await managersToTell(space, user.id))
        await orm.insert(notificationsTable).values({
          id: id(),
          user_id: to,
          body: ct(
            `${user.name} hat das Schutzpasswort des Bereichs „${space.name}“ zurückgesetzt – seine geschützten Seiten sind wieder offen`,
            `${user.name} reset the protection password of the space “${space.name}” – its protected pages are open again`,
          ),
          page_id: pageId,
          kind: "security",
        });
    } else await audit(user.id, "protection.remove", space.id, space.name.slice(0, 200));
    unprotected = await changes(orm.update(pagesTable).set({ protected_at: null }).where(and(eq(pagesTable.space_id, space.id), protectedPages())));
    await orm.delete(spaceProtectionTable).where(eq(spaceProtectionTable.space_id, space.id));
    await orm.delete(spaceUnlocksTable).where(eq(spaceUnlocksTable.space_id, space.id));
    if (unprotected) await markSpaceDirty(space.id);
    return { set: false, unprotected: Number(unprotected) };
  }
  await orm
    .insert(spaceProtectionTable)
    .values({ space_id: space.id, hash: passwordHash(next), set_by: user.id, set_at: Date.now() })
    .onConflictDoUpdate({
      target: spaceProtectionTable.space_id,
      set: { hash: sql`excluded.hash`, set_by: sql`excluded.set_by`, set_at: sql`excluded.set_at` },
    });
  await audit(user.id, protection ? "protection.change" : "protection.set", space.id, space.name.slice(0, 200));
  // A new password: every other session locks again (their live streams
  // close); this one is open.
  await orm.delete(spaceUnlocksTable).where(eq(spaceUnlocksTable.space_id, space.id));
  closeUnlockedStreams(null, space.id);
  if (user.unlockKey) await unlockFor(user, space.id);
  await signalLocked([space.id]);
  return { set: true, unprotected: 0 };
}

// ---- Marking pages ----

// The page tree below `rootId` (the page itself too, trashed ones as well).
// Raw, with everything that uses it: WITH RECURSIVE (the query builder has none).
const TREE = `WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT p.id FROM pages p JOIN tree t ON p.parent_id=t.id)`;
// The search index drops (or takes back) the content of the tree: pages,
// records, comments, text comments and files (modules/search/search-index.ts).
async function markTreeDirty(rootId: string) {
  await run(`${TREE} INSERT INTO search_dirty SELECT id,'' FROM tree WHERE true ON CONFLICT DO NOTHING`, rootId);
  await run(`${TREE} INSERT INTO search_dirty SELECT page_id,id FROM rows WHERE page_id IN (SELECT id FROM tree) ON CONFLICT DO NOTHING`, rootId);
  await run(`${TREE} INSERT INTO search_dirty SELECT page_id,'c:'||id FROM comments WHERE page_id IN (SELECT id FROM tree) ON CONFLICT DO NOTHING`, rootId);
  await run(
    `${TREE} INSERT INTO search_dirty SELECT t.page_id,'m:'||m.id FROM inline_messages m JOIN inline_threads t ON t.id=m.thread_id WHERE t.page_id IN (SELECT id FROM tree) ON CONFLICT DO NOTHING`,
    rootId,
  );
  await run(`${TREE} INSERT INTO search_dirty SELECT page_id,'f:'||id FROM files WHERE page_id IN (SELECT id FROM tree) ON CONFLICT DO NOTHING`, rootId);
  // The AI's meaning search embeds them again – or drops them (modules/ai/semantic.ts).
  await run(`${TREE} INSERT INTO ai_embed_dirty(page_id,row_id) SELECT id,'' FROM tree WHERE true ON CONFLICT DO NOTHING`, rootId);
}
async function markSpaceDirty(spaceId: string) {
  for (const page of await orm.select({ id: pagesTable.id }).from(pagesTable).where(and(eq(pagesTable.space_id, spaceId), isNull(pagesTable.parent_id))))
    await markTreeDirty(page.id);
}
// Marks the page "Geschützt" (on) or takes the mark away (off). Marking
// needs the space's password to exist and ends every public way in (share
// links, publications, public forms – like a journal PIN); taking it away
// needs the space unlocked in this session.
export async function setPageProtected(user: Identity, page: Page, on: boolean) {
  if (user.apiScope) throw new HttpError(403, PROTECTION_SESSION_ONLY);
  const role = await pageRole(user, page);
  if (role !== "editor" && role !== "owner") throw new HttpError(403, "Keine Berechtigung für diese Seite.");
  if (!PROTECTABLE_KINDS.includes(page.kind))
    throw new HttpError(400, "Diese Art von Seite lässt sich nicht schützen.");
  if (on) {
    if (page.protected_at) return { protected: true, revoked: 0 };
    if (!(await spaceProtection(page.space_id)))
      throw new HttpError(409, "Lege zuerst in den Einstellungen des Bereichs ein Schutzpasswort fest.");
    await orm.update(pagesTable).set({ protected_at: nowText() }).where(eq(pagesTable.id, page.id));
    await audit(user.id, "page.protect", page.id, (page.title || "").slice(0, 200));
    const { revokePublicAccess } = await import("@/modules/journal/journal-extras");
    const revoked = await revokePublicAccess(user, page, "protection.revoke");
    await markTreeDirty(page.id);
    return { protected: true, revoked };
  }
  if (!page.protected_at) {
    if (await protectedAbove(page)) throw new HttpError(409, "Diese Seite ist über eine übergeordnete Seite geschützt.");
    return { protected: false, revoked: 0 };
  }
  if (!(await spaceUnlocked(user, page.space_id)))
    throw new HttpError(423, "Entsperre zuerst den Bereich, um den Schutz aufzuheben.");
  await orm.update(pagesTable).set({ protected_at: null }).where(eq(pagesTable.id, page.id));
  await audit(user.id, "page.unprotect", page.id, (page.title || "").slice(0, 200));
  await markTreeDirty(page.id);
  return { protected: false, revoked: 0 };
}
// Whether a page above this one is protected. Raw: WITH RECURSIVE.
async function protectedAbove(page: Pick<Page, "id" | "parent_id">) {
  if (!page.parent_id) return false;
  return !!(await one(
    `WITH RECURSIVE up(id,parent_id,protected_at,depth) AS (
       SELECT id,parent_id,protected_at,0 FROM pages WHERE id=?
       UNION ALL SELECT p.id,p.parent_id,p.protected_at,up.depth+1 FROM pages p JOIN up ON p.id=up.parent_id WHERE up.depth<64)
     SELECT 1 FROM up WHERE protected_at IS NOT NULL LIMIT 1`,
    page.parent_id,
  ));
}
// Whether the page or one above it is protected (whoever asks). Raw: WITH RECURSIVE.
export async function underProtection(pageId: string) {
  return !!(await one(
    `WITH RECURSIVE up(id,parent_id,protected_at,depth) AS (
       SELECT id,parent_id,protected_at,0 FROM pages WHERE id=?
       UNION ALL SELECT p.id,p.parent_id,p.protected_at,up.depth+1 FROM pages p JOIN up ON p.id=up.parent_id WHERE up.depth<64)
     SELECT 1 FROM up WHERE protected_at IS NOT NULL LIMIT 1`,
    pageId,
  ));
}
// The protected pages of a workspace (the marked ones) with their space.
export async function protectedRoots(workspaceId: string) {
  // The old row type: a protected page always has a space (setPageProtected).
  return (await orm
    .select({ id: pagesTable.id, space_id: pagesTable.space_id })
    .from(pagesTable)
    .where(and(eq(pagesTable.workspace_id, workspaceId), protectedPages()))) as { id: string; space_id: string }[];
}
// Every page of the workspace that is protected or lies below a protected
// page – whether or not the person unlocked it (search: titles only).
export async function protectedTreeIds(workspaceId: string) {
  const roots = (await protectedRoots(workspaceId)).map((r) => r.id);
  return await withDescendants(roots);
}
// The pages and every page below them.
export async function withDescendants(roots: string[]) {
  const ids = new Set(roots);
  let level = roots;
  for (let depth = 0; level.length && depth < 64; depth++) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 500) {
      const part = level.slice(i, i + 500);
      for (const r of await orm.select({ id: pagesTable.id }).from(pagesTable).where(inArray(pagesTable.parent_id, part)))
        if (!ids.has(r.id)) next.push(r.id);
    }
    for (const page of next) ids.add(page);
    level = next;
  }
  return ids;
}
// The marked pages of the workspace whose space this person has not
// unlocked in this session.
export async function lockedProtectedRoots(user: Identity, workspaceId: string) {
  const roots = await protectedRoots(workspaceId);
  if (!roots.length) return [];
  const open = new Map<string, boolean>();
  const out: string[] = [];
  for (const root of roots) {
    if (!open.has(root.space_id)) open.set(root.space_id, await spaceUnlocked(user, root.space_id));
    if (!open.get(root.space_id)) out.push(root.id);
  }
  return out;
}

// ---- Moving and copying ----

// Pages going into another space: a protected one among them needs a
// protection password there, or it would stay shut for good.
export async function requireProtectionIn(pageIds: string[], spaceId: string) {
  for (let i = 0; i < pageIds.length; i += 500) {
    const part = pageIds.slice(i, i + 500);
    if ((await orm.select({ one: sql`1` }).from(pagesTable).where(and(inArray(pagesTable.id, part), protectedPages())).limit(1)).length) {
      if (!(await spaceProtection(spaceId)))
        throw new HttpError(409, "Geschützte Seiten lassen sich nur in einen Bereich mit Schutzpasswort verschieben.");
      return;
    }
  }
}
// Pages that go into another space along with something else – a record's
// sub-pages (modules/databases/record-pages.ts), a sub-space's pages into its parent
// (modules/workspaces/subspaces.ts): a protected one among them only for a session that
// has its space unlocked (as page.move, which checks every page), and only
// where a protection password keeps it shut. Otherwise whoever manages
// the target space could set a password of their own and read it.
export async function requireProtectedMovable(user: Identity, pageIds: string[], spaceId: string) {
  let marked = false;
  for (let i = 0; i < pageIds.length; i += 500) {
    const part = pageIds.slice(i, i + 500);
    const spaces = (await orm.selectDistinct({ space_id: pagesTable.space_id }).from(pagesTable).where(and(inArray(pagesTable.id, part), protectedPages()))) as { space_id: string }[];
    for (const page of spaces) {
      marked = true;
      if (!(await spaceUnlocked(user, page.space_id))) throw new HttpError(423, user.apiScope ? PROTECTED_TOKEN : PROTECTED_LOCKED);
    }
  }
  if (marked) await requireProtectionIn(pageIds, spaceId);
}
// After copying pages (modules/documents/page-tree.ts duplicatePages; the copier has
// unlocked every source): the copies of protected pages are protected too.
// Copied into a space without a password (a duplicated space), that space
// takes the source space's password, so the copies open as the originals.
export async function keepProtection(sources: Pick<Page, "id" | "space_id" | "protected_at">[], copies: Map<string, string>, spaceId: string) {
  const marked = sources.filter((p) => p.protected_at && copies.has(p.id));
  if (!marked.length) return;
  if (!(await spaceProtection(spaceId))) {
    const from = await spaceProtection(marked[0].space_id);
    if (from)
      await orm
        .insert(spaceProtectionTable)
        .values({ space_id: spaceId, hash: from.hash, set_by: from.set_by, set_at: Date.now() })
        .onConflictDoNothing({ target: spaceProtectionTable.space_id });
  }
  for (const page of marked) await orm.update(pagesTable).set({ protected_at: nowText() }).where(eq(pagesTable.id, copies.get(page.id)!));
  // The copies' content entered the search index as plain pages.
  for (const page of marked) await markTreeDirty(copies.get(page.id)!);
}
// After a move: the search index drops (or takes back) the content of the
// moved pages when they came under protection (or left it).
export async function reindexIfShielded(pageId: string, wasShielded: boolean) {
  if (wasShielded || (await underProtection(pageId)) || (await one(`${TREE} SELECT 1 FROM pages WHERE id IN (SELECT id FROM tree) AND protected_at IS NOT NULL LIMIT 1`, pageId)))
    await markTreeDirty(pageId);
}

// ---- For the page ----

// The protected page the page lies under (or is), nearest first. Raw: WITH RECURSIVE.
export async function protectingRoot(pageId: string) {
  return await one<{ id: string; space_id: string }>(
    `WITH RECURSIVE up(id,parent_id,protected_at,space_id,depth) AS (
       SELECT id,parent_id,protected_at,space_id,0 FROM pages WHERE id=?
       UNION ALL SELECT p.id,p.parent_id,p.protected_at,p.space_id,up.depth+1 FROM pages p JOIN up ON p.id=up.parent_id WHERE up.depth<64)
     SELECT id,space_id FROM up WHERE protected_at IS NOT NULL ORDER BY depth LIMIT 1`,
    pageId,
  );
}
// What the lock screen of a protected page needs: the space, whether it
// has a password (a page marked in a space whose password went stays shut
// until one is set again), whether the person has a passkey to unlock with,
// and whether they may reset the password.
export async function protectedLockInfo(user: Identity, spaceId: string) {
  // Raw: read as a Space.
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", spaceId);
  const protection = await spaceProtection(spaceId);
  return {
    spaceId,
    spaceName: space?.name ?? "",
    password: !!protection,
    passkey: !user.apiScope && (await orm.select({ one: sql`1` }).from(passkeysTable).where(eq(passkeysTable.user_id, user.id)).limit(1)).length > 0,
    canReset: !!space && !!protection && (await mayResetProtection(user, space)),
    canManage: !!space && (await mayManageProtection(user, space)),
  };
}
// The routes below /api/pages/{id}/… (records, files, notebook, study,
// shares …): nothing of a protected page while its space is locked for
// this session – a safety net besides each route's own check.
export async function requireOpenProtected(user: Identity, pageId: string) {
  if (!z.uuid().safeParse(pageId).success || !(await anyProtected())) return;
  const root = await protectingRoot(pageId);
  if (root && !(await spaceUnlocked(user, root.space_id))) throw new HttpError(423, user.apiScope ? PROTECTED_TOKEN : PROTECTED_LOCKED);
}
// What a live stream of the page (its document, a record's, the board's
// cursors) depends on: the session's unlock of the protecting space – the
// stream closes when it ends (modules/page-locks/unlock-streams.ts). null: the page is
// not protected.
export async function streamProtection(user: Identity, pageId: string) {
  if (!(await anyProtected())) return null;
  const root = await protectingRoot(pageId);
  if (!root) return null;
  return {
    unlockKey: user.unlockKey || "",
    spaceId: root.space_id,
    until: (await unlockedUntil(user, root.space_id)) ?? 0,
    recheck: async () => await unlockedUntil(user, root.space_id),
  };
}
// Whether answers about the page must not be kept in the offline copy of
// the service worker (public/sw.js: X-Flowplan-No-Copy).
export async function noOfflineCopy(pageId: string) {
  return z.uuid().safeParse(pageId).success && (await anyProtected()) && !!(await protectingRoot(pageId));
}
// An open protected page: its space and until when it stays unlocked;
// opening it (`renew`) counts as activity.
export async function openProtection(user: Identity, page: Pick<Page, "id" | "protected_at" | "parent_id">, renew: boolean) {
  if (!page.protected_at && !page.parent_id) return null;
  const root = await protectingRoot(page.id);
  if (!root) return null;
  if (renew) await renewUnlock(user, root.space_id);
  return { spaceId: root.space_id, rootId: root.id, until: await unlockedUntil(user, root.space_id) };
}
