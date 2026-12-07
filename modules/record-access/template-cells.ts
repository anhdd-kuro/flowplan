import { hiddenFieldsFor, stripCells } from "./field-access";
import type { Identity, Page } from "@/modules/shared/types";
// A stored template's cells without the properties hidden from a reader
// (archives, page templates, copies).
export async function readableTemplateCells(user: Identity, page: Page, cells: string, hidden?: Awaited<ReturnType<typeof hiddenFieldsFor>>) {
  if (hidden === undefined) hidden = await hiddenFieldsFor(user, page);
  return stripCells(JSON.parse(cells) as Record<string, unknown>, hidden);
}
