// The look of planning a meeting, shared by editing one (meeting-dialog.tsx)
// and the steps of "Meeting planen" (meeting-wizard.tsx): lines with a symbol
// in front (its label beside it, the fields below), the day and times as wide
// as their contents, small notes, the fields of "Mehr Optionen" and "Extras".
import { cn } from "@/modules/ui/cn";

export const LINE = cn("display-grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3 [align-items:start]");
// Centred on the first row of fields (40 px high), or on the label above them.
export const LINE_ICON = cn("inline-flex justify-center text-secondary-text");
export const LINE_ICON_PAD = cn("pt-2.75");
export const LINE_ICON_LABELLED = cn("pt-px");
export const LINE_BODY = cn("flex min-w-0 flex-col gap-2");
export const LINE_LABEL = cn("-mb-0.5 text-sm-plus leading-5 font-medium text-secondary-text");
export const TIMES = cn("flex flex-wrap items-center gap-2");
// Day and times as wide as their contents (09:00 or 9:00 AM).
export const DATE = cn("input w-auto");
export const NUMBER = cn("input w-[5.5em]");
const INLINE_BASE = cn("m-0 inline-flex min-w-0 flex-row items-center gap-1.5 font-normal");
export const SPAN = cn(INLINE_BASE);
export const INLINE = cn(INLINE_BASE, "[&>span]:text-secondary-text");
export const ZONE_WRAP = cn(INLINE_BASE, "flex-[1_1_11.25rem] at-sheet:basis-full");
export const ZONE = cn("max-w-full flex-1");
export const REPEAT = cn("min-w-[13em]");
export const NOTE = cn("m-0 text-sm text-muted-foreground");
export const FIND = cn("flex flex-col items-start gap-2");
export const SLOTS = cn("flex flex-wrap gap-1.5");
export const SLOT = cn("button compact aria-pressed:border-ring");
export const FIELD = cn("m-0 flex min-w-0 flex-col gap-1.5 font-normal");
export const FIELD_LABEL = cn("font-medium");
export const MUTED_SMALL = cn("text-sm text-muted-foreground");
