// The board's normal sync during private mode (modules/whiteboards/whiteboard.ts): changes
// of private writers never enter the shared board, whatever a browser sends,
// and a change that would depend on private content is refused – it could
// not be applied by the others and would carry private content to them.
import type * as Y from "yjs";
import { and, eq, isNull } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { whiteboardPrivateTable } from "@/modules/platform/db-schema/whiteboard-private";
import { whiteboardPrivateClientsTable } from "./db-schema/whiteboard-private-clients";
import { HttpError } from "@/modules/platform/http-error";
import { withoutClients } from "./whiteboard-private-mode";

// Private writers of the running (not yet revealed) session of a board.
export async function activePrivateClients(pageId: string) {
  return new Set(
    (
      await orm
        .select({ client: whiteboardPrivateClientsTable.client })
        .from(whiteboardPrivateClientsTable)
        .innerJoin(whiteboardPrivateTable, eq(whiteboardPrivateTable.id, whiteboardPrivateClientsTable.session_id))
        .where(and(eq(whiteboardPrivateClientsTable.page_id, pageId), isNull(whiteboardPrivateTable.revealed_at)))
    ).map((r) => Number(r.client)),
  );
}
export async function withoutPrivateChanges(pageId: string, update: Uint8Array) {
  const clients = await activePrivateClients(pageId);
  return clients.size ? withoutClients(update, clients) : update;
}
export async function assertNoPrivateGap(pageId: string, doc: Y.Doc) {
  const pending = doc.store.pendingStructs;
  if (!pending) return;
  const clients = await activePrivateClients(pageId);
  if ([...pending.missing.keys()].some((client) => clients.has(client)))
    throw new HttpError(409, "Diese Änderung hängt an privaten Inhalten und wird erst nach dem Aufdecken gespeichert.");
}
