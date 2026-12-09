import { createHash } from "node:crypto";
import * as Y from "yjs";
import { Node } from "prosemirror-model";
import { updateYFragment } from "y-prosemirror";
import { eq, like, lt, sql } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { shareLinksTable } from "@/modules/platform/db-schema/share-links";
import { shareLiveTable } from "./db-schema/share-live";
import { cleanHtml, htmlState, stateHtml, htmlJson } from "@/modules/document-model/document-server";
import { documentSchema } from "@/modules/document-model/document-schema";

// Live editing for guests. Each share link works on its own projection of
// the document (a Yjs document with only what the link may see). Guests
// merge their changes into it like members do; the server checks the
// result and carries it over into the real document as a minimal Yjs
// change, so members see guest edits live and vice versa.
export type LiveEntry = {
  state: Uint8Array;
  source_html: string;
  generation: string;
  pgen: string;
};
// The key starts with a hash of the link alone, so the projections of a
// revoked link can be removed together (dropLiveProjections).
const tokenPrefix = (token: string) => `${createHash("sha256").update(`share-live\u0000${token}`).digest("hex").slice(0, 32)}:`;
export const liveKey = (token: string, pageId: string, rowId = "") =>
  tokenPrefix(token) +
  createHash("sha256")
    .update(`${token}\u0000${pageId}\u0000${rowId}`)
    .digest("hex");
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
export async function loadLive(key: string) {
  const s = shareLiveTable;
  const [entry]: (LiveEntry | undefined)[] = await orm
    .select({ state: s.state, source_html: s.source_html, generation: s.generation, pgen: s.pgen })
    .from(s)
    .where(eq(s.key, key))
    .limit(1);
  return entry;
}
export async function saveLive(key: string, entry: LiveEntry) {
  const s = shareLiveTable;
  await orm
    .insert(s)
    .values({ key, state: entry.state, source_html: entry.source_html, generation: entry.generation, pgen: entry.pgen, updated_at: Date.now() })
    .onConflictDoUpdate({
      target: s.key,
      set: {
        state: sql`excluded.state`,
        source_html: sql`excluded.source_html`,
        generation: sql`excluded.generation`,
        pgen: sql`excluded.pgen`,
        updated_at: sql`excluded.updated_at`,
      },
    });
  // Projections of links nobody used for a month are rebuilt when needed.
  await orm.delete(s).where(lt(s.updated_at, Date.now() - 30 * 86400000));
}
// Replaces the content of `doc` with `html`, changing only what differs.
export function applyHtml(doc: Y.Doc, html: string) {
  const node = Node.fromJSON(
    documentSchema(),
    htmlJson(cleanHtml(html) || "<p></p>"),
  );
  doc.transact(() =>
    updateYFragment(doc, doc.getXmlFragment("default"), node, {
      mapping: new Map(),
      isOMark: new Map(),
    }),
  );
}
export function newProjection(html: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, htmlState(html));
  return { doc, pgen: id() };
}
export { stateHtml };
