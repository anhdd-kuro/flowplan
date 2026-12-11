// The key of a document's live channel: the page, the record (empty for a
// page's own document) and the stored document's generation. The server's
// channels (modules/document-model/document-live.ts) and the browser's live
// state (modules/editor-kit/live-state.ts, the cursors, the editor) name a
// document by it; any generation of a page or record shares the prefix.
export const documentPrefix = (pageId: string, rowId: string | null | undefined) => `${pageId}:${rowId || ""}:`;

export function documentKey(pageId: string, rowId: string | null | undefined, generation: string) {
  return `${documentPrefix(pageId, rowId)}${generation}`;
}
