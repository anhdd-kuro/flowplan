"use client";
// Summaries are shown outside the editor (the side panel, a record's
// dialog) but inserted into it: each open editor registers here for its
// page or record, the panel hands over the Markdown and where it goes.
export type AiInsertPlace = "top" | "caret";
type Inserter = (markdown: string, place: AiInsertPlace) => boolean;
const inserters = new Map<string, Set<Inserter>>();
const keyOf = (pageId: string, rowId?: string | null) => `${pageId}:${rowId || ""}`;

// One registration per open editor, cleaned up when its last one goes.
function registerInSet<T>(registry: Map<string, Set<T>>, pageId: string, rowId: string | null | undefined, value: T) {
  const key = keyOf(pageId, rowId);
  if (!registry.has(key)) registry.set(key, new Set());
  registry.get(key)!.add(value);
  return () => {
    registry.get(key)?.delete(value);
    if (!registry.get(key)?.size) registry.delete(key);
  };
}

export function registerAiInserter(pageId: string, rowId: string | null | undefined, insert: Inserter) {
  return registerInSet(inserters, pageId, rowId, insert);
}
// Whether an editable editor is open for it.
export const aiCanInsert = (pageId: string, rowId?: string | null) => !!inserters.get(keyOf(pageId, rowId))?.size;
// Summaries on the device (modules/ai/device.ts) read the open document from
// its editor – the server's copy is not there to read (end-to-end
// encrypted) and must not be asked.
type Reader = () => string;
const readers = new Map<string, Set<Reader>>();
export function registerAiReader(pageId: string, rowId: string | null | undefined, read: Reader) {
  return registerInSet(readers, pageId, rowId, read);
}
// The open document as Markdown, or null when no editor has it open.
export function aiReadOpen(pageId: string, rowId?: string | null): string | null {
  for (const read of readers.get(keyOf(pageId, rowId)) || []) return read();
  return null;
}
// Inserts into the (first) open editor; false when none took it.
export function aiInsertInto(pageId: string, rowId: string | null | undefined, markdown: string, place: AiInsertPlace) {
  for (const insert of inserters.get(keyOf(pageId, rowId)) || []) if (insert(markdown, place)) return true;
  return false;
}
