// The activity log on the asynchronous database (modules/platform/db-driver): the same
// entry and listeners as audit() in modules/platform/db.ts, for code that has moved to
// `db` (docs/architecture/database.md). Inside db.tx() it is part of the
// transaction.
import { auditListeners, id } from "./db";
import { orm } from "./orm";
import { auditTable } from "./db-schema/audit";

export async function auditAsync(actor: string, action: string, resource: string, detail = "") {
  await orm.insert(auditTable).values({ id: id(), actor_id: actor, action, resource_id: resource, detail });
  for (const listener of auditListeners().values())
    try {
      listener(actor, action, resource, detail);
    } catch {}
}
