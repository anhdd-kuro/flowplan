// The stored settings of a journal: its trackers and options (the day
// title, the sidebar mode, carried-over tasks, the appointment sources)
// and how a journal's settings are read. Cut out of journal-extras.ts,
// whose template, PIN and review code the readers of the settings do
// not need.
import { z } from "zod";
import { ct } from "@/modules/platform/content-locale";
import { settingsRow } from "@/modules/page-locks/page-locks";
import { DEFAULT_SIDEBAR_MODE, SIDEBAR_MODES } from "@/modules/shared/journal-nav";
import { DAY_TITLE_FORMATS, MAX_DAY_TITLE_PATTERN } from "./journal-title";

export const trackerSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().trim().min(1).max(40),
  // mood: 1–5 faces; scale: 1–5 points; number: a value with unit; check: yes/no
  kind: z.enum(["mood", "scale", "number", "check"]),
  unit: z.string().trim().max(12).optional(),
});
export type Tracker = z.infer<typeof trackerSchema>;
// The default tracker, named in the language of the request (#308).
export const defaultTrackers = (): Tracker[] => [{ id: "mood", name: ct("Stimmung", "Mood"), kind: "mood" }];
// The default tracker as stored before #308 – German whatever the language;
// shown in the reader's language until someone renames it.
const localizedTracker = (tracker: Tracker): Tracker =>
  tracker.id === "mood" && tracker.kind === "mood" && tracker.name === "Stimmung" ? { ...tracker, name: ct("Stimmung", "Mood") } : tracker;

// What the bar above each day shows.
export const journalOptionsSchema = z.object({
  place: z.boolean().default(true),
  events: z.boolean().default(true),
  // "An diesem Tag erledigt" below each day (modules/journal/journal-completed.ts).
  completed: z.boolean().default(true),
  // "Tage mit erledigten Aufgaben behalten" (#547): a day that holds nothing
  // of its own but its "An diesem Tag erledigt" list stays (a log of done
  // work, #169). Off: such a day counts as empty (modules/journal/journal-days.ts
  // emptyJournalDay), for the automatic tidying and "Leere Tage suchen".
  keepCompleted: z.boolean().default(false),
  // "Seite des Tages anlegen": when the day starts (auto) or with the first
  // keystroke, ticked task, tracker value or file (write; modules/journal/journal-days.ts).
  create: z.enum(["auto", "write"]).default("auto"),
  // How the days appear in the page tree (modules/shared/journal-nav.ts).
  sidebar: z.enum(SIDEBAR_MODES).default(DEFAULT_SIDEBAR_MODE),
  // "Übernommene Aufgaben" (#247): where the open tasks of the day before go
  // in a new day – at the top, after the template, or directly below the
  // template's heading `carriedHeading` (after the template without it).
  carried: z.enum(["top", "end", "heading"]).default("top"),
  carriedHeading: z.string().trim().max(200).default(""),
  // "Offene Aufgaben" (#469): the open tasks of the day before move to the
  // new day (move, the default) or are copied there, the originals staying
  // on their day marked as carried over (copy; modules/journal/journal.ts).
  carry: z.enum(["move", "copy"]).default("move"),
  // "Titel des Tages" (#560, #571): the automatic title of new days, a
  // preset or the custom pattern `dayTitleCustom` (modules/journal/journal-title.ts).
  // Existing days keep theirs. The pattern stays stored when another form
  // is picked, so its days still count as untouched.
  dayTitleFormat: z.enum(DAY_TITLE_FORMATS).default("long"),
  dayTitleCustom: z.string().trim().max(MAX_DAY_TITLE_PATTERN).default(""),
  // "Termine aus" (#830): the sources the day's appointments leave out –
  // database ids and EVENTS_ICS for the journal's iCal calendar. The
  // excluded ones are stored, so a database created later counts at once.
  eventsOff: z.array(z.string().min(1).max(80)).max(1000).default([]),
  // A database's date property chosen for its appointments when it has
  // several (database id → field id); without one the rule of
  // eventSchedule applies (calendar view, timeline view, first date).
  eventDates: z
    .record(z.string().min(1).max(80), z.string().min(1).max(80))
    .refine((value) => Object.keys(value).length <= 1000)
    .default({}),
});
export type JournalOptions = z.infer<typeof journalOptionsSchema>;
export async function journalSettings(journalId: string) {
  const row = await settingsRow(journalId);
  let trackers = defaultTrackers();
  try {
    if (row) trackers = z.array(trackerSchema).parse(JSON.parse(row.trackers)).map(localizedTracker);
  } catch {}
  let options: JournalOptions;
  try {
    options = journalOptionsSchema.parse(JSON.parse(row?.options || "{}"));
  } catch {
    options = journalOptionsSchema.parse({});
  }
  return {
    template: row?.template || "",
    trackers,
    locked: !!row?.lock_hash,
    icsUrl: row?.ics_url || "",
    options,
  };
}
