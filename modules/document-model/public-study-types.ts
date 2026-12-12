import type { ShownCard } from "@/modules/document-model/study-content";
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
