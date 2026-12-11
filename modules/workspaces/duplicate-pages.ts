// Copying pages (duplicatePages of modules/documents/page-tree.ts): the
// implementation registers itself here when page-tree is loaded, so that
// duplicating a space (./workspace-lifecycle.ts duplicateSpace) need not
// load page-tree – whose closure reaches back into this module through
// the seed and the record pages. The only caller of duplicateSpace is
// the command API (modules/api/api.ts), which loads page-tree statically,
// so the registration is in place wherever a space is duplicated; a
// process that loads workspace-lifecycle alone and calls duplicateSpace
// without page-tree gets an error instead of a copy.
import type { Identity, Page } from "@/modules/shared/types";

export type DuplicatePages = (
  user: Identity,
  tree: Page[],
  workspaceId: string,
  spaceId: string,
  root?: Page,
  owner?: Identity,
) => Promise<{ pageIds: Map<string, string>; pages: number }>;

let impl: DuplicatePages | undefined;
export function registerDuplicatePages(f: DuplicatePages) {
  impl = f;
}
export async function duplicatePages(user: Identity, tree: Page[], workspaceId: string, spaceId: string, root?: Page, owner?: Identity) {
  if (!impl) throw new Error("duplicatePages is not loaded (modules/documents/page-tree.ts missing).");
  return await impl(user, tree, workspaceId, spaceId, root, owner);
}
