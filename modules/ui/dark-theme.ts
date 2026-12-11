import { useSyncExternalStore } from "react";

// Whether the page shows its dark colours, following changes of the theme.
export const darkTheme = () => typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
function subscribeTheme(listener: () => void) {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => {};
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
export function useDarkTheme(): boolean {
  return useSyncExternalStore(subscribeTheme, darkTheme, () => false);
}
