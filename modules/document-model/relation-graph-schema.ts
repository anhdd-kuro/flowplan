import { z } from "zod";

export const RELATION_GRAPH_MAX_DEPTH = 5;
export const relationRoles = ["up", "down", "beside"] as const;
export type RelationRole = (typeof relationRoles)[number];
export const graphLayouts = ["TB", "LR"] as const;
export type GraphLayout = (typeof graphLayouts)[number];

export const relationGraphSpecSchema = z
  .object({
    pageId: z.string().uuid(),
    rowId: z.string().min(1).max(100),
    follow: z
      .array(z.object({ pageId: z.string().uuid(), fieldId: z.string().min(1).max(500), role: z.enum(relationRoles) }))
      .min(1)
      .max(20),
    up: z.number().int().min(0).max(RELATION_GRAPH_MAX_DEPTH),
    down: z.number().int().min(0).max(RELATION_GRAPH_MAX_DEPTH),
    layout: z.enum(graphLayouts),
    labels: z.boolean(),
  })
  .strip();
export type RelationGraphSpec = z.infer<typeof relationGraphSpecSchema>;
