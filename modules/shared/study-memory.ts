// The memory state of a flashcard under FSRS (modules/study/fsrs/index.ts
// computes it, modules/document-model/study-content.ts shows it on a card).
// 0 new (no stored state), 1 learning, 2 review, 3 relearning.
export type MemoryState = 1 | 2 | 3;
export type Memory = {
  state: MemoryState;
  step: number;
  due: number;
  // The study day a card in review is due on; null while learning.
  dueDay: string | null;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  lastReview: number;
};
