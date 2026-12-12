import type { Field, View } from "@/modules/shared/types";
import type { TemplateCategory } from "@/modules/platform/template-categories";

export type CatalogRow = { cells: Record<string, unknown>; content?: string };

export type CatalogTemplate = {
  name: string;
  category: Exclude<TemplateCategory, "">;
  description: string;
  icon: string;
  kind: "document" | "database";
  // Database templates: set up as a survey (modules/forms/survey-server.ts).
  survey?: boolean;
  html?: string;
  fields?: Field[];
  views?: View[];
  rows?: CatalogRow[];
  // The page starts in full width (Page menu → Full width).
  fullWidth?: boolean;
  // Opens draw.io for the page's empty diagram as soon as the new page
  // shows (modules/drawio/editor-session.ts, queueDrawioOpen).
  openDiagram?: boolean;
  // Database templates: database settings to start with (the card mapping
  // of a flashcard deck, settings.study – modules/shared/study-schema.ts).
  settings?: Record<string, unknown>;
};
