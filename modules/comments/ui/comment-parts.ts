// Class lists the comments' parts share (Tailwind unit U4+). `comment` stays
// on a comment: tests find it, and the rules of app/globals.css for its
// text (.comment p, .comment strong, .comment small …) also style the
// comment body of modules/editor-kit, so they are not converted.
export const COMMENT = "comment mb-5.5 flex gap-2.25";
// The column beside the avatar (a comment, a thread's message).
export const COMMENT_MAIN = "min-w-0 flex-1";
// The parts of a margin card or popover (#450): the first row of a thread's
// actions leaves room for the close button in the corner. That row is the
// first div of a card or popover body (a draft is a form, it has none); the
// selector does not name .inline-comment-actions, since a class containing
// "-actions" turns on the chrome rule of app/globals.css ([class*="-actions"]:
// no text selection, default cursor) for the whole card.
export const COMPACT_FIRST_ACTIONS =
  "[&>div:first-of-type]:min-h-6.5 [&>div:first-of-type]:gap-1.5 [&>div:first-of-type]:pr-7";
