import { requireDocumentSize } from "@/modules/document-model/document-size";
import * as Y from "yjs";
import { z } from "zod";
import { all, one, run, id, nowText, inSavepoint, sql } from "@/modules/platform/db";
import { HttpError } from "@/modules/platform/http-error";
import { requireRow } from "@/modules/record-access/require-row";
import { applyDocumentUpdate, cleanHtml, escaped, htmlState, stateHtml } from "./document-server";
import type { Identity, Row } from "@/modules/shared/types";
import { documentChanged } from "./document-live";
import { recordDocumentAuthors } from "@/modules/document-model/document-authors";
import { upgradePageChips } from "@/modules/document-model/page-chip-upgrade";
import { mentionWebhook } from "@/modules/notifications/webhooks";
import { NOTIFICATION_FIELDS, NOTIFICATION_FIELD_VALUES, notificationFields } from "@/modules/notifications/notification-fields";
import { documentRevision } from "@/modules/document-model/document-revision";
import { replacedState } from "@/modules/document-model/document-lineage";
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
// The revision of a record's document as MCP reads and writes it (#925,
// modules/document-model/document-revision.ts): of the stored document, or – before anyone
// opened it – of the record's text, without storing anything.
export async function rowDocumentRevision(row: Pick<Row, "id" | "content">) {
  const stored = await one<StoredDocument>("SELECT state,html,generation FROM row_documents WHERE row_id=?", row.id);
  return stored ? documentRevision(stored) : documentRevision({ generation: "", state: null, html: row.content || "" });
}
export async function rowDocumentData(user: Identity, pageId: string, rowId: string) {
  const { row } = await requireRow(user, pageId, rowId);
  let d = await ensureRowDocument(row);
  // Page links stored as link marks become chips (#466, modules/document-model/page-chip-upgrade.ts).
  if (await upgradePageChips(pageId, rowId, d.html)) d = await ensureRowDocument(row);
  return {
    state: Buffer.from(d.state).toString("base64"),
    html: d.html,
    generation: d.generation,
    snapshots: await all<{ id: string; created_at: string; kind: string }>(
      "SELECT id,created_at,kind FROM row_snapshots WHERE row_id=? ORDER BY created_at DESC,seq DESC LIMIT 50",
      rowId,
    ),
  };
}
export async function syncRowDocument(
  user: Identity,
  pageId: string,
  rowId: string,
  generation: unknown,
  update: unknown,
  revision?: unknown,
) {
  const { row, page } = await requireRow(user, pageId, rowId, true);
  const previous = await ensureRowDocument(row, true);
  if (previous.generation !== generation)
    throw new HttpError(
      409,
      "Eine neue Dokumentversion ist verfügbar. Die Seite wird neu geladen.",
    );
  // Writes without an editor (MCP update_record, #925): based on the
  // revision they read, checked under the lock.
  if (typeof revision === "string" && revision !== documentRevision(previous))
    throw new HttpError(409, "Die Seite wurde inzwischen geändert. Bitte neu lesen und erneut versuchen.");
  const encoded = z.string().max(8_000_000).parse(update);
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, previous.state);
    const before = Y.encodeStateVector(doc);
    const written = applyDocumentUpdate(doc, Buffer.from(encoded, "base64"));
    const state = Y.encodeStateAsUpdate(doc);
    // Refused above the size cap (modules/document-model/document-size.ts) before anything is written.
    requireDocumentSize(state, previous.state.byteLength);
    await recordDocumentAuthors(pageId, rowId, previous.generation, user.id, before, written);
    const html = stateHtml(doc);
    if (
      html !== previous.html &&
      !(await one(
        "SELECT id FROM row_snapshots WHERE row_id=? AND created_at>?",
        row.id, nowText(Date.now() - 300_000),
      ))
    )
      await snapshotRow(user, pageId, rowId);
    await run(
      "UPDATE row_documents SET state=?,html=?,updated_at=? WHERE row_id=?",
      state,
      html, nowText(),
      row.id,
    );
    await run(
      "UPDATE rows SET content=?,updated_at=?,updated_by=? WHERE id=?",
      html, nowText(),
      user.id,
      row.id,
    );
    await run("UPDATE pages SET updated_at=? WHERE id=?", nowText(), pageId);
    for (const match of html.matchAll(/data-mention="([^"]+)"/g)) {
      const uid = match[1];
      if (
        uid !== user.id &&
        !previous.html.includes('data-mention="' + uid + '"')
      ) {
        try {
          await requireRow({ ...user, id: uid }, pageId, rowId);
          await inSavepoint(async () =>
            await run(
              `INSERT INTO notifications(id,user_id,body,page_id,row_id,kind,${NOTIFICATION_FIELDS}) VALUES(?,?,?,?,?,'mention',${NOTIFICATION_FIELD_VALUES})`,
              id(),
              uid,
              `${user.name} hat dich in einem Eintrag von „${page.title}“ erwähnt`,
              pageId,
              rowId,
              ...notificationFields({ actorId: user.id, subtype: "record_mention", params: { actor: user.name, page: page.title } }),
            ),
          );
          await mentionWebhook(page.workspace_id, pageId, rowId, uid, user.name, user.id);
        } catch {}
      }
    }
    return { state: Buffer.from(state).toString("base64") };
  } finally {
    doc.destroy();
  }
}
export async function restoreRow(
  user: Identity,
  pageId: string,
  rowId: string,
  snapshotId: unknown,
) {
  await requireRow(user, pageId, rowId, true);
  const sid = z.string().uuid().parse(snapshotId);
  const s = await one<{ html: string }>(
    "SELECT html FROM row_snapshots WHERE id=? AND row_id=?",
    sid,
    rowId,
  );
  if (!s) throw new HttpError(404, "Version nicht gefunden.");
  await snapshotRow(user, pageId, rowId);
  await replaceRowDocument(rowId, s.html, user.id);
}
export async function replaceRowDocument(
  rowId: string,
  html: string,
  userId: string,
) {
  const safe = cleanHtml(html);
  // A new generation that keeps the lineage: what a device has not sent
  // yet still merges (#943, modules/document-model/document-lineage.ts).
  const current = await one<{ state: Uint8Array }>(`SELECT state FROM row_documents WHERE row_id=?${sql.forUpdate()}`, rowId);
  const replaced = current ? replacedState(current.state, safe) : { state: htmlState(safe), html: safe };
  await run(
    "INSERT INTO row_documents(row_id,state,html,generation) VALUES(?,?,?,?) ON CONFLICT(row_id) DO UPDATE SET state=excluded.state,html=excluded.html,generation=excluded.generation,updated_at=?",
    rowId,
    replaced.state,
    replaced.html,
    id(), nowText(),
  );
  await run(
    "UPDATE rows SET content=?,updated_at=?,updated_by=? WHERE id=?",
    safe, nowText(),
    userId,
    rowId,
  );
  const owner = await one<{ page_id: string }>("SELECT page_id FROM rows WHERE id=?", rowId);
  if (owner) documentChanged(owner.page_id, rowId);
}
