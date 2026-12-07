import { one, run, id, sql } from "@/modules/platform/db";
import { requireRow } from "@/modules/record-access/require-row";
import { cleanHtml, escaped, htmlState } from "./document-server";
import type { Identity, Row } from "@/modules/shared/types";
export type StoredDocument = { state: Uint8Array; html: string; generation: string };
// `forUpdate`: the row stays locked until the commit (PostgreSQL), for a
// merge that writes the state back (syncRowDocument).
export async function ensureRowDocument(row: Row, forUpdate = false): Promise<StoredDocument> {
  const lock = forUpdate ? sql.forUpdate() : "";
  let d = await one<StoredDocument>(
    `SELECT * FROM row_documents WHERE row_id=?${lock}`,
    row.id,
  );
  if (!d) {
    const source = row.content || "";
    const html = source.startsWith("<")
      ? cleanHtml(source)
      : `<p>${escaped(source).replaceAll("\n", "</p><p>")}</p>`;
    d = { state: htmlState(html), html, generation: id() };
    await run(
      "INSERT INTO row_documents(row_id,state,html,generation) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
      row.id,
      d.state,
      d.html,
      d.generation,
    );
    d = (await one<StoredDocument>(
      `SELECT * FROM row_documents WHERE row_id=?${lock}`,
      row.id,
    ))!;
  }
  return d;
}
export async function snapshotRow(user: Identity, pageId: string, rowId: string) {
  const { row } = await requireRow(user, pageId, rowId, true),
    d = await ensureRowDocument(row);
  const sid = id();
  await run(
    "INSERT INTO row_snapshots(id,row_id,state,html,created_by,kind) VALUES(?,?,?,?,?,'manual')",
    sid,
    rowId,
    d.state,
    d.html,
    user.id,
  );
  return { id: sid };
}
