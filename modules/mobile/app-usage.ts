// Whether the signed-in person uses the iPhone/Android app or the desktop
// app (#972, modules/mobile/open-in-app.ts): the hint for "In der App öffnen" in the
// browser. Read from the account's own live sessions the apps signed in
// with (sessions.app, modules/auth/app-devices.ts) and the user agent they name –
// nothing new is stored, and only the two yes/no answers leave.
import { and, eq, gt } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { sessionsTable } from "@/modules/platform/db-schema/sessions";
import { appKindOfAgent, type AppUsage } from "./open-in-app";
import type { Identity } from "@/modules/shared/types";

export async function appUsage(user: Pick<Identity, "id" | "apiScope">, now = Date.now()): Promise<AppUsage> {
  const usage: AppUsage = { mobile: false, desktop: false };
  if (user.apiScope) return usage;
  const s = sessionsTable;
  const rows = await orm
    .select({ agent: s.agent })
    .from(s)
    .where(and(eq(s.user_id, user.id), eq(s.app, 1), gt(s.expires, now)));
  for (const row of rows) {
    const kind = appKindOfAgent(row.agent);
    if (kind) usage[kind] = true;
  }
  return usage;
}
