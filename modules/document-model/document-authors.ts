import { and, count, eq, ne } from "drizzle-orm";
import { changes, orm } from "@/modules/platform/orm";
import { documentAuthorsTable } from "./db-schema/document-authors";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { rowDocumentsTable } from "@/modules/platform/db-schema/row-documents";
import { usersTable } from "@/modules/platform/db-schema/users";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import { requireRow } from "@/modules/record-access/require-row";
import { requireUnlocked } from "@/modules/page-locks/page-locks";
import { changedClients } from "./authorship";
import type { Identity } from "@/modules/shared/types";

// Who wrote what (modules/document-model/authorship.ts): when the server stores changes of a
// document, it notes which person the editor sessions (Yjs clients) in them
// belong to – the first person who sends a session's changes keeps it.
// Per document and CRDT generation; a restored version starts over.
export const MAX_DOCUMENT_CLIENTS = 20000;

export async function recordDocumentAuthors(
  pageId: string,
  rowId: string | null | undefined,
  generation: string,
  userId: string,
  before: Uint8Array,
  after: Uint8Array,
) {
  const clients = changedClients(before, after);
  if (!clients.length) return 0;
  const row = rowId || "";
  // Earlier generations of this document are over.
  const a = documentAuthorsTable;
  await orm.delete(a).where(and(eq(a.page_id, pageId), eq(a.row_id, row), ne(a.generation, generation)));
  const known = Number(
    (await orm.select({ n: count() }).from(a).where(and(eq(a.page_id, pageId), eq(a.row_id, row))))[0]?.n || 0,
  );
  let added = 0;
  for (const client of clients.slice(0, Math.max(0, Math.min(100, MAX_DOCUMENT_CLIENTS - known))))
    added += Number(
      await changes(
        orm.insert(a).values({ page_id: pageId, row_id: row, generation, client_id: client, user_id: userId, at: Date.now() }).onConflictDoNothing(),
      ),
    );
  return added;
}

// The sessions and names for one document; only for people who may read it.
export async function documentAuthors(user: Identity, pageId: string, rowId?: string | null) {
  let generation: string;
  if (rowId) {
    await requireRow(user, pageId, rowId);
    const r = rowDocumentsTable;
    generation = (await orm.select({ generation: r.generation }).from(r).where(eq(r.row_id, rowId)).limit(1))[0]?.generation || "";
  } else {
    const page = await requirePage(user, pageId);
    if (page.kind !== "document") throw new HttpError(400, "Kein Dokument.");
    await requireUnlocked(user, page);
    const d = documentsTable;
    generation = (await orm.select({ generation: d.generation }).from(d).where(eq(d.page_id, pageId)).limit(1))[0]?.generation || "";
  }
  const a = documentAuthorsTable,
    u = usersTable;
  const entries = await orm
    .select({ client_id: a.client_id, user_id: a.user_id, name: u.name })
    .from(a)
    .innerJoin(u, eq(u.id, a.user_id))
    .where(and(eq(a.page_id, pageId), eq(a.row_id, rowId || ""), eq(a.generation, generation)));
  const people = new Map<string, string>();
  for (const e of entries) people.set(e.user_id, e.name);
  return {
    generation,
    clients: Object.fromEntries(entries.map((e) => [String(e.client_id), e.user_id])),
    people: [...people].map(([id, name]) => ({ id, name })),
  };
}
