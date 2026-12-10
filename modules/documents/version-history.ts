import { rowRoleResolver } from "@/modules/record-access/row-access";
import { hiddenFieldsFor, stripCells } from "@/modules/record-access/field-access";
import { and, asc, eq } from "drizzle-orm";
import { run, transaction, nowText, daysAgoText } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { rowSnapshotsTable } from "@/modules/platform/db-schema/row-snapshots";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { snapshotsTable } from "@/modules/platform/db-schema/snapshots";
import { instanceSettings } from "@/modules/instance/instance-settings";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import { requireUnlocked } from "@/modules/page-locks/page-locks";
import { ensureRowDocument } from "@/modules/document-model/row-document";
import { requireRow } from "@/modules/record-access/require-row";
import { expireTrash } from "./trash";
import { expireTemplateDrafts } from "@/modules/templates/template-drafts";
import { pruneNotifications } from "@/modules/notifications/notification-retention";
import { pruneSearchVisits } from "@/modules/document-model/search-visits";
import {
  compareDocuments,
  htmlBlocks,
  type BlockChange,
  type DiffLimit,
} from "@/modules/document-model/text-diff";
import { cellText } from "@/modules/shared/cell-text";
import type { Field, Identity } from "@/modules/shared/types";
import { leaderDuty } from "@/modules/platform/cluster/leader";
import { workersPaused } from "@/modules/instance/instance-read-only";
import { versionHtml, type StoredVersionContent } from "@/modules/document-model/version-payload";

// Text blocks of stored document HTML, one entry per paragraph-like element.
export const htmlParagraphs = (html: string) =>
  htmlBlocks(html).map((block) => block.text);

// The comparison of two document versions, block by block with word-level
// changes and the number of words that came and went. `changes` is null
// when the documents are too large (`limit` "size") or differ in too many
// places ("edits") to compare.
export type DocumentChanges = {
  kind: "document";
  changes: BlockChange[] | null;
  words: { added: number; removed: number } | null;
  limit?: DiffLimit;
};
function documentChanges(before: string, after: string): DocumentChanges {
  const result = compareDocuments(before, after);
  return typeof result === "string"
    ? { kind: "document", changes: null, words: null, limit: result }
    : { kind: "document", changes: result.changes, words: result.words };
}

type DatabaseState = {
  database: { fields: Field[] };
  rows: { id: string; cells: Record<string, unknown> }[];
};
export type DatabaseChanges = {
  fields: { added: string[]; removed: string[]; renamed: string[] };
  rows: {
    added: string[];
    removed: string[];
    changed: { title: string; fields: string[] }[];
  };
};
function databaseChanges(before: DatabaseState, after: DatabaseState) {
  const oldFields = new Map(before.database.fields.map((f) => [f.id, f]));
  const newFields = new Map(after.database.fields.map((f) => [f.id, f]));
  const title = (row: { cells: Record<string, unknown> }) =>
    cellText(row.cells[after.database.fields[0]?.id || "title"]) ||
    cellText(row.cells[before.database.fields[0]?.id || "title"]) ||
    "Ohne Titel";
  const oldRows = new Map(before.rows.map((r) => [r.id, r]));
  const newRows = new Map(after.rows.map((r) => [r.id, r]));
  const changes: DatabaseChanges = {
    fields: {
      added: after.database.fields
        .filter((f) => !oldFields.has(f.id))
        .map((f) => f.name),
      removed: before.database.fields
        .filter((f) => !newFields.has(f.id))
        .map((f) => f.name),
      renamed: after.database.fields
        .filter(
          (f) => oldFields.has(f.id) && oldFields.get(f.id)!.name !== f.name,
        )
        .map((f) => `${oldFields.get(f.id)!.name} → ${f.name}`),
    },
    rows: {
      added: after.rows.filter((r) => !oldRows.has(r.id)).map(title),
      removed: before.rows.filter((r) => !newRows.has(r.id)).map(title),
      changed: [],
    },
  };
  for (const row of after.rows) {
    const old = oldRows.get(row.id);
    if (!old) continue;
    const fields = after.database.fields
      .filter(
        (f) =>
          JSON.stringify(old.cells[f.id] ?? null) !==
          JSON.stringify(row.cells[f.id] ?? null),
      )
      .map((f) => f.name);
    if (fields.length) changes.rows.changed.push({ title: title(row), fields });
  }
  return changes;
}

