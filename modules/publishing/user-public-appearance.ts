// The appearance a person's shares and publications start with (#526,
// modules/publishing/public-appearance.ts): their own page icon placement (users.page_icon),
// font (users.ui_font) and struck-through done tasks (users.strike_done_tasks).
// No person (a creator who was deleted): the defaults.
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { usersTable } from "@/modules/platform/db-schema/users";
import { pageIconPrefOf } from "@/modules/shared/page-icon-pref";
import { personalFontOf } from "@/modules/appearance/personal-font";
import { strikeDoneTasksOf } from "@/modules/ui/done-strike-pref";
import { DEFAULT_PUBLIC_APPEARANCE, publicAppearanceOf, type PublicAppearance } from "./public-appearance";

export async function userPublicAppearance(userId: string | null | undefined): Promise<PublicAppearance> {
  const [row] = userId
    ? await orm
        .select({ page_icon: usersTable.page_icon, ui_font: usersTable.ui_font, strike_done_tasks: usersTable.strike_done_tasks })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1)
    : [];
  if (!row) return { ...DEFAULT_PUBLIC_APPEARANCE };
  return { pageIcon: pageIconPrefOf(row.page_icon), font: personalFontOf(row.ui_font), strikeDoneTasks: strikeDoneTasksOf(row.strike_done_tasks) };
}
// What a stored appearance means: as stored, or – made before #526 – the
// creator's current settings.
export async function storedPublicAppearance(stored: string | null | undefined, creator: string | null | undefined): Promise<PublicAppearance> {
  return stored ? publicAppearanceOf(stored) : await userPublicAppearance(creator);
}
