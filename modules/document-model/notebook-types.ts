import type { Paper, PaperOverride } from "@/modules/shared/notebook-paper";
import type { InkDoc } from "@/modules/shared/ink/model";

export type NotebookBackground = { file: string; page: number; width: number; height: number };

// title, bookmark, links, tapes: only when the sheet has them
// (modules/notebooks/notebook-organize.ts; tapes #814).
export type NotebookSheet = {
  id: string;
  position: number;
  paper: PaperOverride;
  background: NotebookBackground | null;
  title?: string;
  bookmark?: boolean;
  links?: NotebookLink[];
  tapes?: NotebookTape[];
};

// A link on a sheet: an area (x, y, w, h in the sheet's points, top left)
// that jumps to another sheet of the notebook or to any page. With a label
// it shows as a chip with that text; without, as a marked area.
export type NotebookLinkTarget = { sheet: string } | { page: string };

export type NotebookLink = { id: string; x: number; y: number; w: number; h: number; label?: string; target: NotebookLinkTarget };

// An entry of the table of contents: a heading on a sheet (y: where on the
// sheet, points from the top), nested by level (0 = chapter).
export type OutlineEntry = { id: string; sheet: string; title: string; level: number; y?: number };

// ---- Tape (#814) ----

// Tape on a sheet: a strip (x, y, w, h in the sheet's points, top left)
// that covers what is under it – tap it to reveal or hide it (the state is
// the viewer's, never stored). `color`: one of TAPE_COLORS (none: the
// first). Kept outside the ink like links, so older clients never drop it.
// The ids also serve as mask ids when the tapes become image occlusion
// cards (modules/document-model/study-occlusion.ts: [A-Za-z0-9-], at most 36).
export const TAPE_COLORS = ["blue", "yellow", "green", "pink", "grey"] as const;

export type TapeColor = (typeof TAPE_COLORS)[number];

export type NotebookTape = { id: string; x: number; y: number; w: number; h: number; color?: TapeColor };

// recognized: the text recognised in the handwriting (search in the overview).
export type NotebookSheetData = NotebookSheet & { ink: InkDoc; version: number; recognized?: string };

export type NotebookAttachment = { id: string; name: string };

export type NotebookPayload = { paper: Paper; sheets: NotebookSheetData[]; canEdit: boolean; outline?: OutlineEntry[]; attachments?: NotebookAttachment[] };
