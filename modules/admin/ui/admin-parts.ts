// Class names shared by the administration's components (Tailwind, unit
// U4+): the banners above the page (instance-banners.tsx, limits-notice.tsx),
// the storage parts' colours (admin-storage.tsx) and the setup screen's
// check mark (restore-parts.ts), which tests/browser/token-colours.spec.ts
// samples too.

// The banners' column. `instance-banners` and `instance-banner` stay as
// hooks: the administration's preview frames a banner
// (app/globals.css .admin-banner-preview .instance-banner).
export const BANNERS = "instance-banners display-grid";
// One banner. On a phone it wraps, the link under the text. The first
// banner on top of the page takes the status bar's room (--safe-top).
export const BANNER =
  "instance-banner flex items-center gap-2.5 py-1.75 pr-2.5 pl-4 border-b border-b-border bg-blue-light text-foreground text-md leading-[1.4] admin-sheet:flex-wrap admin-sheet:pl-3 [.main>.instance-banners:first-child_&:first-child]:pt-[calc(0.4375rem+var(--safe-top,0rem))]";
export const BANNER_TONES = {
  info: "",
  promo: "bg-banner-promo",
  success: "bg-banner-success",
  warning: "bg-banner-warning",
} as const;
export const BANNER_ICONS = {
  info: "flex-none text-primary",
  promo: "flex-none text-primary",
  success: "flex-none text-banner-success-icon",
  warning: "flex-none text-banner-warning-icon",
} as const;
export const BANNER_TEXT = "flex-1 min-w-0 wrap-anywhere admin-sheet:basis-[calc(100%-4.375rem)]";
// The old :hover applied to touch too (no hover: hover around it).
export const BANNER_LINK =
  "inline-flex flex-none items-center gap-1 py-0.75 px-2.5 border border-border rounded-[62.4375rem] bg-background text-foreground font-medium no-underline whitespace-nowrap [&:hover]:border-primary admin-sheet:ml-6.5";
export const BANNER_CLOSE = "display-grid flex-none place-items-center size-7 rounded-[0.5rem] text-muted-foreground hover:bg-hover hover:text-foreground";

// The storage parts' colours (#713), by the part's place modulo 10: the
// chart palette, then quieter mixes of it with --muted.
export const STORAGE_PARTS = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
  "bg-chart-1-quiet",
  "bg-chart-3-quiet",
  "bg-chart-2-quiet",
  "bg-muted-foreground",
  "bg-chart-other",
] as const;

// "Wiederhergestellt": the check mark in the status green (the setup screen's
// restore, modules/auth/ui/restore-parts.ts).
export { RESTORE_DONE_ICON } from "@/modules/auth/ui/restore-parts";
