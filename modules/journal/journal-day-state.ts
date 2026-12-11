import { createHash } from "node:crypto";
import * as Y from "yjs";
import type { Node as PMNode } from "@tiptap/pm/model";
import { prosemirrorToYXmlFragment } from "y-prosemirror";
import { and, eq, lt, sql } from "drizzle-orm";
import { id, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { journalDayMetaTable } from "./db-schema/journal-day-meta";
import { journalDraftsTable } from "./db-schema/journal-drafts";
import { journalTemplatesTable } from "./db-schema/journal-templates";
import { pageRole } from "@/modules/workspaces/permissions";
import { journalSettings } from "./journal-settings";
import type { Identity, Page } from "@/modules/shared/types";
import { shiftDate } from "@/modules/shared/journal-nav";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// The id a day has before it exists; the same for everyone who opens it.
export async function ensureDraft(journalId: string, date: string) {
  await orm.insert(journalDraftsTable).values({ id: id(), journal_id: journalId, date, created_at: Date.now() }).onConflictDoNothing();
  // Drafts of days long gone are of no use any more.
  await orm.delete(journalDraftsTable).where(and(eq(journalDraftsTable.journal_id, journalId), lt(journalDraftsTable.date, shiftDate(date, -7))));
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
