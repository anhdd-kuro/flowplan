// The account merge's chat step (modules/auth/account-merge.ts): a leaf of
// modules/chat/chat.ts whose closure is platform only, so the merge need
// not import chat.ts itself. chat.ts re-exports it from here.
import { and, asc, eq, ne, sql as q } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { chatChannelsTable } from "@/modules/platform/db-schema/chat-channels";
import { chatMembersTable } from "@/modules/platform/db-schema/chat-members";

// ---- Account merge (modules/auth/account-merge.ts) ----

// After the rows moved: direct conversations of the merged account get the
// key of their members again (a conversation of the two accounts becomes
// one with oneself); one that would repeat an existing key keeps its
// messages but is found by its id only.
export async function rekeyDirectConversations(userId: string) {
  const c = chatChannelsTable;
  const m = chatMembersTable;
  for (const channel of await orm
    .select({ id: c.id, workspace_id: c.workspace_id, dm_key: c.dm_key })
    .from(c)
    .innerJoin(m, eq(m.channel_id, c.id))
    .where(and(eq(m.user_id, userId), eq(c.kind, "direct")))) {
    const key = (await orm.select({ user_id: m.user_id }).from(m).where(eq(m.channel_id, channel.id)).orderBy(asc(m.user_id))).map((r) => r.user_id).join(",");
    if (key === channel.dm_key) continue;
    const [taken] = await orm
      .select({ x: q`1` })
      .from(c)
      .where(and(eq(c.workspace_id, channel.workspace_id), eq(c.dm_key, key), ne(c.id, channel.id)))
      .limit(1);
    await orm.update(c).set({ dm_key: taken ? null : key }).where(eq(c.id, channel.id));
  }
}
