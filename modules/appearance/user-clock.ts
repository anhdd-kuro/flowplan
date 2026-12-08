// The person's "Uhrzeit" (#986, modules/shared/clock-pref.ts), kept in users.clock (NULL:
// never chosen – automatic).
import { one, run } from "@/modules/platform/db";
import { clockPrefOf, clockPrefSchema } from "@/modules/shared/clock-pref";
import type { Identity } from "@/modules/shared/types";

export async function userClock(userId: string) {
  return clockPrefOf((await one<{ clock: string | null }>("SELECT clock FROM users WHERE id=?", userId))?.clock);
}
export async function setUserClock(user: Identity, input: unknown) {
  const clock = clockPrefSchema.parse(input);
  await run("UPDATE users SET clock=? WHERE id=?", clock === "auto" ? null : clock, user.id);
  return { clock };
}
