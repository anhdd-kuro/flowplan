// The stored document of a page or record, opened for comment anchors:
// the comment positions (comment-positions.ts) are read and set on it.
// modules/comments/inline-comments.ts and the comment archive
// (inline-comment-archive.ts) use it.
import * as Y from "yjs";
import { initProseMirrorDoc } from "@tiptap/y-tiptap";
import { one } from "@/modules/platform/db";
import { HttpError } from "@/modules/platform/http-error";
import { documentSchema } from "./document-schema";
import type { CommentBinding } from "./comment-positions";

export async function withCommentDocument<T>(
  pageId: string,
  rowId: string | null,
  fn: (binding: CommentBinding, generation: string) => T,
): Promise<T> {
  const stored = await one<{ state: Uint8Array; generation: string }>(
    rowId
      ? "SELECT state,generation FROM row_documents WHERE row_id=?"
      : "SELECT state,generation FROM documents WHERE page_id=?",
    rowId || pageId,
  );
  if (!stored?.state)
    throw new HttpError(409, "Das Dokument ist noch nicht gespeichert.");
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, stored.state);
    const type = doc.getXmlFragment("default"),
      result = initProseMirrorDoc(type, documentSchema());
    return fn(
      { doc, type, mapping: result.mapping, content: result.doc },
      stored.generation,
    );
  } finally {
    doc.destroy();
  }
}
