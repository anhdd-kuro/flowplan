import { one } from "@/modules/platform/db";
import { isGuest, memberRole, spaceRole } from "@/modules/workspaces/permissions";
import type { Identity, Space } from "@/modules/shared/types";

// Workspace owners: every scope.
export async function canManageTaxonomy(user: Identity, workspaceId: string) {
  return (await memberRole(user, workspaceId)) === "owner" && !(await isGuest(user, workspaceId)) && user.apiScope !== "read";
}
// New tags while tagging: members with edit rights for a space they may
// write in; workspace tags only owners. Without a scope: whether the person
// may create tags at all.
export async function canCreateTags(user: Identity, workspaceId: string, spaceId?: string | null) {
  const role = await memberRole(user, workspaceId);
  if (!role || role === "viewer" || await isGuest(user, workspaceId) || user.apiScope === "read") return false;
  if (spaceId === undefined) return true;
  if (spaceId === null) return await canManageTaxonomy(user, workspaceId);
  const space = await one<Space>("SELECT * FROM spaces WHERE id=? AND workspace_id=?", spaceId, workspaceId);
  return !!space && ["editor", "owner"].includes(await spaceRole(user, space) || "");
}
