// What the AI may read: the one place that decides whether content goes
// into a prompt. Every AI feature checks with aiMayRead / aiFilter /
// requireAiRead before it puts a page, a record or a search result into a
// prompt – also for the text a person selected in the editor.
//
// A page (and every record of a database page) is readable for the AI when
//   1. the person may read it (page permissions, record access),
//   2. it is not in the trash (nor any page above it, nor its space),
//   3. it is not inside a journal protected with a PIN or below a protected
//      page (#950) – even while unlocked,
//      nor in an end-to-end encrypted space (modules/auth/e2ee-server.ts),
//   4. no manager marked it, a page above it or its space "Für KI gesperrt"
//      (ai_blocks) – this beats every personal rule,
//   5. the person's own rules allow it: the closest rule wins
//      (page → parent pages → space → workspace), an exclusion beats an
//      inclusion on the same level; without a rule, scope "all" allows and
//      scope "selected" excludes.
// For Apple's on-device model in the apps (modules/ai/device.ts) the same
// rules apply but 3. only in part: end-to-end encrypted spaces are open to
// it – the decrypted text never leaves the device.
import { withSubspaces } from "@/modules/workspaces/subspaces";
import { z } from "zod";
import { HttpError } from "@/modules/platform/http-error";
import { and, asc, count, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { audit, lockFor, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { aiAccessRulesTable } from "@/modules/platform/db-schema/ai-access-rules";
import { aiBlocksTable } from "@/modules/platform/db-schema/ai-blocks";
import { journalSettingsTable } from "@/modules/platform/db-schema/journal-settings";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { workspacesTable } from "@/modules/platform/db-schema/workspaces";
import { memberRole, pageRole, requirePage, spaceRole } from "@/modules/workspaces/permissions";
import { canSharePage } from "@/modules/workspaces/page-share";
import { rowRoleResolver } from "@/modules/record-access/row-access";
import { canManageSpace } from "@/modules/workspaces/workspace-lifecycle";
import type { Identity, Page, Space } from "@/modules/shared/types";
import { assertSettingsCaller, userAiSettings } from "./settings";
import { filterAsync, mapAsync } from "@/modules/shared/each-async";

export type AiTarget = { pageId: string; rowId?: string | null };
type PageLite = { id: string; workspace_id: string; space_id: string; parent_id: string | null; deleted_at: string | null; kind: string };
const p = pagesTable;
const PAGE_LITE = { id: p.id, workspace_id: p.workspace_id, space_id: p.space_id, parent_id: p.parent_id, deleted_at: p.deleted_at, kind: p.kind };
const ar = aiAccessRulesTable;

export const AI_BLOCKED_MESSAGE = "Diese Seite ist für die KI gesperrt.";

// Everything needed to judge many pages of one person at once.
class AccessContext {
  private pages = new Map<string, PageLite | null>();
  private workspaces = new Map<string, { spaces: Map<string, { deleted: boolean; encrypted: boolean }>; pinned: Set<string> }>();
  private roles = new Map<string, boolean>();
  private constructor(
    private user: Identity,
    // On-device AI: end-to-end encrypted spaces are readable.
    private device: boolean,
    private rules: Map<string, "include" | "exclude">,
    // Every block by its target, whatever workspace the row names: a block
    // follows a page that moves to another workspace.
    private blocks: Awaited<ReturnType<typeof allAiBlocks>>,
    private scope: "all" | "selected",
  ) {}
  // Read from the database once (a constructor cannot await).
  static async create(user: Identity, device = false) {
    const rules = new Map(
      (await orm.select({ target_id: ar.target_id, mode: ar.mode }).from(ar).where(eq(ar.user_id, user.id))).map((r) => [r.target_id, r.mode as "include" | "exclude"]),
    );
    return new AccessContext(user, device, rules, await allAiBlocks(), (await userAiSettings(user.id)).scope);
  }
  // `known`: the workspace's stored pages the caller has already (the
  // bootstrap's, without synced blocks – those are read when asked for).
  private async workspace(id: string, known?: readonly PageLite[]) {
    let entry = this.workspaces.get(id);
    if (entry) return entry;
    for (const page of known ?? ((await orm.select(PAGE_LITE).from(p).where(eq(p.workspace_id, id))) as PageLite[])) this.pages.set(page.id, page);
    entry = {
      spaces: new Map(
        (await orm.select({ id: spacesTable.id, deleted_at: spacesTable.deleted_at, encrypted: spacesTable.encrypted }).from(spacesTable).where(eq(spacesTable.workspace_id, id))).map((s) => [
          s.id,
          { deleted: !!s.deleted_at, encrypted: !!s.encrypted },
        ]),
      ),
      // Journals with a PIN and protected pages (#950): never for the AI,
      // not even while unlocked.
      pinned: new Set([
        ...(await orm
          .select({ page_id: journalSettingsTable.page_id })
          .from(journalSettingsTable)
          .innerJoin(p, eq(p.id, journalSettingsTable.page_id))
          .where(and(eq(p.workspace_id, id), isNotNull(journalSettingsTable.lock_hash)))).map((r) => r.page_id),
        ...(await orm.select({ id: p.id }).from(p).where(and(eq(p.workspace_id, id), isNotNull(p.protected_at)))).map((r) => r.id),
      ]),
    };
    this.workspaces.set(id, entry);
    return entry;
  }
  async page(id: string): Promise<PageLite | null> {
    if (!this.pages.has(id)) {
      const [page] = (await orm.select(PAGE_LITE).from(p).where(eq(p.id, id)).limit(1)) as PageLite[];
      if (page) await this.workspace(page.workspace_id);
      if (!this.pages.has(id)) this.pages.set(id, page || null);
    }
    return this.pages.get(id) || null;
  }
  private async visible(page: PageLite) {
    let known = this.roles.get(page.id);
    if (known === undefined) {
      // Raw: the whole page row, read as a Page for pageRole().
      const full = await one<Page>("SELECT * FROM pages WHERE id=?", page.id);
      known = !!full && !!(await pageRole(this.user, full));
      this.roles.set(page.id, known);
    }
    return known;
  }
  markVisible(ids: Iterable<string>) {
    for (const id of ids) this.roles.set(id, true);
  }
  async knownPages(workspaceId: string, pages: readonly PageLite[]) {
    await this.workspace(workspaceId, pages);
  }
  // Why a page is not readable for the AI, or null when it is.
  async pageVerdict(id: string): Promise<"missing" | "hidden" | "trash" | "pin" | "blocked" | "excluded" | null> {
    const page = await this.page(id);
    if (!page) return "missing";
    const ws = await this.workspace(page.workspace_id);
    const space = ws.spaces.get(page.space_id);
    if (page.deleted_at || !space || space.deleted) return "trash";
    if (!(await this.visible(page))) return "hidden";
    // End-to-end encrypted: the server has no plaintext to give the AI.
    if (space.encrypted && !this.device) return "blocked";
    if (this.blocks.has(page.space_id)) return "blocked";
    // The page and everything above it.
    const chain: PageLite[] = [];
    const seen = new Set<string>();
    for (let current: PageLite | null = page; current; current = current.parent_id ? (await this.page(current.parent_id)) : null) {
      if (seen.has(current.id) || chain.length > 256) return "hidden";
      seen.add(current.id);
      chain.push(current);
    }
    for (const p of chain) {
      if (p.deleted_at) return "trash";
      if (ws.pinned.has(p.id)) return "pin";
      if (this.blocks.has(p.id)) return "blocked";
    }
    for (const level of [...chain.map((p) => p.id), page.space_id, page.workspace_id]) {
      const rule = this.rules.get(level);
      if (rule) return rule === "exclude" ? "excluded" : null;
    }
    return this.scope === "all" ? null : "excluded";
  }
  // A space as a place to create in (plans, #462): not in the trash, not
  // end-to-end encrypted, not closed to the AI, not excluded by the
  // person's rules (the space's or the workspace's).
  async spaceVerdict(spaceId: string, workspaceId: string): Promise<"trash" | "blocked" | "excluded" | null> {
    const space = (await this.workspace(workspaceId)).spaces.get(spaceId);
    if (!space || space.deleted) return "trash";
    if ((space.encrypted && !this.device) || this.blocks.has(spaceId)) return "blocked";
    for (const level of [spaceId, workspaceId]) {
      const rule = this.rules.get(level);
      if (rule) return rule === "exclude" ? "excluded" : null;
    }
    return this.scope === "all" ? null : "excluded";
  }
  // Records: the database page must be readable, and the record visible.
  async rowsReadable(pageId: string, rowIds: string[]): Promise<Set<string>> {
    if ((await this.pageVerdict(pageId)) !== null) return new Set();
    // Raw: the whole page row, read as a Page for rowRoleResolver().
    const page = await one<Page>("SELECT * FROM pages WHERE id=?", pageId);
    if (!page || page.kind !== "database") return new Set();
    const resolve = await rowRoleResolver(this.user, page);
    const ok = new Set<string>();
    for (let i = 0; i < rowIds.length; i += 500) {
      const chunk = rowIds.slice(i, i + 500);
      for (const row of await orm
        .select({ id: rowsTable.id, access: rowsTable.access, created_by: rowsTable.created_by })
        .from(rowsTable)
        .where(and(eq(rowsTable.page_id, pageId), inArray(rowsTable.id, chunk))))
        if (resolve(row as never)) ok.add(row.id);
    }
    return ok;
  }
}

// Whether the AI may read this page (or this record of it) for this person.
export async function aiMayRead(user: Identity, pageId: string, rowId?: string | null): Promise<boolean> {
  return (await aiFilter(user, [{ pageId, rowId }])).length === 1;
}

// The items the AI may read, in their order (many pages and records at once).
export async function aiFilter<T extends AiTarget>(user: Identity, items: T[]): Promise<T[]> {
  if (!items.length) return [];
  const context = await AccessContext.create(user);
  const rowsByPage = new Map<string, string[]>();
  for (const item of items) if (item.rowId) rowsByPage.set(item.pageId, [...(rowsByPage.get(item.pageId) || []), item.rowId]);
  const readableRows = new Map<string, Set<string>>();
  for (const [pageId, rowIds] of rowsByPage) readableRows.set(pageId, await context.rowsReadable(pageId, [...new Set(rowIds)]));
  const pageOk = new Map<string, boolean>();
  return await filterAsync(items, async (item) => {
    if (item.rowId) return !!readableRows.get(item.pageId)?.has(item.rowId);
    if (!pageOk.has(item.pageId)) pageOk.set(item.pageId, (await context.pageVerdict(item.pageId)) === null);
    return pageOk.get(item.pageId)!;
  });
}

// Page ids the AI may read.
export async function aiReadablePages(user: Identity, pageIds: string[]): Promise<Set<string>> {
  return new Set((await aiFilter(user, pageIds.map((pageId) => ({ pageId })))).map((i) => i.pageId));
}

// Whether the AI may create content in this space for this person.
export async function aiSpaceOpen(user: Identity, spaceId: string, workspaceId: string): Promise<boolean> {
  return (await (await AccessContext.create(user)).spaceVerdict(spaceId, workspaceId)) === null;
}

// For features: refuse before anything of the page reaches a prompt.
export async function requireAiRead(user: Identity, pageId: string, rowId?: string | null) {
  if (!(await aiMayRead(user, pageId, rowId))) throw new HttpError(403, AI_BLOCKED_MESSAGE);
}

// Pages of a workspace the person sees but the AI may not read (bootstrap:
// the interface shows "KI hat keinen Zugriff" and disables AI buttons).
// `stored`: the stored pages of the workspace (synced blocks may be left
// out), when the caller has them already.
export async function aiExcludedPages(user: Identity, visiblePages: { id: string }[], stored?: { workspaceId: string; pages: readonly PageLite[] }): Promise<string[]> {
  if (!visiblePages.length) return [];
  const context = await AccessContext.create(user);
  if (stored) await context.knownPages(stored.workspaceId, stored.pages);
  context.markVisible(visiblePages.map((p) => p.id));
  return (await filterAsync(visiblePages, async (p) => (await context.pageVerdict(p.id)) !== null)).map((p) => p.id);
}

// The same for the on-device model: only what is closed to it as well
// (encrypted spaces are not). Checks only the given pages again – those the
// server's AI may not read (device ⊆ server).
export async function aiDeviceExcludedPages(user: Identity, serverExcluded: string[]): Promise<string[]> {
  if (!serverExcluded.length) return [];
  const context = await AccessContext.create(user, true);
  context.markVisible(serverExcluded);
  return await filterAsync(serverExcluded, async (id) => (await context.pageVerdict(id)) !== null);
}

// Why the AI cannot read a page – for a hint in the interface.
export async function aiPageAccess(user: Identity, pageId: string, rowId?: string | null) {
  await requirePage(user, pageId);
  const verdict = await (await AccessContext.create(user)).pageVerdict(pageId);
  if (verdict) return { readable: false, reason: verdict };
  if (rowId && !(await aiMayRead(user, pageId, rowId))) return { readable: false, reason: "hidden" as const };
  return { readable: true, reason: null };
}

// ---- The person's rules ----

const MAX_RULES = 500;
const ruleInput = z.object({ targetId: z.string().min(1).max(100), mode: z.enum(["include", "exclude"]).nullable() });
export async function setAiRule(user: Identity, raw: unknown) {
  assertSettingsCaller(user);
  const b = ruleInput.parse(raw);
  if (b.mode === null) {
    await orm.delete(ar).where(and(eq(ar.user_id, user.id), eq(ar.target_id, b.targetId)));
    return { rules: await aiRules(user) };
  }
  let kind: "workspace" | "space" | "page", workspaceId: string;
  // Raw: the whole space row, read as a Space for spaceRole().
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", b.targetId);
  if ((await orm.select({ one: sql`1` }).from(workspacesTable).where(eq(workspacesTable.id, b.targetId)).limit(1)).length) {
    if (!(await memberRole(user, b.targetId))) throw new HttpError(403, "Keine Berechtigung für diesen Arbeitsbereich.");
    kind = "workspace";
    workspaceId = b.targetId;
  } else if (space) {
    // Only spaces the person can open; others (private ones) do not exist
    // for them – not even by name in the answer.
    if (space.deleted_at || !(await spaceRole(user, space))) throw new HttpError(404, "Bereich nicht gefunden.");
    kind = "space";
    workspaceId = space.workspace_id;
  } else {
    const page = await requirePage(user, b.targetId);
    kind = "page";
    workspaceId = page.workspace_id;
  }
  // In the command's transaction: a person's rules are counted one at a time.
  await lockFor(`ai-access-rules:${user.id}`);
  const rules = Number((await orm.select({ n: count() }).from(ar).where(eq(ar.user_id, user.id)))[0]?.n || 0);
  if (rules >= MAX_RULES && !(await orm.select({ one: sql`1` }).from(ar).where(and(eq(ar.user_id, user.id), eq(ar.target_id, b.targetId))).limit(1)).length)
    throw new HttpError(400, "Höchstens 500 Regeln für den KI-Zugriff.");
  await orm
    .insert(ar)
    .values({ user_id: user.id, target_id: b.targetId, kind, workspace_id: workspaceId, mode: b.mode })
    .onConflictDoUpdate({ target: [ar.user_id, ar.target_id], set: { mode: sql`excluded.mode` } });
  return { rules: await aiRules(user) };
}

// The person's rules with names, for the settings – a name only where the
// person can still open the target (left a private space: no name).
async function ruleTitle(user: Identity, kind: "workspace" | "space" | "page", targetId: string) {
  if (kind === "workspace") {
    if (!(await memberRole(user, targetId))) return "";
    return (await orm.select({ name: workspacesTable.name }).from(workspacesTable).where(eq(workspacesTable.id, targetId)).limit(1))[0]?.name || "";
  }
  // Raw: whole space and page rows, read as a Space and a Page for
  // spaceRole() and pageRole().
  if (kind === "space") {
    const space = await one<Space>("SELECT * FROM spaces WHERE id=?", targetId);
    return space && await spaceRole(user, space) ? space.name : "";
  }
  const page = await one<Page>("SELECT * FROM pages WHERE id=?", targetId);
  return page && await pageRole(user, page) ? page.title : "";
}
export async function aiRules(user: Identity, workspaceId?: string) {
  const rows = (await orm
    .select({ target_id: ar.target_id, kind: ar.kind, workspace_id: ar.workspace_id, mode: ar.mode })
    .from(ar)
    .where(and(eq(ar.user_id, user.id), workspaceId ? eq(ar.workspace_id, workspaceId) : undefined))
    .orderBy(asc(ar.kind), asc(ar.target_id))) as { target_id: string; kind: "workspace" | "space" | "page"; workspace_id: string; mode: "include" | "exclude" }[];
  return await mapAsync(rows, async (r) => ({
    targetId: r.target_id,
    kind: r.kind,
    workspaceId: r.workspace_id,
    mode: r.mode,
    title: await ruleTitle(user, r.kind, r.target_id),
  }));
}

// ---- "Für KI gesperrt" (managers of a page or space, for everyone) ----

const blockInput = z.object({ targetId: z.uuid(), kind: z.enum(["page", "space"]), blocked: z.boolean() });
async function managedTarget(user: Identity, targetId: string, kind: "page" | "space") {
  if (kind === "space") {
    // Raw: the whole space row, read as a Space for canManageSpace().
    const space = await one<Space>("SELECT * FROM spaces WHERE id=?", targetId);
    if (!space || !(await memberRole(user, space.workspace_id))) throw new HttpError(404, "Bereich nicht gefunden.");
    return { workspaceId: space.workspace_id, spaceId: space.id, canManage: !user.apiScope && await canManageSpace(user, space), page: null as Page | null };
  }
  const page = await requirePage(user, targetId);
  return { workspaceId: page.workspace_id, spaceId: page.space_id, canManage: await canSharePage(user, page), page };
}
export async function setAiBlock(user: Identity, raw: unknown) {
  assertSettingsCaller(user);
  const b = blockInput.parse(raw);
  const target = await managedTarget(user, b.targetId, b.kind);
  if (!target.canManage)
    throw new HttpError(403, "Nur Eigentümer des Arbeitsbereichs oder des Bereichs dürfen das ändern.");
  if (b.blocked)
    await orm
      .insert(aiBlocksTable)
      .values({ target_id: b.targetId, kind: b.kind, workspace_id: target.workspaceId, created_by: user.id, created_at: Date.now() })
      .onConflictDoNothing({ target: aiBlocksTable.target_id });
  else await orm.delete(aiBlocksTable).where(eq(aiBlocksTable.target_id, b.targetId));
  await audit(user.id, b.blocked ? "ai.block" : "ai.unblock", b.targetId, b.kind);
  return await aiBlockInfo(user, b.targetId, b.kind);
}
// The targets of every block (a small table; by target, not by workspace).
// A blocked space blocks its sub-spaces too (#818).
const allAiBlocks = async () => await withSubspaces(new Set((await orm.select({ target_id: aiBlocksTable.target_id }).from(aiBlocksTable)).map((r) => r.target_id)));
// Whether a page or space is closed to the AI, and by what.
export async function aiBlockInfo(user: Identity, targetId: string, kind: "page" | "space") {
  const target = await managedTarget(user, targetId, kind);
  const blocks = await allAiBlocks();
  let inherited: "space" | "page" | null = null;
  if (kind === "page") {
    if (blocks.has(target.spaceId)) inherited = "space";
    else {
      const seen = new Set<string>();
      // Raw: the whole page row (target.page is a Page).
      for (let p = target.page; p?.parent_id && !seen.has(p.id); p = await one<Page>("SELECT * FROM pages WHERE id=?", p.parent_id) || null) {
        seen.add(p.id);
        if (blocks.has(p.parent_id)) {
          inherited = "page";
          break;
        }
      }
    }
  }
  return { blocked: blocks.has(targetId), inherited, canManage: target.canManage };
}
