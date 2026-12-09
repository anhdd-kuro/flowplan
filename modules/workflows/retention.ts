// Retention of workflow data (docs/specs/workflows.md §4.2), daily on the
// leader in batches: finished runs (with their steps and approvals) after
// FLOWPLAN_WORKFLOW_RUN_DAYS, at most FLOWPLAN_WORKFLOW_RUNS_KEPT runs per
// workflow (oldest first; open runs are never deleted), dispatched events
// after a day, undispatched ones after seven (counted). Versions stay as
// long as the page.
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { changes, orm } from "@/modules/platform/orm";
import { workflowRunsTable } from "@/modules/platform/db-schema/workflow-runs";
import { workflowEventsTable } from "./db-schema/workflow-events";
import { workflowLimits } from "@/modules/platform/limits";

const BATCH = 500;
const FINISHED = ["succeeded", "failed", "cancelled"];

export async function workflowRetention(now = Date.now()) {
  const limits = await workflowLimits();
  const r = workflowRunsTable;
  const e = workflowEventsTable;
  let runs = 0;
  for (;;) {
    const old = await orm
      .select({ id: r.id })
      .from(r)
      .where(and(inArray(r.status, FINISHED), lt(r.finished_at, now - limits.runDays * 86_400_000)))
      .limit(BATCH);
    if (!old.length) break;
    runs += await changes(orm.delete(r).where(and(inArray(r.id, old.map((x) => x.id)), inArray(r.status, FINISHED))));
    if (old.length < BATCH) break;
  }
  // Per workflow: the newest finished runs within the limit.
  const crowded = await orm
    .select({ page_id: r.page_id, n: count() })
    .from(r)
    .groupBy(r.page_id)
    .having(gt(count(), limits.runsPerWorkflow));
  for (const p of crowded) {
    const extra = Number(p.n) - limits.runsPerWorkflow;
    const victims = await orm
      .select({ id: r.id })
      .from(r)
      .where(and(eq(r.page_id, p.page_id), inArray(r.status, FINISHED)))
      .orderBy(asc(r.created_at), asc(r.seq))
      .limit(Math.min(extra, 10_000));
    // Still finished: a run retried after the read above is running again and stays.
    if (victims.length) runs += await changes(orm.delete(r).where(and(inArray(r.id, victims.map((x) => x.id)), inArray(r.status, FINISHED))));
  }
  const dispatched = await changes(orm.delete(e).where(and(isNotNull(e.dispatched_at), lt(e.dispatched_at, now - 86_400_000))));
  const stale = await changes(orm.delete(e).where(and(isNull(e.dispatched_at), lt(e.created_at, now - 7 * 86_400_000))));
  return { runs, events: dispatched, undispatched: stale };
}
