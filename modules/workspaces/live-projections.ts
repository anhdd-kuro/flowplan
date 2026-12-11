// A revoked share link's live projections go with it: cut verbatim out of
// modules/document-model/shared-live.ts, which re-exports both functions and
// builds its keys with tokenPrefix, so that deleting a page
// (./page-purge.ts revokePage) and ending a record's shares
// (modules/publishing/record-share-revoke.ts) need not load the document
// model.
import { createHash } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { shareLinksTable } from "@/modules/platform/db-schema/share-links";
import { shareLiveTable } from "@/modules/platform/db-schema/share-live";

// The key starts with a hash of the link alone, so the projections of a
// revoked link can be removed together (dropLiveProjections).
export const tokenPrefix = (token: string) => `${createHash("sha256").update(`share-live\u0000${token}`).digest("hex").slice(0, 32)}:`;
// A link was revoked: its projections go with it (with `rootId`, those of
// every link on that page).
export async function dropLiveProjections(tokens: string[]) {
  for (const token of tokens) await orm.delete(shareLiveTable).where(like(shareLiveTable.key, `${tokenPrefix(token)}%`));
}
export async function dropLiveProjectionsOfRoot(rootId: string) {
  await dropLiveProjections(
    (await orm.select({ token: shareLinksTable.token }).from(shareLinksTable).where(eq(shareLinksTable.root_id, rootId))).map((l) => l.token),
  );
}
