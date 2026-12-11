// Moved verbatim to modules/document-model/page-aliases.ts (cell-patch in the
// databases module needs parseAliases, and databases sit below documents);
// re-exported here so other callers and the tests keep working.
export { parseAliases, setPageAliases } from "@/modules/document-model/page-aliases";
