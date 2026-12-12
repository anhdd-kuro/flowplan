// How runs and workflows stop (docs/specs/workflows.md §3, §8.6): a run
// fails or is cancelled with its open steps and approvals; a workflow
// pauses, its live runs held or cancelled, and resumes.
import { and, eq, inArray, isNull, ne, notInArray, sql as q } from "drizzle-orm";
import { audit, one } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { workflowApprovalsTable } from "@/modules/platform/db-schema/workflow-approvals";
import { workflowRunsTable } from "@/modules/platform/db-schema/workflow-runs";
import { workflowTriggersTable } from "@/modules/platform/db-schema/workflow-triggers";
import { workflowsTable } from "@/modules/platform/db-schema/workflows";
import { workflowStepsTable } from "./db-schema/workflow-steps";
import type { RunRow } from "@/modules/workflows/workflow-rows";
import type { ErrorKind } from "./nodes/types";
import { noteWorkflow } from "./monitoring";
import { checkFailureRate, notePause, noteRunFailed } from "./notices";
import { registerWorkflowPageHook } from "@/modules/platform/workflow-page-hooks";

export const OPEN = ["queued", "running", "waiting"];
const ENDED = ["succeeded", "failed", "cancelled"];
const steps_ = workflowStepsTable;
const runs_ = workflowRunsTable;
const workflows_ = workflowsTable;
const approvals_ = workflowApprovalsTable;

export async function cancelOpenSteps(runId: string, except?: string) {
  await orm
    .update(steps_)
    .set({ status: "cancelled", finished_at: Date.now(), lease_token: null })
    .where(and(eq(steps_.run_id, runId), inArray(steps_.status, OPEN), except ? ne(steps_.id, except) : undefined));
}
// The run fails (§8.6): open steps are cancelled; ten failed live runs in a
// row pause the workflow (limit errors do not count).
export async function failRun(runId: string, nodeId: string | null, message: string, kind: ErrorKind, exceptStep?: string) {
  // raw: a whole run row, read as RunRow.
  const r = await one<RunRow>("SELECT * FROM workflow_runs WHERE id=?", runId);
  if (!r) return;
  await cancelOpenSteps(runId, exceptStep);
  const changed = await changes(
    orm
      .update(runs_)
      .set({ status: "failed", failed_node_id: nodeId, error: message.slice(0, 2000), error_kind: kind, finished_at: Date.now() })
      .where(and(eq(runs_.id, runId), notInArray(runs_.status, ENDED))),
  );
  if (!changed) return;
  await cancelApprovals(eq(approvals_.run_id, runId));
  noteWorkflow("failed");
  if (r.mode !== "live" || kind === "limit") return;
  await orm.update(workflows_).set({ failure_streak: q`${workflows_.failure_streak}+1` }).where(eq(workflows_.page_id, r.page_id));
  const [wf] = await orm.select({ failure_streak: workflows_.failure_streak, status: workflows_.status }).from(workflows_).where(eq(workflows_.page_id, r.page_id)).limit(1);
  // The person it runs as hears of it (§8.6): the first failure after a
  // success, then at most once an hour with a summary.
  await noteRunFailed(r.page_id, message, wf?.failure_streak === 1);
  if (wf && wf.status === "active" && wf.failure_streak >= 10) {
    await pauseWorkflow(r.page_id, { status: "auto_paused", reason: "10 Läufe in Folge fehlgeschlagen.", by: null });
    return;
  }
  // More than half of the last 20 runs within an hour failed.
  if (wf && wf.status === "active" && (await checkFailureRate(r.page_id)))
    await pauseWorkflow(r.page_id, { status: "auto_paused", reason: "Mehr als die Hälfte der letzten Läufe in einer Stunde ist fehlgeschlagen.", by: null });
}
// The open approvals that match end as cancelled.
export async function cancelApprovals(which: ReturnType<typeof eq>) {
  await orm.update(approvals_).set({ decision: "cancelled", decided_at: Date.now() }).where(and(which, isNull(approvals_.decision)));
}

export async function holdRuns(pageId: string) {
  await orm.update(runs_).set({ status: "held" }).where(and(eq(runs_.page_id, pageId), eq(runs_.mode, "live"), inArray(runs_.status, OPEN)));
}
export async function resumeRuns(pageId: string) {
  await orm.update(runs_).set({ status: "running" }).where(and(eq(runs_.page_id, pageId), eq(runs_.status, "held")));
}
export async function cancelRun(runId: string) {
  await cancelOpenSteps(runId);
  const changed = await changes(orm.update(runs_).set({ status: "cancelled", finished_at: Date.now() }).where(and(eq(runs_.id, runId), notInArray(runs_.status, ENDED))));
  await cancelApprovals(eq(approvals_.run_id, runId));
  return !!changed;
}
export async function cancelOpenRuns(pageId: string) {
  for (const r of await orm
    .select({ id: runs_.id })
    .from(runs_)
    .where(and(eq(runs_.page_id, pageId), inArray(runs_.status, [...OPEN, "held"]))))
    await cancelRun(r.id);
}

export async function pauseWorkflow(pageId: string, options: { status: "paused" | "auto_paused"; reason: string; by: string | null; cancelRuns?: boolean }) {
  const [wf] = await orm.select({ status: workflowsTable.status }).from(workflowsTable).where(eq(workflowsTable.page_id, pageId)).limit(1);
  if (!wf) return false;
  await orm.delete(workflowTriggersTable).where(eq(workflowTriggersTable.page_id, pageId));
  if (options.cancelRuns) await cancelOpenRuns(pageId);
  else await holdRuns(pageId);
  if (wf.status === "draft") return false;
  const changed = await changes(
    orm
      .update(workflowsTable)
      .set({ status: options.status, paused_at: Date.now(), paused_by: options.by, pause_reason: options.reason.slice(0, 500), updated_at: Date.now() })
      .where(and(eq(workflowsTable.page_id, pageId), ne(workflowsTable.status, "draft"))),
  );
  if (changed && wf.status === "active") {
    await audit(options.by || "system", options.status === "auto_paused" ? "workflow.auto_paused" : "workflow.paused", pageId, options.reason.slice(0, 300));
    // Paused by itself (rights lost, failures): the people responsible hear it.
    if (!options.by) await notePause(pageId, options.status, options.reason);
  }
  return !!changed;
}
// The documents module pauses a trashed workflow page through the platform slot (modules/documents/page-trash-tree.ts).
registerWorkflowPageHook("pauseWorkflow", pauseWorkflow);
