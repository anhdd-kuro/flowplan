// What the sheet-drag hook and its gesture share (modules/ui/ui/sheet-drag.ts
// loads the gesture): the grab handle's class and the hook's options. A leaf
// with no imports, so the gesture need not import the hook that loads it.
export type SheetDragOptions = {
  onDismiss: () => void;
  // Only while this media query matches (the sheet is presented as one).
  media?: string;
  // The backdrop that fades with the way down.
  backdrop?: () => HTMLElement | null;
};

// The class of the grab handle (app/mobile-ux.css).
export const SHEET_HANDLE = "sheet-handle";
