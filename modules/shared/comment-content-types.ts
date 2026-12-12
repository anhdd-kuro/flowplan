export type CommentMark = {
  type: "bold" | "italic" | "underline" | "strike" | "code" | "link";
  attrs?: { href: string };
};

// A file attached to a comment or reply (#450): an upload of the comment's
// page, by its address. Name, type and size are the stored file's (the
// server fills them in); `missing` (answers only) marks a file that is gone
// or in the trash.
export type CommentAttachment = {
  src: string;
  name: string;
  mime: string;
  size: number;
  missing?: boolean;
};

// The preview card of a link in the comment (#450), as GET /api/embed
// resolved it while the comment was written (modules/document-model/oembed.ts, SSRF-safe).
export type CommentLinkPreview = {
  url: string;
  title: string;
  site: string;
  description: string;
  image: string;
};

export type CommentNode = {
  type: string;
  text?: string;
  attrs?: {
    userId?: string | null;
    label?: string;
    start?: number;
    // pageMention (#450): the page or record named; `noAccess` (answers
    // only) when the reader may not read it – then without a label.
    pageId?: string;
    rowId?: string;
    noAccess?: boolean;
    // doc (#450): what the comment carries besides its text.
    attachments?: CommentAttachment[];
    previews?: CommentLinkPreview[];
  };
  marks?: CommentMark[];
  content?: CommentNode[];
};
