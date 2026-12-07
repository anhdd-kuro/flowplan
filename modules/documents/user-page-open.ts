// The person's "Seiten öffnen" (#859, modules/database-model/page-open-pref.ts), kept in
// users.page_open (NULL: never chosen or the default – "full").
import { one, run } from "@/modules/platform/db";
import { DEFAULT_PAGE_OPEN, pageOpenOf, pageOpenSchema } from "@/modules/database-model/page-open-pref";
import type { Identity } from "@/modules/shared/types";

export async function userPageOpen(userId: string) {
  return pageOpenOf((await one<{ page_open: string | null }>("SELECT page_open FROM users WHERE id=?", userId))?.page_open);
}
export async function setUserPageOpen(user: Identity, input: unknown) {
  const pageOpen = pageOpenSchema.parse(input);
  await run("UPDATE users SET page_open=? WHERE id=?", pageOpen === DEFAULT_PAGE_OPEN ? null : pageOpen, user.id);
  return { pageOpen };
}
