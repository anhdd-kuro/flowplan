// The workflow row and draft of a workflow page (modules/workflows/store.ts
// holds the rest of the page's server side) and the hash of a graph: cut
// out so the archive (modules/workflows/archive.ts) need not load the
// store. A page copied along gets its record and draft here.
import * as Y from "yjs";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { workflowsTable } from "@/modules/platform/db-schema/workflows";
import { workflowDraftsTable } from "./db-schema/workflow-drafts";
import { emptyGraph, graphFingerprint, type WorkflowGraph } from "./graph";
import { graphDoc, graphSummary } from "./draft";

export async function createWorkflowRecord(pageId: string, workspaceId: string, userId: string | null, graph: WorkflowGraph = emptyGraph()) {
  const now = Date.now();
  await orm
    .insert(workflowsTable)
    .values({ page_id: pageId, workspace_id: workspaceId, status: "draft", settings: "{}", created_at: now, updated_at: now })
    .onConflictDoNothing({ target: workflowsTable.page_id });
  const doc = graphDoc(graph);
  const d = workflowDraftsTable;
  await orm
    .insert(d)
    .values({ page_id: pageId, state: Y.encodeStateAsUpdate(doc), generation: id(), updated_by: userId, updated_at: now })
    .onConflictDoUpdate({
      target: d.page_id,
      set: { state: sql`excluded.state`, generation: sql`excluded.generation`, updated_by: sql`excluded.updated_by`, updated_at: sql`excluded.updated_at` },
    });
  await orm.update(documentsTable).set({ html: graphSummary(graph) }).where(eq(documentsTable.page_id, pageId));
  doc.destroy();
}

export const hashGraph = (graph: WorkflowGraph) => createHash("sha256").update(graphFingerprint(graph)).digest("hex");
