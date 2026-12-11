// The failed connections of calls per day, read side (see
// modules/calls/failures.ts, which counts them and re-exports callFailures):
// the administration's check of TURN and its recommendation read it without
// importing the calls. Counted per day only, in instance_settings
// ("calls-failures": { "YYYY-MM-DD": n }), kept for KEEP_DAYS.
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { instanceSettingsTable } from "@/modules/platform/db-schema/instance-settings";

export const KEY = "calls-failures";
export const KEEP_DAYS = 14;
export const DAY = 86_400_000;
export const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

type Counts = Record<string, number>;
export async function stored(): Promise<Counts> {
  try {
    const raw = JSON.parse((await orm.select({ value: instanceSettingsTable.value }).from(instanceSettingsTable).where(eq(instanceSettingsTable.key, KEY)).limit(1))[0]?.value || "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && v >= 0)) as Counts;
  } catch {
    return {};
  }
}
// The failed connections of the last `days` days (today included).
export async function callFailures(now = Date.now(), days = 7) {
  const counts = await stored();
  let n = 0;
  for (let i = 0; i < days; i++) n += counts[dayOf(now - i * DAY)] ?? 0;
  return n;
}
