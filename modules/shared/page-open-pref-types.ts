// "Seiten öffnen" (#859, Settings → Appearance & language): how a click
// opens a page or a record in an overview (a sub-space's wiki, cards and
// list), a database view and the search results –
//   "full"   the page itself (the default, as before #859; records open as
//            their view or database says),
//   "center" a large window over the page one is on (modules/app-shell/ui/
//            center-page.tsx; records: their centred dialog), with "Ganz
//            öffnen" to go there and "Daneben öffnen",
//   "side"   beside it: a page in the split view's other frame, a record in
//            the side panel (#392).
// The page tree in the sidebar always opens the page itself. Right-click
// offers all three every time. Stored per person on the server
// (users.page_open: NULL = the default, or 'center' / 'side'), delivered
// with the bootstrap, so it applies on all devices.
export const PAGE_OPEN_PREFS = ["full", "center", "side"] as const;

export type PageOpenPref = (typeof PAGE_OPEN_PREFS)[number];