// Changes from a saved version to the current state of the page, or to
// another saved version (`against`).
export async function snapshotChanges(
  user: Identity,
  pageId: string,
  snapshotId: string,
  against?: string,
): Promise<DocumentChanges | { kind: "database"; changes: DatabaseChanges }> {
  const page = await requirePage(user, pageId);
  await requireUnlocked(user, page);
  const load = async (sid: string) => {
    const [found]: StoredVersionContent[] = await orm
      .select({ html: snapshotsTable.html, html_gzip: snapshotsTable.html_gzip })
      .from(snapshotsTable)
      .where(and(eq(snapshotsTable.id, sid), eq(snapshotsTable.page_id, page.id)))
      .limit(1);
    if (!found) throw new HttpError(404, "Version nicht gefunden.");
    return versionHtml(found);
  };
  const before = await load(snapshotId);
  if (page.kind === "database") {
    // Records hidden by their permissions stay out of the comparison.
    const visible = await rowRoleResolver(user, page);
    // Properties hidden from this person (now or in that version) as well.
    const hiddenNow = await hiddenFieldsFor(user, page);
    const withoutHidden = async (state: DatabaseState): Promise<DatabaseState> => {
      const hidden = new Set([...hiddenNow, ...await hiddenFieldsFor(user, page, state.database.fields)]);
      return hidden.size
        ? {
            database: { ...state.database, fields: state.database.fields.filter((f) => !hidden.has(f.id)) },
            rows: state.rows.map((r) => ({ ...r, cells: stripCells(r.cells, hidden) })),
          }
        : state;
    };
    const parse = async (html: string): Promise<DatabaseState> => {
      const parsed = JSON.parse(html || "{}") as Partial<DatabaseState>;
      return await withoutHidden({
        database: parsed.database || { fields: [] },
        rows: (parsed.rows || []).filter((r) => visible(r)),
      });
    };
    const current = async (): Promise<DatabaseState> => ({
      database: {
        fields: JSON.parse(
          (await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, page.id)).limit(1))[0]!.fields,
        ),
      },
      rows: (await orm
        .select({ id: rowsTable.id, cells: rowsTable.cells, access: rowsTable.access, created_by: rowsTable.created_by })
        .from(rowsTable)
        .where(eq(rowsTable.page_id, page.id))
        .orderBy(asc(rowsTable.position)))
        .filter((r) => visible(r))
        .map((r) => ({ id: r.id, cells: JSON.parse(r.cells) })),
    });
    return {
      kind: "database",
      changes: databaseChanges(
        await parse(before),
        against ? (await parse(await load(against))) : (await withoutHidden(await current())),
      ),
    };
  }
  const after = against
    ? (await load(against))
    : (await orm.select({ html: documentsTable.html }).from(documentsTable).where(eq(documentsTable.page_id, page.id)).limit(1))[0]?.html || "";
  return documentChanges(before, after);
}
// Same comparison for record documents.
export async function rowSnapshotChanges(
  user: Identity,
  pageId: string,
  rowId: string,
  snapshotId: string,
  against?: string,
): Promise<DocumentChanges> {
  const { row } = await requireRow(user, pageId, rowId);
  const load = async (sid: string) => {
    const [found] = await orm
      .select({ html: rowSnapshotsTable.html })
      .from(rowSnapshotsTable)
      .where(and(eq(rowSnapshotsTable.id, sid), eq(rowSnapshotsTable.row_id, row.id)))
      .limit(1);
    if (!found) throw new HttpError(404, "Version nicht gefunden.");
    return found.html;
  };
  const after = against ? (await load(against)) : (await ensureRowDocument(row)).html;
  return documentChanges(await load(snapshotId), after);
}

// Retention: manual versions stay. Automatic versions are thinned to one per
// page and day after a week and removed after the retention period
// (FLOWPLAN_SNAPSHOT_RETENTION_DAYS, default 180, 0 keeps everything).
export async function retentionDays() {
  const stored = (await instanceSettings()).retentionDays;
  if (stored !== null) return stored;
  const raw = process.env.FLOWPLAN_SNAPSHOT_RETENTION_DAYS;
  const value = raw === undefined || raw === "" ? 180 : Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 180;
}
export async function pruneSnapshots(days?: number) {
  if (days === undefined) days = await retentionDays();
  let removed = 0;
  // Raw: the same statements on two tables, named at run time.
  await transaction(async () => {
    for (const [table, owner] of [
      ["snapshots", "page_id"],
      ["row_snapshots", "row_id"],
    ] as const) {
      removed += Number(
        (await run(
          `DELETE FROM ${table} WHERE kind='auto' AND created_at<? AND seq NOT IN (
             SELECT max(seq) FROM ${table} WHERE kind='auto' AND created_at<?
             GROUP BY ${owner}, substr(created_at,1,10))`, nowText(Date.now() - 604_800_000), nowText(Date.now() - 604_800_000),
        )).changes,
      );
      if (days > 0)
        removed += Number(
          (await run(
            `DELETE FROM ${table} WHERE kind='auto' AND created_at<?`,
            daysAgoText(days),
          )).changes,
        );
    }
  });
  return removed;
}
const runtime = globalThis as typeof globalThis & {
  flowplanRetentionTimer?: ReturnType<typeof setInterval>;
};
export async function startRetentionWorker() {
  if (runtime.flowplanRetentionTimer) return;
  const tick = () => leaderDuty("retention", async () => {
    // Cluster mode: the leader only (modules/platform/cluster/leader.ts).
    if (await workersPaused()) return;
    try {
      await pruneSnapshots();
      // Pages, spaces, records and templates after the trash period (#123).
      await expireTrash();
      // Drafts of template contents left alone (#461, modules/templates/template-drafts.ts).
      await expireTemplateDrafts();
      // Old notifications (modules/notifications/notification-retention.ts).
      await pruneNotifications();
      // The quick search's visit history (#243).
      await pruneSearchVisits();
      // Chat messages past their workspace's retention (#951, modules/chat/chat.ts).
      await (await import("@/modules/chat/chat")).pruneChatMessages();
      // Call recordings past the instance's retention (#954).
      await (await import("@/modules/calls/recording")).pruneCallRecordings();
    } catch (error) {
      console.error("Snapshot retention failed", error);
    }
  });
  runtime.flowplanRetentionTimer = setInterval(tick, 6 * 3600 * 1000);
  runtime.flowplanRetentionTimer.unref();
  await tick();
}
