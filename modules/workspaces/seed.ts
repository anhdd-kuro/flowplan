import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { membersTable } from "@/modules/platform/db-schema/members";
import { ct } from "@/modules/platform/content-locale";
import { createPage, databaseKinds, databaseSetup, defaultFields, defaultViews, flashcardsSetup, type DatabaseKind } from "./page-create";
export { seedWelcome, seedExamples, createWorkspace } from "./workspace-create";

export { createPage, databaseKinds, databaseSetup, defaultFields, defaultViews, flashcardsSetup, type DatabaseKind };
// The personal workspace of an account without any (first sign-in, also
// through SSO, LDAP or SCIM): the built-in pages, or the starter content an
// administrator chose (modules/workspaces/starter-content.ts). Accounts with a workspace
// stay as they are.
export async function ensureWorkspace(user: string) {
  if ((await orm.select({ workspace_id: membersTable.workspace_id }).from(membersTable).where(eq(membersTable.user_id, user))).length) return;
  const { createPersonalWorkspace } = await import("./starter-content");
  await createPersonalWorkspace(user, ct("Mein Arbeitsbereich", "My workspace"));
}
