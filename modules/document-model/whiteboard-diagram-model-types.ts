import { z } from "zod";

// ---- connector ends ----

// Arrowheads (UML, flowcharts) and crow's-foot ends (ERD).
export const markerKinds = [
  "none",
  "arrow",
  "open",
  "triangle",
  "diamond",
  "filledDiamond",
  "circle",
  "dot",
  "cross",
  "one",
  "onlyOne",
  "zeroOrOne",
  "many",
  "oneOrMany",
  "zeroOrMany",
] as const;

export type MarkerKind = (typeof markerKinds)[number];

// ---- timelines ----

export const timelineScales = ["week", "month", "quarter"] as const;

export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const t = Date.parse(`${v}T00:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
  });

const colorValue = z.string().max(40).regex(/^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i);

export const timelineLaneSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(120),
});

export const timelineBarSchema = z.object({
  id: z.string().min(1).max(80),
  lane: z.string().max(80),
  title: z.string().max(200),
  start: day,
  end: day,
  color: colorValue.optional(),
  // Bars of a bound timeline: the record they show.
  rowId: z.string().max(80).optional(),
});

export const timelineSourceSchema = z.object({
  // The database and its properties: start date, optional end date, and an
  // optional select property whose options become the lanes.
  pageId: z.string().min(1).max(80),
  // Empty while it is being chosen.
  startField: z.string().max(80),
  endField: z.string().max(80).optional(),
  laneField: z.string().max(80).optional(),
});

export const timelineSchema = z.object({
  scale: z.enum(timelineScales),
  start: day,
  end: day,
  lanes: z.array(timelineLaneSchema).max(40),
  bars: z.array(timelineBarSchema).max(400),
  today: z.boolean().optional(),
  source: timelineSourceSchema.optional(),
});

export type TimelineData = z.infer<typeof timelineSchema>;
