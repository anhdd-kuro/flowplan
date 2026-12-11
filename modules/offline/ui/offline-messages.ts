// What a refresh the person started (Settings → Offline & devices, the
// offer card) says when it did not end as asked. The text for a finished
// run is the caller's.
import type { RefreshResult } from "./offline";

type T = (de: string, en: string) => string;

// The device took nothing (#417, modules/ui/offline-store.ts OfflineRefused).
export const storageText = (t: T) =>
  t(
    "Auf diesem Gerät ist zu wenig Speicher für die Offline-Kopie frei – gib etwas Speicher frei und aktualisiere dann erneut.",
    "There is too little storage left on this device for the offline copy – free up some space, then update again.",
  );

// null: the run is done (or offline use went off meanwhile). `first`: the
// run that makes the copy (switching offline use on).
export function refreshProblem(t: T, status: RefreshResult["status"], first = false): string | null {
  if (status === "signed-out")
    return t(
      "Du wurdest abgemeldet – melde dich erneut an, um die Offline-Kopie zu aktualisieren.",
      "You were signed out – sign in again to update the offline copy.",
    );
  if (status === "storage") return storageText(t);
  if (status === "incomplete")
    return first
      ? t(
          "Nicht alle Seiten konnten gespeichert werden – sie werden beim nächsten Aktualisieren nachgeholt.",
          "Not every page could be stored – they follow with the next update.",
        )
      : t("Nicht alle Seiten konnten aktualisiert werden – sie werden beim nächsten Mal nachgeholt.", "Not every page could be updated – they follow next time.");
  // Another tab or the service worker holds the refresh (one at a time).
  if (status === "busy") return t("Die Offline-Kopie wird gerade aktualisiert.", "The offline copy is being updated right now.");
  return null;
}
