"use client";
// Keeps the offline copy of this device up to date while the app is open:
// after the start, when the connection comes back, when the app returns to
// the foreground and every 6 hours while it is visible. Each run asks the
// server what changed and fetches only that (modules/offline/ui/offline.ts).
import { displayDate } from "@/modules/shared/display-date";
import { useEffect, useRef, useState } from "react";
import { BUILD_META } from "@/modules/platform/stale-copy";
import { useT } from "@/modules/i18n/ui/i18n";
import { persistOffline, refreshOffline, registerPeriodicSync } from "./offline";
import { useOfflineMarker } from "./use-offline-keep";
import { offlineMarker, offlineSupported } from "@/modules/ui/offline-marker";

// Sent by the app (flowplan-app src/bridge-script.ts offlineRefreshScript).
const APP_REFRESH = "flowplan:offline-refresh";
const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
const INTERVAL = 6 * HOUR;
// A copy older than this gets a hint while offline.
const OLD_COPY = 7 * 24 * HOUR;

export function useOfflineRefresh(userId: string, online: boolean, quiet: boolean) {
  const t = useT();
  const { marker, reload: load } = useOfflineMarker(userId);
  const [refreshing, setRefreshing] = useState(false);
  const lastAttempt = useRef(0);
  useEffect(() => {
    if (!offlineSupported()) return;
    let stopped = false;
    // Runs when the copy is older than minAge; one attempt per minute at most.
    const run = async (minAge: number) => {
      const current = await offlineMarker();
      if (stopped || current?.user !== userId || !navigator.onLine) return;
      if (Date.now() - (current.lastRefresh || 0) < minAge || Date.now() - lastAttempt.current < MINUTE) return;
      lastAttempt.current = Date.now();
      // Shown only for runs that take a moment.
      const shown = setTimeout(() => !stopped && setRefreshing(true), 1500);
      try {
        await refreshOffline();
      } catch (error) {
        // An unexpected failure (the expected ones are a status): the next run tries again.
        // A fixed text: the error's message can quote the server's answer.
        console.warn("Offline refresh failed", error instanceof Error ? error.name : typeof error);
      } finally {
        clearTimeout(shown);
        if (!stopped) setRefreshing(false);
        load();
      }
    };
    // After the first render, so the start stays fast – right away when the
    // copy belongs to another build than this page (an update, #61): its
    // page and files are stored again before they are needed offline.
    const start = setTimeout(() => {
      const build = document.querySelector<HTMLMetaElement>(`meta[name="${BUILD_META}"]`)?.content;
      void offlineMarker().then((current) => {
        // Persistent storage on every start while offline use is on (#417):
        // the browser may have refused it before, or the person cleared it.
        if (current?.user === userId) void persistOffline();
        return run(build && current?.app?.build && current.app.build !== build ? 0 : 5 * MINUTE);
      });
      void registerPeriodicSync();
    }, 3000);
    const back = () => void run(0);
    const visible = () => {
      if (document.visibilityState === "visible") void run(30 * MINUTE);
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void run(INTERVAL);
    }, 10 * MINUTE);
    // Periodic Background Sync with the app open: this window refreshes.
    const message = (e: MessageEvent) => {
      if (e.data?.type === "flowplan-offline-refresh") void run(MINUTE);
    };
    // The iPhone and iPad app asks when it comes to the foreground (and in
    // its background task, when iOS lets the page run).
    const app = () => void run(5 * MINUTE);
    window.addEventListener(APP_REFRESH, app);
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", visible);
    navigator.serviceWorker?.addEventListener("message", message);
    return () => {
      stopped = true;
      clearTimeout(start);
      clearInterval(timer);
      window.removeEventListener(APP_REFRESH, app);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", visible);
      navigator.serviceWorker?.removeEventListener("message", message);
    };
  }, [userId, load]);
  const age = marker ? marker.lastRefresh || marker.since : 0;
  if (!online && marker && age && Date.now() - age > OLD_COPY)
    return (
      <div className="offline-copy-age text-muted-foreground [font-size:var(--text-sm)] [border-bottom:theme(--spacing-fixed-1)_solid_var(--border)]" role="note">
        {t("Offline-Kopie vom", "Offline copy from")}{" "}
        {displayDate(new Date(age))}
      </div>
    );
  if (online && refreshing && quiet)
    return (
      <div className="offline-refresh-status" role="status">
        {t("Offline-Kopie wird aktualisiert …", "Updating offline copy …")}
      </div>
    );
  return null;
}
