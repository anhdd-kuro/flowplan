import { asc, eq } from "drizzle-orm";
import { all } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { pageTagLinksTable } from "@/modules/platform/db-schema/page-tag-links";
import { pageTagsTable } from "@/modules/platform/db-schema/page-tags";
import { propertyText } from "./page-properties";
import { asDef, storedValue, type DefRow } from "./page-meta-read";

const tg = pageTagsTable,
  tl = pageTagLinksTable;
// The tag names of a page in its order (`withTag`: ties by the tag's position).
export const tagNamesOf = async (pageId: string, withTag = true) =>
  (
    await orm
      .select({ name: tg.name })
      .from(tl)
      .innerJoin(tg, eq(tg.id, tl.tag_id))
      .where(eq(tl.page_id, pageId))
      .orderBy(...(withTag ? [asc(tl.position), asc(tg.position)] : [asc(tl.position)]))
  ).map((t) => t.name);

// The words of a page's tags and values in the search index (people are
// left out, as in records).
export async function pageMetaSearchText(pageId: string): Promise<string> {
  const tags = (await tagNamesOf(pageId, false)).map((name) => `#${name}`);
  // Raw: whole definition rows with the value (d.*; here and below).
  const values = (await all<DefRow & { value: string }>(
    "SELECT d.*,v.value FROM page_property_values v JOIN page_property_defs d ON d.id=v.property_id WHERE v.page_id=?",
    pageId,
  ))
    .filter((v) => !["person", "checkbox"].includes(v.type))
    .map((v) => propertyText(asDef(v), storedValue(v.value)))
    .filter(Boolean);
  return [...tags, ...values].join(" · ");
}
