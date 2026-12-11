// The sidebar's width bounds (modules/ui/ui/sidebar-resize.tsx); a file of their
// own so the server can use them too (modules/app-shell/layout-cookie.ts
// re-exports them).
export const SIDEBAR_WIDTH_KEY = "flowplan-sidebar-width";
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 480;
export const clampSidebar = (value: number) =>
  Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, value)));
