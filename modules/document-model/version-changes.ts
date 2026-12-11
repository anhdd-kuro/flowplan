// The shapes of what the version history compares: two document versions
// block by block, and two versions of a database. Cut verbatim out of
// modules/documents/version-history.ts, which re-exports them, so that the
// version list shown in a record's document (modules/databases/ui/row-document.tsx)
// need not import the documents module above it.
import type { BlockChange, DiffLimit } from "@/modules/document-model/text-diff";

// The comparison of two document versions, block by block with word-level
// changes and the number of words that came and went. `changes` is null
// when the documents are too large (`limit` "size") or differ in too many
// places ("edits") to compare.
export type DocumentChanges = {
  kind: "document";
  changes: BlockChange[] | null;
  words: { added: number; removed: number } | null;
  limit?: DiffLimit;
};
export type DatabaseChanges = {
  fields: { added: string[]; removed: string[]; renamed: string[] };
  rows: {
    added: string[];
    removed: string[];
    changed: { title: string; fields: string[] }[];
  };
};
