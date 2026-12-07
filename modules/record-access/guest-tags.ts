import { all } from "@/modules/platform/db";
import { isGuest } from "@/modules/workspaces/permissions";
import { rowRoleResolver } from "./row-access";
import { isTagField } from "@/modules/shared/tag-field";
import { foldName } from "@/modules/shared/fold-name";
import type { Field, Identity, Page } from "@/modules/shared/types";
import { mapAsync } from "@/modules/shared/each-async";

// The tags a guest may pick in a database: those used in its records the
// guest sees (folded names).
export async function guestKnownTags(user: Identity, page: Page, field: Field) {
  const resolve = await rowRoleResolver(user, page);
  const known = new Set<string>();
  for (const row of await all<{ id: string; cells: string; access: string; created_by: string }>(
    "SELECT id,cells,access,created_by FROM rows WHERE page_id=?",
    page.id,
  )) {
    if (!resolve(row)) continue;
    const value = (JSON.parse(row.cells) as Record<string, unknown>)[field.id];
    if (Array.isArray(value)) for (const v of value) if (typeof v === "string") known.add(foldName(v));
  }
  return known;
}

// ---- Guests ----

// Guests see as options only the tags used in the records they see.
export async function guestTagOptions(user: Identity, page: Page, fields: Field[]): Promise<Field[]> {
  if (!fields.some(isTagField) || !(await isGuest(user, page.workspace_id))) return fields;
  return await mapAsync(fields, async (f) => {
    if (!isTagField(f)) return f;
    const known = await guestKnownTags(user, page, f);
    return { ...f, options: (f.options || []).filter((o) => known.has(foldName(o))) };
  });
}
