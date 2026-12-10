// Counters of refused requests for the operations dashboard
// (modules/admin/admin-ops.ts): failed sign-ins, requests refused with 429 and
// anonymous uploads over their daily budget – and successful sign-ins (a new
// session, modules/auth/auth.ts issueSession), for the sign-in chart. Limits usually refuse inside a
// transaction that is rolled back, so the events are written right after
// the current synchronous work (transactions here never span an await).
import { sql } from "drizzle-orm";
import { orm } from "./orm";
import { opsEventsTable } from "./db-schema/ops-events";
import { opsWorkersTable } from "./db-schema/ops-workers";
import { afterTransaction } from "@/modules/platform/db-driver/context";
import { captureWorkerError } from "./error-details";

export const opsEventKinds = ["login_failure", "rate_limited", "anonymous_refused", "login_success"] as const;
export type OpsEventKind = (typeof opsEventKinds)[number];

const state = globalThis as unknown as { flowplanOpsPending?: { kind: OpsEventKind; at: number }[]; flowplanOpsFlush?: boolean; flowplanOpsWriting?: Promise<void>; flowplanOpsWorkers?: Map<string, number> };

export function recordOpsEvent(kind: OpsEventKind, at = Date.now()) {
  // Successful sign-ins are usage statistics: not kept while they are
  // switched off (modules/admin/metrics.ts).
  if (kind === "login_success" && (globalThis as { flowplanMetrics?: { enabled?: boolean } }).flowplanMetrics?.enabled === false) return;
  const pending = (state.flowplanOpsPending ??= []);
  // A flood of refusals must not grow memory without bound.
  if (pending.length < 10_000) pending.push({ kind, at });
  if (state.flowplanOpsFlush) return;
  state.flowplanOpsFlush = true;
  // After an asynchronous transaction that is still open (modules/platform/db-driver).
  setImmediate(() => afterTransaction(flushOpsEvents));
}

// The last run of a background worker and its last error (kept until a
// later run succeeds, with the time it happened).
export async function noteWorkerRun(name: string, error?: unknown, at = Date.now()) {
  // Frequent workers (every few seconds) write a success once a minute.
  const written = (state.flowplanOpsWorkers ??= new Map());
  if (error === undefined && at - (written.get(name) ?? -Infinity) < 60_000) return;
  written.set(name, error === undefined ? at : -Infinity);
  // A failure also goes to the error details of the monitoring (modules/platform/error-details.ts).
  if (error !== undefined) captureWorkerError(name, error);
  try {
    if (error === undefined)
      await orm
        .insert(opsWorkersTable)
        .values({ name, last_run: at })
        .onConflictDoUpdate({ target: opsWorkersTable.name, set: { last_run: sql`excluded.last_run`, last_error: null, error_at: null } });
    else
      await orm
        .insert(opsWorkersTable)
        .values({ name, last_run: at, last_error: String((error as Error)?.message || error).slice(0, 300), error_at: at })
        .onConflictDoUpdate({
          target: opsWorkersTable.name,
          set: { last_run: sql`excluded.last_run`, last_error: sql`excluded.last_error`, error_at: sql`excluded.error_at` },
        });
  } catch {
    // The status is informative only.
  }
}

// Writes the recorded events; resolves once they, and those of a flush
// already under way, are stored. A reader (modules/admin/admin-ops.ts) flushes first:
// while the scheduled flush is still inserting what it took, the reader's
// own flush finds nothing left and must wait for it, or it counts too few.
export function flushOpsEvents(): Promise<void> {
  state.flowplanOpsFlush = false;
  const writing = (state.flowplanOpsWriting ?? Promise.resolve()).then(writeOpsEvents);
  state.flowplanOpsWriting = writing;
  return writing;
}
async function writeOpsEvents() {
  const pending = state.flowplanOpsPending?.splice(0) || [];
  for (const event of pending)
    try {
      await orm.insert(opsEventsTable).values({ kind: event.kind, at: event.at });
    } catch {
      // Counting must never break the request that was refused.
    }
}
