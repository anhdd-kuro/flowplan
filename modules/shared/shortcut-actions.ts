export const SHORTCUT_ACTIONS = [
  "search",
  "find",
  "newPage",
  "capture",
  "shortcuts",
  "readMode",
  "sidebar",
  // The document list beside the tree (#1010).
  "docList",
  "focusMode",
  "comments",
  "ask",
  "theme",
  "splitView",
  "present",
  "journalToday",
  "foldAll",
  "unfoldAll",
  "back",
  "forward",
  // The screen #study, flashcards of all decks (no combination by default).
  "study",
  // Places, as sequences (#967): G, then T / H / I.
  "goTasks",
  "goHome",
  "goInbox",
] as const;

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];

// The digit shortcuts (#991 and the favourites): a chord of modifiers held
// with the digits 1 … 9 – the 1st … 9th workspace, tab (desktop app) or
// favourite (modules/app-shell/workspace-shortcuts.ts). The person changes the chord, the
// digits stay; it is written as its modifiers alone ("Mod+Shift") and needs
// Ctrl, ⌘, the Windows key or Alt (Shift alone writes symbols).
export const DIGIT_ACTIONS = ["workspaceDigits", "tabDigits", "favoriteDigits"] as const;

export type DigitAction = (typeof DIGIT_ACTIONS)[number];

export type AnyShortcut = ShortcutAction | DigitAction;

// Only the actions that differ from the defaults; an empty list: no shortcut.
export type KeymapOverrides = Partial<Record<AnyShortcut, string[]>>;
