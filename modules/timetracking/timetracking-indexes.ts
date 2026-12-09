// The fixed predicate of time tracking's partial index, written into the
// query as SQL text. PostgreSQL's generic plan of a prepared statement uses
// a partial index only when the query states the index's WHERE itself.
import { sql } from "drizzle-orm";
import { timeEntriesTable } from "@/modules/platform/db-schema/time-entries";

// time_entries_running: a timer that still runs.
export const runningEntries = () => sql`${timeEntriesTable.end} is null`;
