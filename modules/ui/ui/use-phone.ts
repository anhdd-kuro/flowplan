"use client";
// Whether the screen is as narrow as a phone's (SHEET_MEDIA): menus and
// popovers open as bottom sheets there (modules/documents/ui/block-menu.tsx,
// document-block-controls.tsx, modules/ui/ui/meeting-popover.tsx).
import { useEffect, useState } from "react";
import { SHEET_MEDIA } from "./ui";

export function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(SHEET_MEDIA);
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return phone;
}
