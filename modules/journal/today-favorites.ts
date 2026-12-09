// "Heute" favourites of journals (#537, schema 137): a journal whose
// "<Journal> – Heute" link sits in a person's favourites. The link opens the
// day of the date it is used on (modules/app-shell/ui/workspace-app.tsx
// openJournalToday), so it moves on at midnight by itself. Kept apart from
// `favorites`: the journal page can be a favourite at the same time.
import { and, asc, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { todayFavoritesTable } from "@/modules/platform/db-schema/today-favorites";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import type { Identity } from "@/modules/shared/types";

// The journals of `readable` (the bootstrap's readable pages) with a
// "Heute" favourite of this person, oldest first; not those in the trash.
export async function todayFavoriteIds(userId: string, readable: { id: string; kind: string; deleted_at?: string | null }[]) {
  const journals = new Set(readable.filter((p) => p.kind === "journal" && !p.deleted_at).map((p) => p.id));
  if (!journals.size) return [];
  return (
    await orm
      .select({ page_id: todayFavoritesTable.page_id })
      .from(todayFavoritesTable)
      .where(eq(todayFavoritesTable.user_id, userId))
      .orderBy(asc(todayFavoritesTable.created_at), asc(todayFavoritesTable.page_id))
  )
    .map((f) => f.page_id)
    .filter((id) => journals.has(id));
}

// favorite.today: adds or removes the "Heute" favourite of a journal the
// person may read.
export async function setTodayFavorite(user: Identity, pageId: string, value: boolean) {
  const page = await requirePage(user, pageId);
  if (page.kind !== "journal") throw new HttpError(400, "Nur Journale haben einen Heute-Favoriten.");
  if (value) await orm.insert(todayFavoritesTable).values({ user_id: user.id, page_id: page.id, created_at: Date.now() }).onConflictDoNothing();
  else await orm.delete(todayFavoritesTable).where(and(eq(todayFavoritesTable.user_id, user.id), eq(todayFavoritesTable.page_id, page.id)));
}
