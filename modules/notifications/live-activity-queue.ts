// The server-side hook for Live Activity pushes (modules/mobile/live-activity-push.ts):
// whatever changes a person's timer or focus session calls
// markLiveActivity, which queues an update for every app installation of
// theirs that registered a relay token for that Live Activity. The state is
// read when the push is sent, so several changes in a row become one push.
// Only the database, so modules/timetracking/time-tracking.ts can import it.
import { and, eq, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { mobileDevicesTable } from "@/modules/platform/db-schema/mobile-devices";
import { mobileLiveActivitiesTable } from "./db-schema/mobile-live-activities";
import { pushLiveQueueTable } from "./db-schema/push-live-queue";

export type LiveActivityChange = "focus" | "timer";

// `at`: when the state should be pushed (now, and e.g. when a focus phase ends).
export async function markLiveActivity(userId: string, kind: LiveActivityChange, at: number[] = [Date.now()]) {
  const l = mobileLiveActivitiesTable,
    d = mobileDevicesTable;
  for (const when of at)
    await orm
      .insert(pushLiveQueueTable)
      .select(
        orm
          .select({ device_id: l.device_id, kind: l.kind, available_at: sql<number>`${Math.floor(when)}`.as("available_at"), attempts: sql<number>`0`.as("attempts") })
          .from(l)
          .innerJoin(d, eq(d.id, l.device_id))
          .where(and(eq(d.user_id, userId), eq(l.kind, kind))),
      )
      .onConflictDoNothing();
}
