// Records of a contacts database that came from the LDAP directory keep
// the directory's values (modules/contacts/contacts-ldap.ts): a change to
// one of those properties is refused, here for the automations
// (modules/workflows/automations.ts).
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { contactLdapLinksTable } from "@/modules/platform/db-schema/contact-ldap-links";
import { contactLdapSourcesTable } from "@/modules/platform/db-schema/contact-ldap-sources";
import { HttpError } from "@/modules/platform/http-error";

// Also declared in modules/contacts/contacts.ts: change both.
type Cells = Record<string, unknown>;

// Refuses changes to properties the directory keeps (records linked to an
// LDAP entry). The sync itself writes without this check.
export async function assertContactWritable(pageId: string, rowId: string, before: Cells, after: Cells) {
  const [link] = await orm
    .select({ row_id: contactLdapLinksTable.row_id })
    .from(contactLdapLinksTable)
    .where(and(eq(contactLdapLinksTable.row_id, rowId), eq(contactLdapLinksTable.page_id, pageId)))
    .limit(1);
  if (!link) return;
  const [source] = await orm.select({ fields: contactLdapSourcesTable.fields }).from(contactLdapSourcesTable).where(eq(contactLdapSourcesTable.page_id, pageId)).limit(1);
  let fields: string[] = [];
  try {
    fields = source ? (JSON.parse(source.fields) as string[]) : [];
  } catch {}
  for (const key of fields)
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
      throw new HttpError(409, "Diese Eigenschaft kommt aus dem LDAP-Verzeichnis und kann nur dort geändert werden.");
}
