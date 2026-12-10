// What visitors without an account may add per day: through a public form,
// through an editing share link (uploads and live edits). Workspace quotas
// are unlimited by default and personal storage limits need an account, so
// these budgets stand on their own – per form or link and for the whole
// instance. Counted in SQLite, so a restart does not reset them; counting
// happens inside the caller's transaction, so a refused write counts nothing.
import { HttpError } from "@/modules/platform/http-error";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { orm } from "./orm";
import { anonymousUploadsTable } from "./db-schema/anonymous-uploads";
import { recordOpsEvent } from "@/modules/platform/ops-events";

const DAY = 86_400_000;
const MB = 1024 * 1024;
// Per form or link and day: files of anonymous form answers and guest
// uploads, and the live changes guests send.
export const ANONYMOUS_UPLOAD_MB = 200;
export const GUEST_LIVE_MB = 100;
// For the whole instance and day; FLOWPLAN_ANONYMOUS_UPLOAD_MB changes it
// (0 = unlimited).
export function anonymousInstanceMb() {
  const raw = process.env.FLOWPLAN_ANONYMOUS_UPLOAD_MB;
  if (raw === undefined || raw === "") return 1024;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 1024;
}
const INSTANCE_SCOPE = "*";

export async function anonymousBytesToday(scope: string, now = Date.now()) {
  const t = anonymousUploadsTable;
  const [row] = await orm
    .select({ n: sql<number | null>`sum(${t.bytes})` })
    .from(t)
    .where(and(eq(t.scope, scope), gt(t.at, now - DAY)));
  return Number(row?.n || 0);
}
// Refuses the write when `bytes` more would exceed the day's budget of the
// scope (`limitMb`) or of the instance; otherwise counts them.
export async function takeAnonymousBudget(scope: string, bytes: number, limitMb = ANONYMOUS_UPLOAD_MB, now = Date.now()) {
  if (bytes <= 0) return;
  await orm.delete(anonymousUploadsTable).where(lt(anonymousUploadsTable.at, now - DAY));
  if ((await anonymousBytesToday(scope, now)) + bytes > limitMb * MB) {
    recordOpsEvent("anonymous_refused");
    throw new HttpError(413, "Das Tageslimit für diesen Link ist erreicht. Bitte morgen erneut versuchen.");
  }
  const instance = anonymousInstanceMb();
  if (instance && (await anonymousBytesToday(INSTANCE_SCOPE, now)) + bytes > instance * MB) {
    recordOpsEvent("anonymous_refused");
    throw new HttpError(413, "Diese Instanz nimmt heute keine weiteren anonymen Uploads an.");
  }
  await orm.insert(anonymousUploadsTable).values({ scope, bytes, at: now });
  await orm.insert(anonymousUploadsTable).values({ scope: INSTANCE_SCOPE, bytes, at: now });
}
