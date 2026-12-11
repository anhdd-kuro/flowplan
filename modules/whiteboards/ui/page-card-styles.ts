// The export stylesheet also uses the wb-pagecard hooks on the cloned SVG.
export const PAGE_CARD_BODY = "wb-card-body wb-pagecard justify-start gap-1.5 pt-2.5";
export const PAGE_CARD_HEAD = "wb-pagecard-head display-grid flex-none min-w-0 pr-1.5";
export const PAGE_CARD_SCROLL =
  "wb-pagecard-scroll flex-auto min-h-0 overflow-auto overscroll-contain touch-none [.wb-item.selected_&]:touch-pan-y " +
  "border-t border-t-wb-page-line [.wb-dark-canvas_&]:border-t-border pt-2 pr-2 pb-3 pl-0 [scrollbar-width:thin]";
export const PAGE_CARD_NOTE = "wb-pagecard-note flex items-center gap-1.5 text-sm text-wb-page-note [.wb-dark-canvas_&]:text-muted-foreground";
