// Who can grant access and decide requests for a page.
import { one } from "@/modules/platform/db";
import { memberRole } from "./permissions";
import { canManageSpace } from "./workspace-lifecycle";
import type { Identity, Page, Space } from "@/modules/shared/types";

// Workspace owners and the owner of the space share pages.
export async function canSharePage(user: Identity, page: Page) {
  if (user.apiScope) return false;
  if ((await memberRole(user, page.workspace_id)) === "owner") return true;
  const space = await one<Space>("SELECT * FROM spaces WHERE id=?", page.space_id);
  return !!space && await canManageSpace(user, space);
}
