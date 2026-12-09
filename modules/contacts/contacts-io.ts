// vCard import and export of contacts databases and the contact card of
// mentions (issue #64). Permissions as everywhere: reading needs read access
// to the database and the record, hidden properties stay out (field-level
// permissions); importing needs edit rights and writable properties.
import { toPlain } from "@/modules/shared/inline-markdown";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { all, audit, id, transaction, nowText } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { contactLdapLinksTable } from "@/modules/platform/db-schema/contact-ldap-links";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { filesTable } from "@/modules/platform/db-schema/files";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowDocumentsTable } from "@/modules/platform/db-schema/row-documents";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import { visibleRows } from "@/modules/record-access/row-access";
import { replaceRowDocument } from "@/modules/document-model/row-document";
import { requireRow } from "@/modules/record-access/require-row";
import { requireUnlocked } from "@/modules/page-locks/page-locks";
import { assertFieldsWritable, visibleFields } from "@/modules/record-access/field-access";
import { cellText } from "@/modules/shared/cell-text";
import { rowCreated } from "@/modules/workflows/automations";
import { autoDatabaseSnapshot } from "@/modules/databases/database-operations";
import {
  CONTACT_FIELDS,
  MISSING_TAGS,
  afterContactWrite,
  cellsToContact,
  contactToCells,
  deriveContactCells,
  ensureOptions,
  isContactsDatabase,
  noteHtml,
  requireContactsDatabase,
  rowNoteText,
} from "./contacts";
import { storeContactPhoto } from "./contacts-ldap";
import { MAX_VCARD_BYTES, parseVCards, serializeVCards, type VCardContact } from "./vcard";
import type { Field, Identity, Page, Row } from "@/modules/shared/types";
import { mapAsync } from "@/modules/shared/each-async";
import { uploadSource } from "@/modules/platform/storage";
import { withDefaults } from "@/modules/database-model/field-defaults";

const MAX_PHOTO = 256 * 1024;
const fieldsOf = async (pageId: string) =>
  JSON.parse((await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, pageId)).limit(1))[0]!.fields) as Field[];

// The photo behind a record's symbol, when it is a small image of the database.
export async function rowPhoto(pageId: string, icon: string | null | undefined): Promise<VCardContact["photo"]> {
  const fid = /^\/api\/files\/([\w-]+)$/.exec(icon || "")?.[1];
  if (!fid) return null;
  const [file] = await orm
    .select({ mime: filesTable.mime, size: filesTable.size })
    .from(filesTable)
    .where(and(eq(filesTable.id, fid), eq(filesTable.page_id, pageId)))
    .limit(1);
  if (!file?.mime || !["image/jpeg", "image/png"].includes(file.mime) || (file.size ?? 0) > MAX_PHOTO) return null;
  const path = (await uploadSource(fid));
  try {
    if (!existsSync(path) || statSync(path).size > MAX_PHOTO) return null;
    return { mime: file.mime, base64: readFileSync(path).toString("base64") };
  } catch {
    return null;
  }
}
// Records as vCards (contacts of a database the person may read).
export async function contactsAsVCards(user: Identity, page: Page, rows: Row[], options: { photos?: boolean } = {}) {
  const fields = await visibleFields(user, page, await fieldsOf(page.id));
  const notes = new Map(
    (
      await orm
        .select({ row_id: rowDocumentsTable.row_id, html: rowDocumentsTable.html })
        .from(rowDocumentsTable)
        .innerJoin(rowsTable, eq(rowsTable.id, rowDocumentsTable.row_id))
        .where(eq(rowsTable.page_id, page.id))
    ).map((d) => [d.row_id, d.html]),
  );
  return await mapAsync(rows, async (row) => {
    const contact = cellsToContact(row.id, row.cells, fields, rowNoteText(notes.get(row.id) ?? row.content ?? ""));
    if (options.photos !== false) contact.photo = await rowPhoto(page.id, row.icon);
    return contact;
  });
}
export async function readableContactRows(user: Identity, page: Page, rowIds?: string[]) {
  const wanted = rowIds ? new Set(rowIds) : null;
  // Raw: SELECT * read as a Row.
  const rows = (await all<Row & { cells: string }>("SELECT * FROM rows WHERE page_id=? ORDER BY position", page.id))
    .filter((r) => !wanted || wanted.has(r.id))
    .map((r) => ({ ...r, cells: JSON.parse(r.cells as unknown as string) }) as Row);
  return await visibleRows(user, page, rows);
}

// One contact, a selection or the whole database as a .vcf text.
export async function exportVCards(user: Identity, pageId: string, rowIds?: string[], version: "3.0" | "4.0" = "3.0") {
  const page = await requirePage(user, pageId);
  await requireUnlocked(user, page);
  await requireContactsDatabase(page.id);
  if (rowIds && rowIds.length > 5000) throw new HttpError(400, "Zu viele Einträge ausgewählt.");
  const rows = await readableContactRows(user, page, rowIds);
  if (rowIds && !rows.length) throw new HttpError(404, "Datensatz nicht gefunden.");
  await audit(user.id, "contacts.vcard.export", page.id, String(rows.length));
  return { text: serializeVCards(await contactsAsVCards(user, page, rows), version), count: rows.length, title: page.title };
}

