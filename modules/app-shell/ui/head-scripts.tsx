"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { applyTheme } from "@/modules/appearance/theme";

// The document bootstrap runs once, before the first paint. Emit it outside
// the hydrated tree so a synchronous script inserted by a browser extension
// in <head> cannot be mistaken for the first inline script.
export function HeadScripts({ children }: { children: ReactNode }) {
  // Next may recreate <html> for a 404 after the inline theme script ran.
  useLayoutEffect(() => {
    if (!document.documentElement.dataset.theme) applyTheme();
  }, []);
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return children;
  });
  return null;
}
