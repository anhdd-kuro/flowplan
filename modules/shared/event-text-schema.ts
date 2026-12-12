import { z } from "zod";

// Properties that may give attendees at most, and attendees per event at most.
export const ATTENDEE_SOURCES = 5;

export const eventTextStyles = ["brackets", "hash", "suffix"] as const;

const fieldIds = z
  .array(z.string().min(1).max(500))
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length);

export const eventTextSchema = z.object({
  // Properties in the event's title, in this order, and how they are put there.
  title: fieldIds.optional(),
  style: z.enum(eventTextStyles).optional(),
  // Properties as lines of the description, in this order.
  description: fieldIds.optional(),
  // The record's text (shortened) in the description of the subscription and
  // of CalDAV; the two-way sync carries it anyway.
  text: z.boolean().optional(),
  // CalDAV sync only (#1035): a text or URL property as the event's
  // location (both ways), and properties whose e-mail addresses become the
  // event's attendees (off unless chosen; the calendar server may send
  // invitations to them).
  location: z.string().min(1).max(500).optional(),
  attendees: fieldIds.max(ATTENDEE_SOURCES).optional(),
});

export type EventTextConfig = z.infer<typeof eventTextSchema>;
