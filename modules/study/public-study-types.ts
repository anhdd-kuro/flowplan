// What a shared deck's study answer carries (modules/publishing/shared-study.ts builds it,
// modules/study/ui/public-study.tsx and public-practice.tsx show it). Verbatim from
// shared-study.ts, so the study screens need no import of publishing.
import type { ShownCard } from "./study-content";
import type { StudySettings } from "@/modules/shared/study-schema";

export type PublicStudyCard = Omit<ShownCard, "memory">;
export type PublicStudyAnswer = {
  pageId: string;
  title: string;
  viewId: string | null;
  // What the practice in the browser needs of the deck's settings.
  settings: Pick<StudySettings, "newPerDay" | "reviewsPerDay" | "retention" | "learningSteps" | "relearningSteps" | "maxInterval" | "buryNew" | "buryReviews" | "typedCompare">;
  total: number;
  offset: number;
  next: number | null;
  cards: PublicStudyCard[];
};
