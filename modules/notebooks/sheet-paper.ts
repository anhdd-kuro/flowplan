import type { PageSize } from "@/modules/shared/ink/coords";
import { effectivePaper, paperSize, type Paper } from "@/modules/shared/notebook-paper";
import type { NotebookSheet } from "./notebook";

export function sheetSize(paper: Paper, background: PageSize | null): PageSize {
  return background ? { width: background.width, height: background.height } : paperSize(paper);
}

// Imported PDF pages use their own dimensions and a light blank backing beneath the ink.
export function exportSheetPaper(defaults: Paper, sheet: Pick<NotebookSheet, "paper" | "background">) {
  const paper = effectivePaper(defaults, sheet.paper);
  const backing: Paper = sheet.background ? { ...paper, template: "blank", color: "light" } : paper;
  return { paper: backing, size: sheetSize(paper, sheet.background) };
}
