// Creates a page's content from a template of the catalog
// (modules/templates/template-catalog.ts): document HTML, or a database with fields,
// views and example entries.
import { id, run } from "@/modules/platform/db";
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
  await run("UPDATE pages SET icon=? WHERE id=?", template.icon, pageId);
  if (template.fullWidth) await run("UPDATE pages SET full_width=1 WHERE id=?", pageId);
  if (template.kind === "document") {
    const html = template.html || "";
    await run("UPDATE documents SET html=?,state=? WHERE page_id=?", html, htmlState(html), pageId);
    return;
  }
  await run(
    "UPDATE databases SET fields=?,views=? WHERE page_id=?",
    JSON.stringify(template.fields || []),
    JSON.stringify(template.views || []),
    pageId,
  );
  if (template.settings) await run("UPDATE databases SET settings=? WHERE page_id=?", JSON.stringify(template.settings), pageId);
  if (template.survey) await starterSurvey(pageId, contentLocale());
  await forEachAsync(catalogRows(key, template, contentLocale()), async (row, i) =>
    await run(
      "INSERT INTO rows(id,page_id,cells,position,created_by,updated_by,content) VALUES(?,?,?,?,?,?,?)",
      rowIds?.[i] ?? id(),
      pageId,
      JSON.stringify(resolveCatalogDates(row.cells)),
      i,
      userId,
      userId,
      row.content || "",
    ),
  );
}