// A .vcf file with one or more cards: new records, or – for cards exported
// from this database (UID = record id) – updates of those records.
export async function importVCards(user: Identity, pageId: string, text: string) {
  if (user.apiScope === "read") throw new HttpError(403, "Dieses API-Token darf nur lesen.");
  if (text.length > MAX_VCARD_BYTES) throw new HttpError(413, "Die Datei ist zu groß (höchstens 5 MB).");
  const page = await requirePage(user, pageId, true);
  if (page.locked) throw new HttpError(409, "Diese Seite ist gesperrt.");
  await requireContactsDatabase(page.id);
  let contacts: VCardContact[];
  try {
    contacts = parseVCards(text);
  } catch {
    throw new HttpError(400, "Die vCard-Datei kann nicht gelesen werden.");
  }
  if (!contacts.length) throw new HttpError(400, "Die Datei enthält keine Kontakte (vCard).");
  return await transaction(async () => {
    await autoDatabaseSnapshot(user, page);
    const categories = [...new Set(contacts.flatMap((c) => c.categories))];
    await ensureOptions(page.id, CONTACT_FIELDS.tags, categories.filter((c) => !MISSING_TAGS.includes(c)).slice(0, 200));
    const fields = await fieldsOf(page.id);
    const result = { created: 0, updated: 0, skipped: 0 };
    let position = Date.now();
    for (const contact of contacts) {
      const cells = contactToCells({ ...contact, categories: contact.categories.filter((c) => !MISSING_TAGS.includes(c)) }, fields);
      await assertFieldsWritable(user, page, fields, Object.keys(cells));
      const existing = contact.uid
        ? (await orm.select({ id: rowsTable.id }).from(rowsTable).where(and(eq(rowsTable.id, contact.uid), eq(rowsTable.page_id, page.id))).limit(1))[0]
        : undefined;
      if (existing) {
        // Records the directory keeps are left alone.
        if ((await orm.select({ one: sql`1` }).from(contactLdapLinksTable).where(eq(contactLdapLinksTable.row_id, existing.id)).limit(1)).length) {
          result.skipped++;
          continue;
        }
        const { row } = await requireRow(user, page.id, existing.id, true);
        const before = JSON.parse(row.cells as unknown as string);
        const after = deriveContactCells(fields, before, { ...before, ...cells }, Object.keys(cells));
        await orm
          .update(rowsTable)
          .set({ cells: JSON.stringify(after), updated_at: nowText(), updated_by: user.id, version: sql`${rowsTable.version} + 1` })
          .where(eq(rowsTable.id, row.id));
        const documentHtml = async () =>
          (await orm.select({ html: rowDocumentsTable.html }).from(rowDocumentsTable).where(eq(rowDocumentsTable.row_id, row.id)).limit(1))[0]?.html;
        if (contact.note && contact.note !== rowNoteText((await documentHtml()) ?? row.content ?? ""))
          await replaceRowDocument(row.id, noteHtml(contact.note), user.id);
        await afterContactWrite(page.id, row.id);
        result.updated++;
        continue;
      }
      const rid = id();
      await orm.insert(rowsTable).values({
        id: rid,
        page_id: page.id,
        // An import: only properties the card does not carry get their default (#411).
        cells: JSON.stringify(withDefaults(fields, deriveContactCells(fields, {}, cells, Object.keys(cells)), { creator: user.id, mode: "missing" })),
        position: position++,
        created_by: user.id,
        updated_by: user.id,
      });
      if (contact.note) await replaceRowDocument(rid, noteHtml(contact.note), user.id);
      if (contact.photo) {
        const bytes = Buffer.from(contact.photo.base64, "base64");
        const kind = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.subarray(0, 4).toString("hex") === "89504e47" ? "image/png" : "";
        if (kind && bytes.length <= MAX_PHOTO) await storeContactPhoto(page, rid, bytes, kind, user.id);
      }
      await afterContactWrite(page.id, rid);
      await rowCreated(user, page, rid);
      result.created++;
    }
    await orm.update(pagesTable).set({ updated_at: nowText() }).where(eq(pagesTable.id, page.id));
    await audit(user.id, "contacts.vcard.import", page.id, JSON.stringify(result));
    return result;
  }, user);
}

// The card of a mentioned contact (hover or tap on a link to the record).
// Null for records of other databases: the client shows the page preview.
export async function contactCard(user: Identity, pageId: string, rowId: string) {
  const { page, row } = await requireRow(user, pageId, rowId);
  if (!(await isContactsDatabase(page.id))) return null;
  const fields = await visibleFields(user, page, await fieldsOf(page.id));
  const cells = JSON.parse(row.cells as unknown as string) as Record<string, unknown>;
  // Formatted text (#126) as plain text.
  const value = (key: string) => (fields.some((f) => f.id === key) ? toPlain(cellText(cells[key])).trim() : "");
  const [link] = await orm.select({ missing_at: contactLdapLinksTable.missing_at }).from(contactLdapLinksTable).where(eq(contactLdapLinksTable.row_id, row.id)).limit(1);
  return {
    pageId: page.id,
    rowId: row.id,
    database: page.title,
    name: cellText(cells[fields[0]?.id || CONTACT_FIELDS.title]).trim() || [value(CONTACT_FIELDS.firstName), value(CONTACT_FIELDS.lastName)].filter(Boolean).join(" "),
    firstName: value(CONTACT_FIELDS.firstName),
    lastName: value(CONTACT_FIELDS.lastName),
    company: value(CONTACT_FIELDS.company),
    position: value(CONTACT_FIELDS.position),
    email: value(CONTACT_FIELDS.email),
    phone: value(CONTACT_FIELDS.phone),
    mobile: value(CONTACT_FIELDS.mobile),
    city: value(CONTACT_FIELDS.city),
    photo: /^\/api\/files\/[\w-]+$/.test(row.icon || "") ? row.icon : "",
    ldap: !!link,
    missing: !!link?.missing_at,
  };
}
export type ContactCardData = NonNullable<Awaited<ReturnType<typeof contactCard>>>;
