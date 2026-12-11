// What a presentation and its presenter view (a second window, app/presenter)
// pass over a BroadcastChannel: documents (modules/documents/ui/presentation.tsx)
// and whiteboards (modules/whiteboards/ui/board-presenter.ts) both feed it.
// Verbatim from modules/documents/ui/presentation.tsx.
export type Slide = { html: string; notes: string };
export type Deck = { title: string; slides: Slide[] };

// Messages between the presentation and the presenter view.
export type PresenterMessage =
  | { type: "hello" }
  | { type: "deck"; deck: Deck; index: number; startedAt: number }
  | { type: "index"; index: number }
  | { type: "go"; index: number }
  | { type: "end" };
export const presenterChannel = (id: string) => `flowplan-presenter-${id}`;
