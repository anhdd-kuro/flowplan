// Moving a page with its sub-pages to the trash (page.delete, and the
// sub-pages of a record that goes to the trash, modules/databases/record-pages.ts).
// Inside the command transaction. The implementation lives in
// ./page-trash-tree.ts (cut out so that trashing a record's sub-pages
// need not load the workflow store); re-exported for the callers that
// already read it here.
export { trashPageTree } from "./page-trash-tree";
