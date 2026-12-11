import { cleanHtml, escaped } from "@/modules/document-model/document-server";

// The HTML of a record's document as modules/document-model/row-document.ts ensureRowDocument
// would create it, without creating it.
export function documentHtml(row: { content: string | null }, stored: string | undefined) {
  if (stored !== undefined) return stored;
  const source = row.content || "";
  return source.startsWith("<") ? cleanHtml(source) : source ? `<p>${escaped(source).replaceAll("\n", "</p><p>")}</p>` : "";
}
