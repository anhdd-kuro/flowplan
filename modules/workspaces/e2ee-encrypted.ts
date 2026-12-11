// The pages of a workspace that lie in an end-to-end encrypted space: the
// server holds no plaintext of them for search, exports, previews or the
// AI. The keys, identities and commands of ./e2ee-server.ts stay there,
// which re-exports this for its other callers.
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { spacesTable } from "@/modules/platform/db-schema/spaces";

export async function encryptedPageIds(workspaceId: string) {
  return new Set(
    (
      await orm
        .select({ id: pagesTable.id })
        .from(pagesTable)
        .innerJoin(spacesTable, eq(spacesTable.id, pagesTable.space_id))
        .where(and(eq(pagesTable.workspace_id, workspaceId), eq(spacesTable.encrypted, 1)))
    ).map((r) => r.id),
  );
}
