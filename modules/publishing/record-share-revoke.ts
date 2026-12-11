// Ending a record's shares along with its page or database: the tokens'
// live projections drop and the record_shares rows go (cut verbatim out of
// modules/publishing/record-share.ts, which re-exports these, so page and
// workspace deletion need not load the sharing machinery).
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { recordSharesTable } from "@/modules/platform/db-schema/record-shares";
import { dropLiveProjections } from "@/modules/document-model/shared-live";

// The database page is deleted or leaves the workspace: every record share
// in it ends (like the page's own links, modules/workspaces/workspace-lifecycle.ts).
export async function revokeRecordSharesOfPage(pageId: string) {
  const tokens = (await orm.select({ token: recordSharesTable.token }).from(recordSharesTable).where(eq(recordSharesTable.page_id, pageId))).map((s) => s.token);
  if (!tokens.length) return;
  await dropLiveProjections(tokens);
  await orm.delete(recordSharesTable).where(eq(recordSharesTable.page_id, pageId));
}
// A record moves to another database: its shares end (the foreign key
// removes them when it is deleted).
export async function revokeRecordSharesOfRow(rowId: string) {
  const tokens = (await orm.select({ token: recordSharesTable.token }).from(recordSharesTable).where(eq(recordSharesTable.row_id, rowId))).map((s) => s.token);
  if (!tokens.length) return;
  await dropLiveProjections(tokens);
  await orm.delete(recordSharesTable).where(eq(recordSharesTable.row_id, rowId));
}
