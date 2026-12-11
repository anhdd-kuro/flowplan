"use client";
// "Offline behalten" / "Keep offline" (#417) for the space and page menus
// (modules/app-shell/ui/workspace-app.tsx) and Settings → Offline & devices: whether
// offline use is on for this person on this device, what is kept, and the
// switch. The choice lives on the device (the offline marker,
// modules/offline/ui/offline.ts); switching refreshes the copy right away when
// online, so the records and files follow – or are freed.
import { useCallback, useEffect, useRef, useState } from "react";
import { refreshOffline, setOfflineKeep } from "./offline";
import { offlineMarker, offlineSupported, type OfflineMarker } from "@/modules/ui/offline-marker";
import { isKept, type KeepItem } from "@/modules/shared/offline-keep";
import { OFFLINE_CHANGED, isStorageRefusal } from "@/modules/ui/offline-store";
import { tr } from "@/modules/i18n/locale-tag";
import { showToast } from "@/modules/ui/ui/toast";

// The offline marker when it is this person's (null: offline use is off
// here or the copy is someone else's), loaded again on every change.
// `reload`: after a change this tab made; an answer that arrives after the
// person changed or the component went is ignored. `setMarker`: shows a
// choice before the device has stored it.
export function useOfflineMarker(userId: string) {
  const [marker, setMarker] = useState<OfflineMarker | null>(null);
  const current = useRef<string | null>(null);
  const reload = useCallback(() => {
    void offlineMarker().then((m) => {
      if (current.current === userId) setMarker(m?.user === userId ? m : null);
    });
  }, [userId]);
  useEffect(() => {
    if (!offlineSupported()) return;
    current.current = userId;
    reload();
    window.addEventListener(OFFLINE_CHANGED, reload);
    return () => {
      current.current = null;
      window.removeEventListener(OFFLINE_CHANGED, reload);
    };
  }, [userId, reload]);
  return { marker, setMarker, reload };
}

export function useOfflineKeep(userId: string) {
  const { marker } = useOfflineMarker(userId);
  const toggle = useCallback(async (item: KeepItem, on: boolean) => {
    try {
      await setOfflineKeep(item, on);
    } catch (error) {
      // Not stored on the device (#417): said so instead of a switch that
      // silently stays as it was.
      showToast({
        tone: "error",
        text: isStorageRefusal(error)
          ? tr(
              "„Offline behalten“ konnte nicht gespeichert werden – auf diesem Gerät ist zu wenig Speicher frei.",
              "“Keep offline” could not be saved – too little storage left on this device.",
            )
          : tr("„Offline behalten“ konnte nicht gespeichert werden.", "“Keep offline” could not be saved."),
      });
      return;
    }
    if (navigator.onLine) void refreshOffline({ again: true }).catch((error) => console.warn("Offline refresh failed", error instanceof Error ? error.name : typeof error));
  }, []);
  return {
    enabled: !!marker,
    keep: marker?.keep || [],
    kept: (item: KeepItem) => isKept(marker?.keep, item),
    toggle,
  };
}
