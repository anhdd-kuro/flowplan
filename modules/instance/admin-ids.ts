// Who is an administrator: the admin group and the accounts that belong
// to it. Cut verbatim out of modules/auth/auth.ts so the security
// detection rules (modules/auth/security-detect.ts) can name the
// administrators without importing all of auth.ts; auth.ts re-exports
// both for its remaining callers.
import { all } from "@/modules/platform/db";

export function adminGroup() {
  return process.env.OIDC_ADMIN_GROUP || "flowplan-admins";
}
// Who is an administrator, for the lists of the administration: the group
// of their latest sign-in (SSO, local accounts and LDAP all write it into
// the session), else the flag of a local or directory account. Accounts
// without a session since then keep the last state they signed in with.
export async function adminUserIds(): Promise<string[]> {
  // The group as a JSON string inside the list; % and _ in its name are
  // literal characters, not LIKE wildcards.
  const needle = `%${JSON.stringify(adminGroup()).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  // Raw: LIKE … ESCAPE over a correlated ORDER BY … LIMIT subquery.
  return (await all<{ id: string }>(
    `SELECT u.id FROM users u WHERE u.disabled=0 AND (
       (SELECT s.groups_json FROM sessions s WHERE s.user_id=u.id ORDER BY COALESCE(s.created_at,0) DESC, s.expires DESC LIMIT 1) LIKE ? ESCAPE '\\'
       OR EXISTS (SELECT 1 FROM local_accounts a WHERE a.user_id=u.id AND a.is_admin=1)
       OR EXISTS (SELECT 1 FROM ldap_accounts l WHERE l.user_id=u.id AND l.is_admin=1))`,
    needle,
  )).map((r) => r.id);
}
