// Journal days beyond "one page per day" (#49): a day that is only created
// when somebody writes in it, which template a day was created from, the
// "@heute" / "@2026-10-27" links and removing empty days by hand.
//
// "Seite des Tages anlegen: beim ersten Schreiben" (journal option
// `create: "write"`): opening today shows a draft – the template and the
// tasks the last day would hand over – that is not stored. The draft has an
// id of its own (one per journal and date, the same on every device), and
// its document state is built deterministically from what it shows (Yjs
// client id and generation derived from the content, seededDayState). The
// first keystroke, ticked task, tracker value or file sends "journal.roll"
// with `write: true`: the server creates the day under the draft's id with
// exactly that state (modules/journal/journal.ts rollJournal), so what was typed in the
// draft merges like any other edit. A second device starting at the same
// moment gets the same page; if what the day starts with changed meanwhile
// (another generation), it opens the stored day instead of merging.
import { createHash } from "node:crypto";
import * as Y from "yjs";
import type { Node as PMNode } from "@tiptap/pm/model";
import { prosemirrorToYXmlFragment } from "y-prosemirror";
import { and, eq, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { all, audit, id, one, nowText } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { commentsTable } from "@/modules/platform/db-schema/comments";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { favoritesTable } from "@/modules/platform/db-schema/favorites";
import { filesTable } from "@/modules/platform/db-schema/files";
import { inlineThreadsTable } from "@/modules/platform/db-schema/inline-threads";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { publicationPagesTable } from "@/modules/platform/db-schema/publication-pages";
import { publicationsTable } from "@/modules/platform/db-schema/publications";
import { rowDocumentsTable } from "@/modules/platform/db-schema/row-documents";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { shareLinkPagesTable } from "@/modules/platform/db-schema/share-link-pages";
import { shareLinksTable } from "@/modules/platform/db-schema/share-links";
import { journalDayMetaTable } from "./db-schema/journal-day-meta";
import { journalDraftsTable } from "./db-schema/journal-drafts";
import { journalTemplatesTable } from "./db-schema/journal-templates";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole } from "@/modules/workspaces/permissions";
import { isEncryptedPage } from "@/modules/auth/e2ee-server";
import { validZone } from "@/modules/shared/date-values";
import {
  hasEntryData,
  journalSettings,
  onlyTemplate,
  readableText,
  templateNodesOf,
  templateTaskTexts,
} from "./journal-extras";
import {
  journalLocked,
  lockedPageIds,
} from "@/modules/page-locks/page-locks";
import { dayDoc, dayStart, hasOwnEntry, journalDate, journalDayTitle, openTasks, rollJournal } from "./journal";
import { automaticDayTitle } from "./journal-title";
import type { Identity, Page, PageCounts } from "@/modules/shared/types";
import { filterAsync, flatMapAsync, someAsync } from "@/modules/shared/each-async";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// ---- Drafts ----

