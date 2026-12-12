import { z } from "zod";

export const fieldDefaultSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("value"),
    value: z.union([z.string().max(10000), z.number().finite(), z.boolean(), z.array(z.string().max(100)).max(100)]),
  }),
  // "Heute" (date without time) or "Jetzt" (date with time).
  z.object({ kind: z.literal("now") }),
  // The person who creates the record.
  z.object({ kind: z.literal("creator") }),
]);

export type FieldDefault = z.infer<typeof fieldDefaultSchema>;
