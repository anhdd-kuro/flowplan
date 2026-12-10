"use client";
// "Lernkarten mit KI erstellen" (#342): any screen asks the workspace to open
// its AI flashcards dialog (modules/study/ui/ai-cards.tsx, mounted and
// opened by modules/app-shell/ui/workspace-app.tsx) with where it was asked
// from. The PDF viewer, outside the workspace's tree, first asks whether
// the feature is usable: the workspace answers synchronously on the
// event's detail, and nobody answers outside a workspace.
export const FLASHCARDS_AI_EVENT = "flowplan:flashcards-ai";
export const FLASHCARDS_AI_PROBE_EVENT = "flowplan:flashcards-ai-probe";

// Where the dialog was opened from. `file`: a PDF or other attachment (the
// PDF viewer's "Lernkarten erstellen", with the pages to take).
export type AiCardsStart = {
  pageId?: string | null;
  rowId?: string | null;
  pageTitle?: string;
  text?: string;
  deckId?: string | null;
  file?: { id: string; name: string; pages?: { from: number; to: number } };
};

export function openFlashcardsAi(start: AiCardsStart) {
  window.dispatchEvent(new CustomEvent(FLASHCARDS_AI_EVENT, { detail: start }));
}
export function flashcardsAiAvailable() {
  const probe = { available: false };
  window.dispatchEvent(new CustomEvent(FLASHCARDS_AI_PROBE_EVENT, { detail: probe }));
  return probe.available;
}
