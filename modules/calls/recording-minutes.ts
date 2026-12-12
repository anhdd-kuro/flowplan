// Resolve the minutes page for a recording or poll at the time of the call.
import { HttpError } from "@/modules/platform/http-error";
import type { Identity } from "@/modules/shared/types";

export const RECORDING_TEXTS = {
  noEgress: "Aufzeichnungen brauchen einen Medienserver mit LiveKit Egress.",
  needsPlan: "Aufzeichnungen gibt es im Abo mit Medienserver – für Anrufe, die jemand damit startet.",
  running: "In diesem Anruf läuft schon eine Aufzeichnung.",
  notHere: "Hier lässt sich nicht aufzeichnen.",
  gone: "Diese Aufzeichnung ist beendet.",
  moderators: "Aufzeichnen kann, wer diesen Anruf moderiert.",
} as const;

// A scheduled meeting's call (#953): its minutes page – for a series, the
// page of the occurrence that was running (made when missing).
export async function minutesPage(contextId: string, at: number, user: Identity) {
  const { meetingRow, ruleOf, timeOf } = await import("./meeting-read");
  const { ensureOccurrencePage } = await import("./meeting-minutes");
  const { nextOccurrence } = await import("@/modules/shared/time");
  const m = await meetingRow(contextId);
  if (!m) throw new HttpError(404, RECORDING_TEXTS.notHere);
  let pageId = m.page_id;
  if (ruleOf(m)) {
    const start = nextOccurrence(timeOf(m), at - 6 * 3_600_000);
    if (start !== null && start !== undefined) pageId = (await ensureOccurrencePage(m, start, user)) ?? m.page_id;
  }
  if (!pageId) throw new HttpError(409, RECORDING_TEXTS.notHere);
  return pageId;
}
