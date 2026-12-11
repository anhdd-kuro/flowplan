// The keep-confirmation of an unconfirmed account (modules/auth/
// unconfirmed-deletion.ts): ending the marking once the address is
// confirmed, and the one-time keep token of the deletion warning. Cut
// out so modules/auth/local-auth.ts takes these two without importing
// the whole deletion job (its candidates, marking and deletion round).
// securityEvent comes from the recorder leaf: every caller here
// (local-auth, unconfirmed-deletion) also loads the facade
// (modules/auth/security-events.ts), which registers the detection
// rules with the recorder, so the event is detected as before.
import { and, eq } from "drizzle-orm";
import { id as newId } from "@/modules/platform/db";
import { auditTable } from "@/modules/platform/db-schema/audit";
import { authTokensTable } from "@/modules/auth/db-schema/auth-tokens";
import { changes, orm } from "@/modules/platform/orm";
import { hash } from "@/modules/platform/hash";
import { securityEvent } from "@/modules/platform/security-recorder";
import { unconfirmedDeletionsTable } from "./db-schema/unconfirmed-deletions";

export const KEEP_KIND = "verify-keep";

const at = authTokensTable,
  ud = unconfirmedDeletionsTable;
export const dropKeepTokens = async (userId: string) => await orm.delete(at).where(and(eq(at.user_id, userId), eq(at.kind, KEEP_KIND)));

export async function auditEntry(actor: string | null, action: string, resource: string, detail: string) {
  await orm.insert(auditTable).values({ id: newId(), actor_id: actor, action, resource_id: resource, detail });
}

// The link from the e-mail (modules/auth/local-auth.ts verifyEmail): whose it is,
// once.
export async function takeKeepToken(token: string, now = Date.now()) {
  if (!token || token.length > 200) return null;
  const which = and(eq(at.id, hash(token)), eq(at.kind, KEEP_KIND));
  const [row] = await orm.select({ user_id: at.user_id, expires: at.expires }).from(at).where(which).limit(1);
  if (!row || Number(row.expires) < now) return null;
  if (!(await changes(orm.delete(at).where(which)))) return null;
  return row.user_id;
}

// The address is confirmed (modules/auth/local-auth.ts confirmAddress and the other
// ways): a marking ends. Without one nothing happens.
export async function keepConfirmed(userId: string) {
  const [row] = await orm.select({ cancelled_at: ud.cancelled_at }).from(ud).where(eq(ud.user_id, userId)).limit(1);
  if (!row) return false;
  if (!(await changes(orm.delete(ud).where(eq(ud.user_id, userId))))) return false;
  await dropKeepTokens(userId);
  if (row.cancelled_at !== null) return false;
  await auditEntry(userId, "user.unconfirmedConfirmed", userId, "");
  securityEvent("account.deletion_averted", { actorId: userId, detail: "address confirmed" });
  return true;
}
