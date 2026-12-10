// Creates a page's content from a template of the catalog
// (modules/templates/template-catalog.ts): document HTML, or a database with fields,
// views and example entries.
import { eq } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { htmlState } from "@/modules/document-model/document-server";
import { templateCatalog, type TemplateKey } from "@/modules/templates/template-catalog";
import { resolveCatalogDates } from "@/modules/shared/catalog-dates";
import { catalogFor } from "@/modules/templates/template-catalogs";
import { contentLocale } from "@/modules/platform/content-locale";
import { starterSurvey } from "@/modules/forms/survey-server";
import { forEachAsync } from "@/modules/shared/each-async";
import { catalogRows } from "@/modules/templates/template-rows";

export const starterTemplates = templateCatalog;
export type StarterTemplateKey = TemplateKey;

// `rowIds`: the ids of the example records, when the device chose them
// (a page made offline, #370 – modules/offline/client-ids.ts claimRowIds).
export async function applyStarterTemplate(pageId: string, userId: string, key: StarterTemplateKey, rowIds?: string[]) {
  const template = catalogFor(contentLocale())[key];
  await orm.update(pagesTable).set({ icon: template.icon }).where(eq(pagesTable.id, pageId));
  if (template.fullWidth) await orm.update(pagesTable).set({ full_width: 1 }).where(eq(pagesTable.id, pageId));
  if (template.kind === "document") {
    const html = template.html || "";
    await orm.update(documentsTable).set({ html, state: htmlState(html) }).where(eq(documentsTable.page_id, pageId));
    return;
  }
  await orm
    .update(databasesTable)
    .set({ fields: JSON.stringify(template.fields || []), views: JSON.stringify(template.views || []) })
    .where(eq(databasesTable.page_id, pageId));
  if (template.settings) await orm.update(databasesTable).set({ settings: JSON.stringify(template.settings) }).where(eq(databasesTable.page_id, pageId));
  if (template.survey) await starterSurvey(pageId, contentLocale());
  await forEachAsync(catalogRows(key, template, contentLocale()), async (row, i) =>
    await orm.insert(rowsTable).values({
      id: rowIds?.[i] ?? id(),
      page_id: pageId,
      cells: JSON.stringify(resolveCatalogDates(row.cells)),
      position: i,
      created_by: userId,
      updated_by: userId,
      content: row.content || "",
    }),
  );
}
