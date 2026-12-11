// Whether a page already has its workflow row: cut verbatim out of
// ./store.ts, which re-exports it, so that trashing a page with its
// sub-pages (modules/documents/page-trash-tree.ts) need not load the
// workflow store – whose closure reaches back into the documents.
import { eq, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { workflowsTable } from "@/modules/platform/db-schema/workflows";

export const hasWorkflowRecord = async (pageId: string) =>
  (await orm.select({ one: sql`1` }).from(workflowsTable).where(eq(workflowsTable.page_id, pageId)).limit(1)).length > 0;
