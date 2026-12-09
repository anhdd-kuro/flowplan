// The fixed predicates of the partial indexes the mobile module's queries
// use, written into the query as SQL text. PostgreSQL's generic plan of a
// prepared statement uses a partial index only when the query states the
// index's WHERE itself.
import { sql } from "drizzle-orm";
import { mobileWidgetPushTable } from "@/modules/notifications/db-schema/mobile-widget-push";
import { timeEntriesTable } from "@/modules/platform/db-schema/time-entries";

// mobile_widget_push_pending: a widget registration waiting for a push.
export const pendingWidgetPush = () => sql`${mobileWidgetPushTable.pending_since} is not null`;

// time_entries_running: a timer that still runs.
export const runningTimeEntries = () => sql`${timeEntriesTable.end} is null`;
