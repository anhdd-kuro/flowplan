import type { FeedConfig } from "@/modules/shared/feed-schema";
export { feedSchema, type FeedConfig } from "@/modules/shared/feed-schema";
export const defaultFeed: FeedConfig = {
  content: "full",
  showAuthor: true,
  showDate: true,
  showComments: true,
};
// Compact content (#939, modules/databases/ui/feed-compact.tsx): the document is cut
// (fade and "Show full content") only when it is taller than its box – a
// pixel of rounding is not cut.
export function contentClipped(contentHeight: number, boxHeight: number) {
  return boxHeight > 0 && contentHeight - boxHeight > 1;
}
// The plain-text excerpt a compact record shows until its document is drawn.
export function feedExcerpt(text: string, limit = 400) {
  const chars = [...text];
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : text;
}