// The id a day has before it exists; the same for everyone who opens it.
export async function ensureDraft(journalId: string, date: string) {
  await orm.insert(journalDraftsTable).values({ id: id(), journal_id: journalId, date, created_at: Date.now() }).onConflictDoNothing();
  // Drafts of days long gone are of no use any more.
  await orm.delete(journalDraftsTable).where(and(eq(journalDraftsTable.journal_id, journalId), lt(journalDraftsTable.date, shiftDay(date, -7))));
  const draft = await draftId(journalId, date);
  // Another request made the day and removed its draft in between; the raw read failed here too.
  if (!draft) throw new Error(`journal draft ${journalId}/${date} is gone`);
  return draft;
}
export async function draftId(journalId: string, date: string) {
  const [row] = await orm
    .select({ id: journalDraftsTable.id })
    .from(journalDraftsTable)
    .where(and(eq(journalDraftsTable.journal_id, journalId), eq(journalDraftsTable.date, date)))
    .limit(1);
  return row?.id || null;
}
function shiftDay(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The Yjs state of a new day, the same for the same page and content: the
// client id comes from both, the generation from the content. A draft and
// the day created from it therefore share every Yjs item.
export function seededDayState(pageId: string, doc: PMNode) {
  const hash = sha(JSON.stringify(doc.toJSON())).slice(0, 16);
  const ydoc = new Y.Doc();
  ydoc.clientID = parseInt(sha(`${pageId}:${hash}`).slice(0, 8), 16) || 1;
  prosemirrorToYXmlFragment(doc, ydoc.getXmlFragment("default"));
  return { ydoc, hash, generation: `d-${hash}` };
}

// ---- Template versions ----

// The current template, kept by its hash; "" without a template.
export async function rememberTemplate(journalId: string) {
  const html = (await journalSettings(journalId)).template;
  if (!html) return "";
  const hash = sha(html).slice(0, 16);
  await orm.insert(journalTemplatesTable).values({ journal_id: journalId, hash, html, created_at: Date.now() }).onConflictDoNothing();
  return hash;
}
export async function rememberDay(pageId: string, journalId: string, templateHash: string, baseHash: string) {
  await orm
    .insert(journalDayMetaTable)
    .values({ page_id: pageId, journal_id: journalId, template_hash: templateHash, base_hash: baseHash, created_at: Date.now() })
    .onConflictDoUpdate({
      target: journalDayMetaTable.page_id,
      set: {
        journal_id: sql`excluded.journal_id`,
        template_hash: sql`excluded.template_hash`,
        base_hash: sql`excluded.base_hash`,
        created_at: sql`excluded.created_at`,
      },
    });
}
// The template HTML a day was created from: "" for none, null when unknown
// (days from before this was recorded).
export async function dayTemplateHtml(pageId: string): Promise<string | null> {
  const [meta] = await orm
    .select({ journal_id: journalDayMetaTable.journal_id, template_hash: journalDayMetaTable.template_hash })
    .from(journalDayMetaTable)
    .where(eq(journalDayMetaTable.page_id, pageId))
    .limit(1);
  if (!meta) return null;
  if (!meta.template_hash) return "";
  const [template] = await orm
    .select({ html: journalTemplatesTable.html })
    .from(journalTemplatesTable)
    .where(and(eq(journalTemplatesTable.journal_id, meta.journal_id), eq(journalTemplatesTable.hash, meta.template_hash)))
    .limit(1);
  return template?.html ?? null;
}

// ---- The draft as a page (GET /api/pages/<draft id>) ----

export type DraftResult =
  | { existing: string }
  | { data: Record<string, unknown> };
export async function journalDraftPage(user: Identity, pageId: string, now = new Date().toISOString().slice(0, 10)): Promise<DraftResult | null> {
  const [row] = await orm
    .select({ id: journalDraftsTable.id, journal_id: journalDraftsTable.journal_id, date: journalDraftsTable.date })
    .from(journalDraftsTable)
    .where(eq(journalDraftsTable.id, pageId))
    .limit(1);
  if (!row) return null;
  // Raw SQL: the row is read as a Page (modules/shared/types), a shape the table's schema does not give.
  const journal = await one<Page>("SELECT * FROM pages WHERE id=? AND kind='journal' AND deleted_at IS NULL", row.journal_id);
  const role = journal ? (await pageRole(user, journal)) : null;
  if (!journal || !role) throw new HttpError(404, "Seite nicht gefunden.");
  const [day] = await orm
    .select({ id: pagesTable.id })
    .from(pagesTable)
    .where(and(eq(pagesTable.parent_id, journal.id), eq(pagesTable.journal_date, row.date), isNull(pagesTable.deleted_at)))
    .limit(1);
  if (day) return { existing: day.id };
  // A draft only stands in for today (as the client's clock may see it).
  if (row.date < shiftDay(now, -1) || row.date > shiftDay(now, 1))
    throw new HttpError(404, "Für diesen Tag gibt es keinen Eintrag.");
  const page: Page = {
    id: row.id,
    workspace_id: journal.workspace_id,
    space_id: journal.space_id,
    parent_id: journal.id,
    title: await journalDayTitle(journal.id, row.date),
    icon: "day",
    cover: "",
    kind: "document",
    position: -Number(row.date.replaceAll("-", "")),
    deleted_at: null,
    created_by: user.id,
    updated_at: new Date().toISOString(),
    locked: 0,
    public_token: null,
    full_width: journal.full_width || 0,
    font: journal.font || "sans",
    journal_date: row.date,
    synced: 0,
  };
  const empty = { comments: [], snapshots: [], present: [], backlinks: [], images: [], shareLinks: [] };
  if (await journalLocked(user, journal))
    return { data: { page, role, locked: { journalId: journal.id }, ...empty, html: "", state: null, generation: "1" } };
  if (await isEncryptedPage(journal)) throw new HttpError(409, "Für verschlüsselte Seiten nicht verfügbar.");
  const { before, doc } = await dayStart(journal, row.date);
  before?.ydoc.destroy();
  const seeded = seededDayState(row.id, doc);
  const state = Buffer.from(Y.encodeStateAsUpdate(seeded.ydoc)).toString("base64");
  seeded.ydoc.destroy();
  const settings = await journalSettings(journal.id);
  return {
    data: {
      page,
      role,
      ...empty,
      draft: { journalId: journal.id, date: row.date },
      journalDay: {
        journalId: journal.id,
        date: row.date,
        trackers: settings.trackers,
        options: settings.options,
        entry: { values: {}, place: "", lat: null, lon: null },
      },
      state,
      // The editor renders the state; the HTML only fills a first paint.
      html: "",
      generation: seeded.generation,
    },
  };
}
// The journal and date behind a page id: a day, or a draft of one.
export async function dayOrDraft(user: Identity, pageId: string) {
  const [page] = await orm.select({ id: pagesTable.id }).from(pagesTable).where(eq(pagesTable.id, pageId)).limit(1);
  if (page) return null;
  const [row] = await orm
    .select({ journal_id: journalDraftsTable.journal_id, date: journalDraftsTable.date })
    .from(journalDraftsTable)
    .where(eq(journalDraftsTable.id, pageId))
    .limit(1);
  if (!row) return null;
  // Raw SQL: read as a Page.
  const journal = await one<Page>("SELECT * FROM pages WHERE id=? AND deleted_at IS NULL", row.journal_id);
  if (!journal || !(await pageRole(user, journal))) return null;
  return { journal, date: row.date };
}

// ---- "@heute", "@gestern", "@2026-10-27" ----

// The journal such a link goes to: the readable, unlocked journal in the
// space of the page being written in, else the one written in last.
export async function linkJournal(user: Identity, workspaceId: string, fromPageId?: string | null) {
  // Raw SQL: the rows are read as a Page (modules/shared/types), a shape the table's schema does not give.
  const from = fromPageId ? (await one<Page>("SELECT * FROM pages WHERE id=?", fromPageId)) : undefined;
  const journals = await filterAsync(await all<Page & { last: string | null }>(
    `SELECT p.*,(SELECT MAX(journal_date) FROM pages d WHERE d.parent_id=p.id AND d.deleted_at IS NULL) last
     FROM pages p WHERE p.workspace_id=? AND p.kind='journal' AND p.deleted_at IS NULL`,
    workspaceId,
  ), async (j) => await pageRole(user, j) && !(await journalLocked(user, j)) && !(await isEncryptedPage(j)));
  if (from?.kind === "journal" && journals.some((j) => j.id === from.id)) return journals.find((j) => j.id === from.id)!;
  if (from?.journal_date && from.parent_id && journals.some((j) => j.id === from.parent_id))
    return journals.find((j) => j.id === from.parent_id)!;
  const recent = (list: typeof journals) =>
    [...list].sort((a, b) => (b.last || "").localeCompare(a.last || "") || b.updated_at.localeCompare(a.updated_at))[0];
  return (from && recent(journals.filter((j) => j.space_id === from.space_id))) || recent(journals) || null;
}
// What "@heute" and friends insert: the day's page, today's draft (a
// journal set to "beim ersten Schreiben") or nothing for a day without an
// entry. Today follows what opening the journal does: it may create the day.
export async function journalDayLink(
  user: Identity,
  workspaceId: string,
  input: { date: string; today: string; fromPageId?: string | null },
  now = new Date().toISOString().slice(0, 10),
) {
  const date = journalDate.parse(input.date);
  const today = journalDate.parse(input.today);
  const journal = await linkJournal(user, workspaceId, input.fromPageId);
  if (!journal) throw new HttpError(404, "Kein Journal gefunden.");
  // Raw SQL: read as a Page.
  const day = await one<Page>(
    "SELECT * FROM pages WHERE parent_id=? AND journal_date=? AND deleted_at IS NULL",
    journal.id,
    date,
  );
  const answer = (dayId: string, title: string, draft = false) => ({
    journalId: journal.id,
    journalTitle: journal.title,
    dayId,
    date,
    title,
    draft,
  });
  if (day && await pageRole(user, day)) return answer(day.id, day.title);
  const role = await pageRole(user, journal);
  if (date !== today || (role !== "editor" && role !== "owner"))
    throw new HttpError(404, "Für diesen Tag gibt es keinen Eintrag.");
  const rolled = await rollJournal(user, journal, today, now);
  if (rolled.draft) return answer(rolled.dayId, await journalDayTitle(journal.id, date), true);
  if (rolled.trashed) throw new HttpError(404, "Für diesen Tag gibt es keinen Eintrag.");
  const [rolledDay] = await orm.select({ title: pagesTable.title }).from(pagesTable).where(eq(pagesTable.id, rolled.dayId)).limit(1);
  return answer(rolled.dayId, String(rolledDay?.title || (await journalDayTitle(journal.id, date))));
}

// ---- Empty days: one rule (#547) ----

const like = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
type JournalSettings = Awaited<ReturnType<typeof journalSettings>>;
// A time zone a client sent, when it is one (else undefined: any zone).
export const journalZone = (value: unknown) =>
  typeof value === "string" && value.length <= 100 && validZone(value) ? value : undefined;
// Whether "An diesem Tag erledigt" lists something below the day (tasks
// ticked off and records done that day in other pages, modules/journal/journal-
// completed.ts) – the list as `user` sees it: by their choice "Nur meine" /
// "Alle" for the journal, "Nur meine" until they chose. Nothing when the
// journal switched the list off. The day in the person's time zone;
// without one, in any time zone (from 14 hours before UTC midnight to 12
// hours after the next), so it rather stays.
async function completedThatDay(user: Identity, day: Page, settings: JournalSettings, zone?: string) {
  if (!settings.options.completed) return false;
  const { completedOn, completedMineChoice } = await import("./journal-completed");
  const mine = (await completedMineChoice(user, day.parent_id!)) ?? true;
  const midnight = Date.parse(`${day.journal_date}T00:00:00Z`);
  const known = !!zone && validZone(zone);
  const list = await completedOn(user, day.workspace_id, day.journal_date!, known ? zone! : "UTC", {
    dayId: day.id,
    mine,
    limit: 1,
    ...(known ? {} : { window: { start: midnight - 14 * 3600e3, end: midnight + 36 * 3600e3 } }),
  });
  return list.items.length > 0;
}
// The one rule for an empty day (#547), for the automatic tidying
// (modules/journal/journal.ts sweepEmptyDays, when a later day begins, and once a day,
// modules/journal/journal-tidy.ts) and "Leere Tage suchen" alike, so that a day the search lists is also one the journal
// tidies away by itself. A day before `today`, as it is now: nothing beyond
// the template (the one it was created from or today's) and carried tasks,
// no open task that is not the template's own (it would get lost), no
// tracker value or place, title and icon as created (spaces and capitals
// aside), no cover, lock or publication, no files, comments, sub pages,
// favourites, sharing or links from other pages, and nothing under "An
// diesem Tag erledigt" as `user` sees it in `zone` – that list keeps a day
// only with the journal's "Tage mit erledigten Aufgaben behalten" on
// (option `keepCompleted`, off by default). A task written on the
// day that moved on to a later one leaves nothing behind there (copied on,
// its original stays, and so does the day). `settings`: the journal's,
// read once for all its days.
export async function emptyJournalDay(user: Identity, day: Page, today: string, zone?: string, settings?: JournalSettings) {
  if (!day.journal_date || !day.parent_id || day.journal_date >= today || day.deleted_at) return false;
  if (day.locked || day.public_token || day.cover || day.icon !== "day") return false;
  settings ??= await journalSettings(day.parent_id);
  if (!automaticDayTitle(day.title, day.journal_date, settings.options.dayTitleCustom)) return false;
  if (await hasEntryData(day.id)) return false;
  const used = async (table: PgTable, where: SQL | undefined) => !!(await orm.select({ one: sql`1` }).from(table).where(where).limit(1)).length;
  if (
    await used(pagesTable, eq(pagesTable.parent_id, day.id)) ||
    await used(commentsTable, eq(commentsTable.page_id, day.id)) ||
    await used(inlineThreadsTable, eq(inlineThreadsTable.page_id, day.id)) ||
    await used(filesTable, eq(filesTable.page_id, day.id)) ||
    await used(favoritesTable, eq(favoritesTable.page_id, day.id)) ||
    await used(shareLinksTable, eq(shareLinksTable.root_id, day.id)) ||
    await used(shareLinkPagesTable, eq(shareLinkPagesTable.page_id, day.id)) ||
    await used(publicationsTable, eq(publicationsTable.page_id, day.id)) ||
    await used(publicationPagesTable, eq(publicationPagesTable.page_id, day.id))
  )
    return false;
  // Linked from anywhere in the workspace (whatever the person may read).
  // LIKE with ESCAPE: SQLite has no escape character of its own.
  const needle = like(`#page=${day.id}`);
  const linked = await orm
    .select({ one: sql`1` })
    .from(documentsTable)
    .innerJoin(pagesTable, eq(pagesTable.id, documentsTable.page_id))
    .where(and(eq(pagesTable.workspace_id, day.workspace_id), ne(pagesTable.id, day.id), sql`${documentsTable.html} like ${needle} escape '\\'`))
    .limit(1);
  if (linked.length) return false;
  const inRecord = await orm
    .select({ one: sql`1` })
    .from(rowsTable)
    .innerJoin(pagesTable, eq(pagesTable.id, rowsTable.page_id))
    .leftJoin(rowDocumentsTable, eq(rowDocumentsTable.row_id, rowsTable.id))
    .where(
      and(
        eq(pagesTable.workspace_id, day.workspace_id),
        sql`(coalesce(${rowDocumentsTable.html}, '') like ${needle} escape '\\' or coalesce(${rowsTable.content}, '') like ${needle} escape '\\' or ${rowsTable.cells} like ${like(day.id)} escape '\\')`,
      ),
    )
    .limit(1);
  if (inRecord.length) return false;
  const doc = await dayDoc(day.id);
  const created = await dayTemplateHtml(day.id);
  const templates = [templateNodesOf(settings.template), ...(created ? [templateNodesOf(created)] : [])];
  // Open tasks that are not the template's own would get lost.
  const daily = new Set((await flatMapAsync(templates, async (nodes) => [...await templateTaskTexts(day.parent_id!, nodes)])).map(readableText));
  if (openTasks(doc).some((task) => !daily.has(readableText(task.textContent)))) return false;
  const own = hasOwnEntry(doc, day.journal_date) && !(await someAsync(templates, async (nodes) => await onlyTemplate(day.parent_id!, doc, day.journal_date!, nodes)));
  return !own && !(settings.options.keepCompleted && await completedThatDay(user, day, settings, zone));
}
// "Leere Tage suchen": the journal's empty days (emptyJournalDay), with "An
// diesem Tag erledigt" as `user` sees it in `zone`.
export async function emptyJournalDays(user: Identity, journal: Page, today: string, zone?: string) {
  if (journal.kind !== "journal") throw new HttpError(400, "Diese Seite ist kein Journal.");
  journalDate.parse(today);
  const settings = await journalSettings(journal.id);
  // Raw SQL: the rows are read as a Page (modules/shared/types), a shape the table's schema does not give.
  return (await filterAsync(await all<Page>(
    "SELECT * FROM pages WHERE parent_id=? AND journal_date IS NOT NULL AND deleted_at IS NULL ORDER BY journal_date DESC",
    journal.id,
  ), async (day) => await emptyJournalDay(user, day, today, zone, settings)))
    .map((day) => ({ id: day.id, date: day.journal_date!, title: day.title }));
}
// Moves the chosen days to the trash – only those still empty – from the
// preview a person confirmed.
export async function removeEmptyJournalDays(user: Identity, journal: Page, ids: string[], today: string, zone?: string) {
  const wanted = new Set(ids);
  const removed = (await emptyJournalDays(user, journal, today, zone)).filter((day) => wanted.has(day.id));
  for (const day of removed) {
    await orm.update(pagesTable).set({ deleted_at: nowText(), public_token: null }).where(eq(pagesTable.id, day.id));
  }
  if (removed.length) await audit(user.id, "journal.removeEmpty", journal.id, String(removed.length));
  return { removed: removed.length, ids: removed.map((day) => day.id) };
}

// ---- Counting ----

// Pages and journal days apart, of the pages a person sees (bootstrap);
// days behind a PIN that was not entered stay out of the count.
export async function pageCounts(user: Identity, workspaceId: string, pages: Page[]): Promise<PageCounts> {
  const locked = await lockedPageIds(user, workspaceId);
  const counts: PageCounts = { pages: 0, days: 0, spaces: {} };
  for (const page of pages) {
    if (page.deleted_at || page.synced) continue;
    const day = !!page.journal_date;
    if (day && locked.has(page.id)) continue;
    const space = (counts.spaces[page.space_id] ||= { pages: 0, days: 0 });
    if (day) {
      counts.days++;
      space.days++;
    } else {
      counts.pages++;
      space.pages++;
    }
  }
  return counts;
}
