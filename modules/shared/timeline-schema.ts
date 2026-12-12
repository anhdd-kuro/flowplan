import { z } from "zod";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const timelineSchema = z.object({
  // Zoom presets (#390); day, two weeks and five years since 0.11.0.
  scale: z.enum(["day", "week", "twoWeeks", "month", "quarter", "year", "fiveYears"]),
  // The window (#390): a saved range or "fit" (all shown records). Without
  // it the grid starts with today's period and grows while scrolling.
  range: z
    .union([
      z.literal("fit"),
      z.object({ from: dateKey, to: dateKey }).refine((r) => r.from <= r.to, "Das Ende darf nicht vor dem Beginn liegen."),
    ])
    .optional(),
  // Zoom in pixels per day; without it the scale's preset (or, with a
  // range, the zoom that fits it).
  dayWidth: z.number().min(0.5).max(120).optional(),
  // A checkbox property that turns records into milestones (◆); records
  // of one day are milestones anyway.
  milestoneField: z.string().max(200).optional(),
  // Properties shown in muted text after a bar's title.
  labelFields: z.array(z.string().max(200)).max(4).optional(),
  showWeekends: z.boolean(),
  // Self-relation whose values are the predecessors of a row.
  dependencyField: z.string().max(200).optional(),
  // Which ends of predecessor and successor are linked (default finish-start).
  dependencyType: z.enum(["fs", "ss", "ff", "sf"]).optional(),
  // "Nachfolger mitverschieben" before 0.11.0: moving a record moves
  // everything that waits for it by the same number of days. Read as
  // shiftMode "keep" (true) or "off" (modules/database-model/timeline-plan.ts shiftModeOf);
  // saving the settings writes shiftMode instead.
  moveSuccessors: z.boolean().optional(),
  // What a moved record does to the records waiting for it (#395):
  // "overlap" moves them only as far as a link needs (slack stays),
  // "keep" moves them by the same days (the gaps stay), "off" leaves them.
  shiftMode: z.enum(["overlap", "keep", "off"]).optional(),
  // Records moved along never start or end on a Saturday or Sunday.
  avoidWeekends: z.boolean().optional(),
  // Highlights the records without slack (critical path).
  criticalPath: z.boolean().optional(),
  // Arrows (#395): which are drawn (the dependencies and the critical path
  // stay either way), how they cross bars they do not link, their shape.
  // Unset: all, opaque, curved – as before; new views start transparent
  // and orthogonal (NEW_TIMELINE).
  arrowVisibility: z.enum(["all", "critical", "selected", "hidden"]).optional(),
  arrowOverlap: z.enum(["opaque", "transparent", "behind"]).optional(),
  arrowRouting: z.enum(["curved", "orthogonal"]).optional(),
  // Hierarchy (#394): a self-relation holding each record's parent. Parents
  // get a summary bar from the earliest start to the latest end below them.
  hierarchyField: z.string().max(200).optional(),
  // The parent's own stored dates as a faint line under its summary bar
  // when they differ.
  summaryBaseline: z.boolean().optional(),
  // A select or multi-select whose option colours fill the bars.
  colorField: z.string().max(200).optional(),
  // "Eintägige Einträge als Balken" (#823): one-day records are bars with
  // edge handles, only the milestone property makes milestones.
  milestoneOnlyField: z.boolean().optional(),
});

export type TimelineConfig = z.infer<typeof timelineSchema>;
