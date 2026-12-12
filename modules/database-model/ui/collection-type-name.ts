import type { useT } from "@/modules/i18n/ui/i18n";

type T = Awaited<ReturnType<typeof useT>>;
// The name of a page or record type in collection results, the collection editor and the query
// block. Cut verbatim out of modules/search/ui/collection-view.tsx (which re-exports it).
export function typeName(type: string, t: T) {
  return (
    {
      document: t("Dokument", "Document"),
      database: t("Datenbank", "Database"),
      whiteboard: t("Whiteboard", "Whiteboard"),
      record: t("Eintrag", "Record||database noun"),
      notebook: t("Notizbuch", "Notebook"),
      journal: t("Journal", "Journal"),
      dashboard: t("Dashboard", "Dashboard"),
    } as Record<string, string>
  )[type] ?? type;
}
