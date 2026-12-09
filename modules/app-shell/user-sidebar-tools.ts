// The person's "Symbole unten in der Seitenleiste" (#589,
// modules/shared/sidebar-tools-pref.ts), kept in users.sidebar_tools as JSON (NULL:
// never chosen or every symbol shown again).
import { z } from "zod";
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { usersTable } from "@/modules/platform/db-schema/users";
import { applyListDelta } from "@/modules/shared/list-delta";
import { hiddenSidebarToolsOf, hiddenSidebarToolsSchema, SIDEBAR_TOOL_IDS } from "@/modules/shared/sidebar-tools-pref";
import type { Identity } from "@/modules/shared/types";

export async function userHiddenSidebarTools(userId: string) {
  const [row] = await orm.select({ sidebar_tools: usersTable.sidebar_tools }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  return hiddenSidebarToolsOf(row?.sidebar_tools);
}
// `hidden`: the whole list (older clients); `hide` / `show`: only what
// changed (#945), merged into the list as it is stored now – a tab no
// longer writes back a list another tab or app changed meanwhile.
const toolIds = z.array(z.enum(SIDEBAR_TOOL_IDS)).max(SIDEBAR_TOOL_IDS.length * 2);
export const sidebarToolsDeltaSchema = z.object({ hide: toolIds.optional(), show: toolIds.optional() });
export async function setUserHiddenSidebarTools(user: Identity, input: { hidden?: unknown; hide?: unknown; show?: unknown }) {
  let hidden;
  if (input.hide !== undefined || input.show !== undefined) {
    const delta = sidebarToolsDeltaSchema.parse({ hide: input.hide, show: input.show });
    const [row] = await orm.select({ sidebar_tools: usersTable.sidebar_tools }).from(usersTable).where(eq(usersTable.id, user.id)).for("update");
    const now = row?.sidebar_tools;
    hidden = hiddenSidebarToolsOf(applyListDelta(hiddenSidebarToolsOf(now), delta));
  } else hidden = hiddenSidebarToolsOf(hiddenSidebarToolsSchema.parse(input.hidden));
  await orm.update(usersTable).set({ sidebar_tools: hidden.length ? JSON.stringify(hidden) : null }).where(eq(usersTable.id, user.id));
  return { hidden };
}
