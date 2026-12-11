import { hiddenFieldsFor } from "./field-access";
import { guestTagOptions } from "./guest-tags";
import type { Field, Identity, Page } from "@/modules/shared/types";

// The properties a person sees, in order.
// Guests see as options of tag-backed properties only the tags used in the
// records they see (modules/databases/tag-fields.ts). In a file of their own
// (modules/record-access/field-access.ts, modules/record-access/guest-tags.ts
// import nothing from here), so field-access need not load the guest tags.
export async function visibleFields(user: Identity, page: Page, fields: Field[]) {
  const hidden = await hiddenFieldsFor(user, page, fields);
  return await guestTagOptions(user, page, hidden.size ? fields.filter((f) => !hidden.has(f.id)) : fields);
}
export async function readableDatabase<D extends { fields: Field[] }>(user: Identity, page: Page, d: D): Promise<D> {
  return { ...d, fields: await visibleFields(user, page, d.fields) };
}
