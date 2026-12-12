import { z } from "zod";
import { recordSectionsSchema } from "@/modules/shared/record-sections-schema";

// Layout of record pages, set per database: how records open, where the
// properties sit and which of them are shown.
// "full" shows the record as a page of its own in the main area, in place
// of the database (#231); where it is opened on top of something else (a
// linked database in a page, a related record) it is a dialog across the
// whole window with "Als Seite öffnen" leading to that page.
export const recordOpenModes = ["side", "center", "full"] as const;

export type RecordOpenMode = (typeof recordOpenModes)[number];

export const recordSubPagesPlaces = ["top", "bottom"] as const;
export const recordPropertiesPlaces = ["top", "side"] as const;

export const recordLayoutSchema = z.object({
  open: z.enum(recordOpenModes).default("center"),
  properties: z.enum(recordPropertiesPlaces).default("top"),
  hideEmpty: z.boolean().default(false),
  hidden: z.array(z.string().min(1).max(100)).max(500).default([]),
  // The order of the properties on the record page (#305), field ids
  // without the title; shared by everyone, independent of the views'
  // column order. Missing: the database's order. Properties not listed
  // (added later) follow at the end, unknown ids are ignored.
  order: z.array(z.string().min(1).max(100)).max(500).optional(),
  // Named sections grouping the properties (#646, modules/database-model/record-sections.ts):
  // each with its properties in its order; those in none stay at the top.
  sections: recordSectionsSchema.optional(),
  // A card above the properties: "contact" shows a profile card (photo or
  // initials, name, company, e-mail, phone, address) – contacts databases,
  // modules/contacts/contacts.ts.
  card: z.enum(["contact"]).optional(),
  // Where the record's sub-pages (#231, modules/databases/ui/record-sub-pages.tsx)
  // sit (#449): "bottom" below its document (the default, as before),
  // "top" above it, directly below the properties – there an empty list
  // is only the "Add sub-page" action.
  subpages: z.enum(recordSubPagesPlaces).default("bottom"),
});

export type RecordLayout = z.infer<typeof recordLayoutSchema>;
