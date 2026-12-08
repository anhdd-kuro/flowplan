// Records of a contacts database that came from the LDAP directory keep
// the directory's values (modules/contacts/contacts-ldap.ts): a change to
// one of those properties is refused, here for the automations
// (modules/workflows/automations.ts).
import { one } from "@/modules/platform/db";
import { HttpError } from "@/modules/platform/http-error";

// Also declared in modules/contacts/contacts.ts: change both.
type Cells = Record<string, unknown>;

// Refuses changes to properties the directory keeps (records linked to an
// LDAP entry). The sync itself writes without this check.
export async function assertContactWritable(pageId: string, rowId: string, before: Cells, after: Cells) {
  const link = await one<{ row_id: string }>("SELECT row_id FROM contact_ldap_links WHERE row_id=? AND page_id=?", rowId, pageId);
  if (!link) return;
  const source = await one<{ fields: string }>("SELECT fields FROM contact_ldap_sources WHERE page_id=?", pageId);
  let fields: string[] = [];
  try {
    fields = source ? (JSON.parse(source.fields) as string[]) : [];
  } catch {}
  for (const key of fields)
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
      throw new HttpError(409, "Diese Eigenschaft kommt aus dem LDAP-Verzeichnis und kann nur dort geändert werden.");
}
