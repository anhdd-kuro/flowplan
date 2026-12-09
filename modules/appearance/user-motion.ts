// The person's "Animationen" (#260, modules/shared/motion-pref.ts), kept in users.motion
// (NULL: never chosen, the default – normal – applies).
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { usersTable } from "@/modules/platform/db-schema/users";
import { motionPrefOf, motionPrefSchema } from "@/modules/shared/motion-pref";
import type { Identity } from "@/modules/shared/types";

export async function userMotion(userId: string) {
  const [user] = await orm.select({ motion: usersTable.motion }).from(usersTable).where(eq(usersTable.id, userId));
  return motionPrefOf(user?.motion);
}
export async function setUserMotion(user: Identity, input: unknown) {
  const motion = motionPrefSchema.parse(input);
  await orm.update(usersTable).set({ motion }).where(eq(usersTable.id, user.id));
  return { motion };
}
